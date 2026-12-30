import { beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('axios', () => ({ default: { post: vi.fn(), get: vi.fn() } }));

import axios from 'axios';
import { OAuthError, SF_RefreshTokenConnect, SF_WebAppConnect } from '../index';
import {
  CREDENTIAL_NEEDLES,
  HOSTILE_VALUE,
  PLACEHOLDER_BASIC_HEADER,
  PLACEHOLDER_REFRESH_TOKEN,
  VALID_WEBAPP_PARAMETERS,
  axiosRejectionWithCredentials,
  serializeEveryWay,
} from './fixtures';

const FORM = 'application/x-www-form-urlencoded';
const { clientId, clientSecret, host, redirectURI } = VALID_WEBAPP_PARAMETERS;
const CONFIDENTIAL = { clientId, clientSecret, host };
const PUBLIC = { clientId, host };

/** The arguments of the only POST, with the body as text. */
function onlyPost() {
  expect(axios.post).toHaveBeenCalledTimes(1);
  const [url, body, config] = vi.mocked(axios.post).mock.calls[0];
  return { url, body: String(body), config };
}

describe('SF_RefreshTokenConnect (US7.1)', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(axios.post).mockResolvedValue({ status: 200, data: {} });
  });

  // FR7.1 — AC7.1.1
  it('AC7.1.1: posts the refresh grant with the secret in the body by default', async () => {
    const response = await new SF_RefreshTokenConnect(CONFIDENTIAL).requestAccessToken(
      PLACEHOLDER_REFRESH_TOKEN
    );

    expect(response.status).toBe(200);
    const { url, body, config } = onlyPost();
    expect(url).toBe('https://login.salesforce.invalid/services/oauth2/token');
    expect(Object.fromEntries(new URLSearchParams(body))).toEqual({
      grant_type: 'refresh_token',
      refresh_token: PLACEHOLDER_REFRESH_TOKEN,
      client_id: clientId,
      client_secret: clientSecret,
    });
    expect(config).toEqual({ headers: { 'Content-Type': FORM }, maxRedirects: 0 });
  });

  // FR3.1 — AC7.1.2
  it("AC7.1.2: 'basic' sends the client id and secret only in the Authorization header", async () => {
    await new SF_RefreshTokenConnect({
      ...CONFIDENTIAL,
      clientAuth: 'basic',
    }).requestAccessToken(PLACEHOLDER_REFRESH_TOKEN);

    const { body, config } = onlyPost();
    expect(config?.headers?.Authorization).toBe(PLACEHOLDER_BASIC_HEADER);
    expect(Object.fromEntries(new URLSearchParams(body))).toEqual({
      grant_type: 'refresh_token',
      refresh_token: PLACEHOLDER_REFRESH_TOKEN,
    });
  });

  // FR4.3 — AC7.1.2
  it('AC7.1.2: a public client sends client_id and no secret anywhere', async () => {
    await new SF_RefreshTokenConnect(PUBLIC).requestAccessToken(PLACEHOLDER_REFRESH_TOKEN);

    const { body, config } = onlyPost();
    expect(new URLSearchParams(body).has('client_secret')).toBe(false);
    expect(config?.headers).toEqual({ 'Content-Type': FORM });
  });

  it('form-encodes the refresh token, so it cannot inject a parameter', async () => {
    await new SF_RefreshTokenConnect(PUBLIC).requestAccessToken(HOSTILE_VALUE);

    const sent = new URLSearchParams(onlyPost().body);
    expect(sent.get('refresh_token')).toBe(HOSTILE_VALUE);
    expect([...sent.keys()].sort()).toEqual(['client_id', 'grant_type', 'refresh_token']);
  });

  it('keeps no refresh token on either instance', async () => {
    const standalone = new SF_RefreshTokenConnect(CONFIDENTIAL);
    const webApp = new SF_WebAppConnect(VALID_WEBAPP_PARAMETERS);
    await standalone.requestAccessToken(PLACEHOLDER_REFRESH_TOKEN);
    await webApp.refresh(PLACEHOLDER_REFRESH_TOKEN);

    expect(serializeEveryWay(standalone)).not.toContain(PLACEHOLDER_REFRESH_TOKEN);
    expect(serializeEveryWay(webApp)).not.toContain(PLACEHOLDER_REFRESH_TOKEN);
  });

  // AC7.1.3
  it.each(['', '  ', undefined, 42])(
    'AC7.1.3: rejects the refresh token %j before any I/O',
    async (value) => {
      const client = new SF_RefreshTokenConnect(CONFIDENTIAL);
      await expect(client.requestAccessToken(value as never)).rejects.toMatchObject({
        name: 'InvalidParameterError',
        field: 'refreshToken',
      });
      expect(axios.post).not.toHaveBeenCalled();
    }
  );

  it.each([
    ['host', { ...CONFIDENTIAL, host: 'http://login.salesforce.invalid' }],
    ['clientId', { ...CONFIDENTIAL, clientId: '' }],
    ['clientSecret', { ...CONFIDENTIAL, clientSecret: '' }],
    ['clientSecret', { ...PUBLIC, clientAuth: 'basic' }],
    ['clientAuth', { ...CONFIDENTIAL, clientAuth: 'plain' }],
  ])('rejects an invalid %s at construction', (field, parameters) => {
    expect(() => new SF_RefreshTokenConnect(parameters as never)).toThrow(
      expect.objectContaining({ name: 'InvalidParameterError', field })
    );
  });

  it.each([undefined, null, 'x'])('rejects %j as the parameters argument', (parameters) => {
    expect(() => new SF_RefreshTokenConnect(parameters as never)).toThrow(
      'client-sf-oauth: parameters object is required.'
    );
  });

  // AC7.1.4 (credential handling, red first)
  it('AC7.1.4: redacts a rejection whose request carried the refresh token', async () => {
    vi.mocked(axios.post).mockRejectedValue(
      axiosRejectionWithCredentials({
        errorDescription: 'expired access/refresh token',
        data: `grant_type=refresh_token&refresh_token=${PLACEHOLDER_REFRESH_TOKEN}&client_secret=${clientSecret}`,
        authorization: PLACEHOLDER_BASIC_HEADER,
      })
    );

    const thrown = await new SF_RefreshTokenConnect(CONFIDENTIAL)
      .requestAccessToken(PLACEHOLDER_REFRESH_TOKEN)
      .catch((error: unknown) => error);

    expect(thrown).toBeInstanceOf(OAuthError);
    expect(thrown).toMatchObject({ status: 400, error: 'invalid_grant' });
    expect((thrown as Error).message).toBe(
      'client-sf-oauth: refresh token request failed with HTTP 400 — invalid_grant: expired access/refresh token'
    );
    const rendered = serializeEveryWay(thrown);
    for (const needle of CREDENTIAL_NEEDLES) {
      expect(rendered).not.toContain(needle);
    }
  });
});

describe('SF_WebAppConnect.refresh (US7.2)', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(axios.post).mockResolvedValue({ status: 200, data: {} });
  });

  // FR7.2 — AC7.2.1, AC7.2.2: every secret placement, including none.
  it.each([
    ["'post'", { ...CONFIDENTIAL }],
    ["'basic'", { ...CONFIDENTIAL, clientAuth: 'basic' as const }],
    ['a public client', { ...PUBLIC }],
  ])('AC7.2.1: sends the request SF_RefreshTokenConnect sends, for %s', async (_name, shared) => {
    await new SF_RefreshTokenConnect(shared).requestAccessToken(PLACEHOLDER_REFRESH_TOKEN);
    const expected = onlyPost();
    vi.mocked(axios.post).mockClear();

    await new SF_WebAppConnect({ ...shared, redirectURI, scope: 'api' }).refresh(
      PLACEHOLDER_REFRESH_TOKEN
    );
    expect(onlyPost()).toEqual(expected);
  });

  // AC7.2.3
  it('AC7.2.3: rejects a blank refresh token before any I/O', async () => {
    await expect(new SF_WebAppConnect(VALID_WEBAPP_PARAMETERS).refresh('')).rejects.toMatchObject({
      name: 'InvalidParameterError',
      field: 'refreshToken',
    });
    expect(axios.post).not.toHaveBeenCalled();
  });
});
