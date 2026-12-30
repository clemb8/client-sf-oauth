import { beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('axios', () => ({ default: { post: vi.fn(), get: vi.fn() } }));

import axios from 'axios';
import { OAuthError, SF_ClientCredentialsConnect } from '../index';
import {
  CREDENTIAL_NEEDLES,
  PLACEHOLDER_BASIC_HEADER,
  VALID_WEBAPP_PARAMETERS,
  axiosRejectionWithCredentials,
  serializeEveryWay,
} from './fixtures';

const { clientId, clientSecret, host } = VALID_WEBAPP_PARAMETERS;
const VALID = { clientId, clientSecret, host };

describe('SF_ClientCredentialsConnect (US8.1)', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(axios.post).mockResolvedValue({ status: 200, data: {} });
  });

  // FR8.1 — AC8.1.1
  it('AC8.1.1: posts the client-credentials grant with the secret in the body by default', async () => {
    const response = await new SF_ClientCredentialsConnect(VALID).requestAccessToken();

    expect(response.status).toBe(200);
    expect(axios.post).toHaveBeenCalledTimes(1);
    const [url, body, config] = vi.mocked(axios.post).mock.calls[0];
    expect(url).toBe('https://login.salesforce.invalid/services/oauth2/token');
    expect(Object.fromEntries(new URLSearchParams(String(body)))).toEqual({
      grant_type: 'client_credentials',
      client_id: clientId,
      client_secret: clientSecret,
    });
    expect(config).toEqual({
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      maxRedirects: 0,
    });
  });

  // FR3.1 — AC8.1.1
  it("AC8.1.1: 'basic' sends the client id and secret only in the Authorization header", async () => {
    await new SF_ClientCredentialsConnect({ ...VALID, clientAuth: 'basic' }).requestAccessToken();

    const [, body, config] = vi.mocked(axios.post).mock.calls[0];
    expect(config?.headers?.Authorization).toBe(PLACEHOLDER_BASIC_HEADER);
    expect(Object.fromEntries(new URLSearchParams(String(body)))).toEqual({
      grant_type: 'client_credentials',
    });
  });

  // AC8.1.2 — the compile-time half is checked by `npm run typecheck:test`.
  it('AC8.1.2: requires clientSecret, in the type and at construction', () => {
    // @ts-expect-error -- ClientCredentialsParameters.clientSecret is required.
    expect(() => new SF_ClientCredentialsConnect({ clientId, host })).toThrow(
      expect.objectContaining({ name: 'InvalidParameterError', field: 'clientSecret' })
    );
  });

  // AC8.1.3
  it.each([
    ['host', 'http://login.salesforce.invalid'],
    ['clientId', ''],
    ['clientSecret', '  '],
    ['clientAuth', 'plain'],
  ])('AC8.1.3: rejects an invalid %s at construction', (field, value) => {
    expect(() => new SF_ClientCredentialsConnect({ ...VALID, [field]: value } as never)).toThrow(
      expect.objectContaining({ name: 'InvalidParameterError', field })
    );
  });

  it.each([undefined, null, 'x'])('rejects %j as the parameters argument', (parameters) => {
    expect(() => new SF_ClientCredentialsConnect(parameters as never)).toThrow(
      'client-sf-oauth: parameters object is required.'
    );
  });

  // AC8.1.4 (credential handling, red first)
  it('AC8.1.4: redacts a rejection whose request carried the client secret', async () => {
    vi.mocked(axios.post).mockRejectedValue(
      axiosRejectionWithCredentials({
        status: 401,
        error: 'invalid_client',
        errorDescription: 'invalid client credentials',
        data: `grant_type=client_credentials&client_secret=${clientSecret}`,
        authorization: PLACEHOLDER_BASIC_HEADER,
      })
    );

    const thrown = await new SF_ClientCredentialsConnect(VALID)
      .requestAccessToken()
      .catch((error: unknown) => error);

    expect(thrown).toBeInstanceOf(OAuthError);
    expect(thrown).toMatchObject({ status: 401, error: 'invalid_client' });
    expect((thrown as Error).message).toBe(
      'client-sf-oauth: client credentials token request failed with HTTP 401 — invalid_client: invalid client credentials'
    );
    const rendered = serializeEveryWay(thrown);
    for (const needle of CREDENTIAL_NEEDLES) {
      expect(rendered).not.toContain(needle);
    }
  });
});
