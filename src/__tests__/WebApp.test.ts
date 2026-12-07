import { createHash } from 'node:crypto';
import { beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('axios', () => ({ default: { post: vi.fn(), get: vi.fn() } }));

import axios from 'axios';
import { SF_WebAppConnect } from '../index';
import { HOSTILE_VALUE, VALID_WEBAPP_PARAMETERS } from './fixtures';
import {
  CREDENTIAL_NEEDLES,
  PLACEHOLDER_BASIC_HEADER,
  axiosRejectionWithCredentials,
  serializeEveryWay,
} from './fixtures';

const RESPONSE_URL = 'https://app.example.invalid/callback?code=test-auth-code';

describe('SF_WebAppConnect', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  // FR6.2
  it('percent-encodes clientId, redirectURI and every extra authorize parameter', async () => {
    vi.mocked(axios.get).mockResolvedValue({ request: { res: { responseUrl: RESPONSE_URL } } });

    await new SF_WebAppConnect({
      ...VALID_WEBAPP_PARAMETERS,
      clientId: HOSTILE_VALUE,
      redirectURI: HOSTILE_VALUE,
      state: HOSTILE_VALUE,
      scope: 'api refresh_token',
    }).requestAuthCode();

    const url = new URL(String(vi.mocked(axios.get).mock.calls[0][0]));

    // Nothing injected: only the parameters the flow actually defines.
    // `code_challenge` / `code_challenge_method` are the PKCE pair the library
    // now generates for every authorize request.
    expect([...url.searchParams.keys()].sort()).toEqual([
      'client_id',
      'code_challenge',
      'code_challenge_method',
      'redirect_uri',
      'response_type',
      'scope',
      'state',
    ]);

    expect(url.searchParams.get('client_id')).toBe(HOSTILE_VALUE);
    expect(url.searchParams.get('redirect_uri')).toBe(HOSTILE_VALUE);
    expect(url.searchParams.get('state')).toBe(HOSTILE_VALUE);
    expect(url.searchParams.get('scope')).toBe('api refresh_token');
    expect(url.searchParams.get('response_type')).toBe('code');
  });

  // FR9.3 — happy path
  it('requests the authorize endpoint and returns the redirect URL', async () => {
    vi.mocked(axios.get).mockResolvedValue({ request: { res: { responseUrl: RESPONSE_URL } } });

    const result = await new SF_WebAppConnect(VALID_WEBAPP_PARAMETERS).requestAuthCode();

    expect(result).toBe(RESPONSE_URL);

    const url = new URL(String(vi.mocked(axios.get).mock.calls[0][0]));
    expect(`${url.origin}${url.pathname}`).toBe(
      'https://login.salesforce.invalid/services/oauth2/authorize'
    );
    // The authorize call must never carry the Connected App secret.
    expect(url.search).not.toContain(VALID_WEBAPP_PARAMETERS.clientSecret);
  });

  // FR6.1 — must fail against the pre-fix query-string POST.
  it('sends the token exchange in a form body, never in the query string', async () => {
    const response = { status: 200, data: { access_token: 'test-access-token' } };
    vi.mocked(axios.post).mockResolvedValue(response);

    await new SF_WebAppConnect(VALID_WEBAPP_PARAMETERS).requestAccessTokenWithCode(
      'test-auth-code'
    );

    const [url, body, config] = vi.mocked(axios.post).mock.calls[0];

    // The URL carries none of the five parameters, and no secret.
    expect(url).toBe('https://login.salesforce.invalid/services/oauth2/token');
    for (const leaked of ['client_secret', 'code=', 'redirect_uri', 'grant_type', 'client_id']) {
      expect(String(url)).not.toContain(leaked);
    }
    expect(String(url)).not.toContain(VALID_WEBAPP_PARAMETERS.clientSecret);

    // The body carries all five.
    const parsed = new URLSearchParams(String(body));
    expect(parsed.get('grant_type')).toBe('authorization_code');
    expect(parsed.get('code')).toBe('test-auth-code');
    expect(parsed.get('client_id')).toBe(VALID_WEBAPP_PARAMETERS.clientId);
    expect(parsed.get('client_secret')).toBe(VALID_WEBAPP_PARAMETERS.clientSecret);
    expect(parsed.get('redirect_uri')).toBe(VALID_WEBAPP_PARAMETERS.redirectURI);

    expect(config?.headers?.['Content-Type']).toBe('application/x-www-form-urlencoded');
  });

  // SEC-4 — PKCE. Salesforce requires this by default on Connected Apps
  // created since Winter '23; without it the authorize request is rejected
  // outright with "missing required code challenge".
  describe('PKCE', () => {
    it('sends an S256 challenge on authorize and the matching verifier on exchange', async () => {
      vi.mocked(axios.get).mockResolvedValue({ request: { res: { responseUrl: RESPONSE_URL } } });
      vi.mocked(axios.post).mockResolvedValue({ status: 200, data: {} });

      const client = new SF_WebAppConnect(VALID_WEBAPP_PARAMETERS);
      await client.requestAuthCode();

      const url = new URL(String(vi.mocked(axios.get).mock.calls[0][0]));
      const challenge = url.searchParams.get('code_challenge');
      expect(url.searchParams.get('code_challenge_method')).toBe('S256');
      expect(challenge, 'a challenge must be present').toBeTruthy();

      const verifier = client.codeVerifier as string;
      expect(verifier, 'the verifier must be retrievable for the callback request').toBeTruthy();

      // The challenge must actually be the digest of the verifier: a pair that
      // does not verify is worse than no PKCE, because it looks protected.
      const expected = createHash('sha256').update(verifier, 'ascii').digest('base64url');
      expect(challenge).toBe(expected);

      await client.requestAccessTokenWithCode('test-auth-code');
      const body = new URLSearchParams(String(vi.mocked(axios.post).mock.calls[0][1]));
      expect(body.get('code_verifier')).toBe(verifier);
    });

    it('never puts the verifier in the authorize URL', async () => {
      vi.mocked(axios.get).mockResolvedValue({ request: { res: { responseUrl: RESPONSE_URL } } });

      const client = new SF_WebAppConnect(VALID_WEBAPP_PARAMETERS);
      await client.requestAuthCode();

      // The verifier is the secret half. Putting it in the authorize URL would
      // hand an interceptor the exact value PKCE exists to withhold.
      const requested = String(vi.mocked(axios.get).mock.calls[0][0]);
      expect(requested).not.toContain(client.codeVerifier as string);
      expect(requested).not.toContain('code_verifier');
    });

    it('generates a fresh pair per instance', async () => {
      vi.mocked(axios.get).mockResolvedValue({ request: { res: { responseUrl: RESPONSE_URL } } });

      const first = new SF_WebAppConnect(VALID_WEBAPP_PARAMETERS);
      const second = new SF_WebAppConnect(VALID_WEBAPP_PARAMETERS);
      await first.requestAuthCode();
      await second.requestAuthCode();

      expect(first.codeVerifier).not.toBe(second.codeVerifier);
    });

    it('accepts a caller-supplied verifier and derives its challenge', async () => {
      vi.mocked(axios.get).mockResolvedValue({ request: { res: { responseUrl: RESPONSE_URL } } });

      // 43 characters from the unreserved set — the RFC 7636 minimum.
      const supplied = 'a'.repeat(43);
      const client = new SF_WebAppConnect({ ...VALID_WEBAPP_PARAMETERS, code_verifier: supplied });
      await client.requestAuthCode();

      expect(client.codeVerifier).toBe(supplied);
      const url = new URL(String(vi.mocked(axios.get).mock.calls[0][0]));
      expect(url.searchParams.get('code_challenge')).toBe(
        createHash('sha256').update(supplied, 'ascii').digest('base64url')
      );
    });

    it('lets an explicit exchange verifier win over the instance one', async () => {
      vi.mocked(axios.get).mockResolvedValue({ request: { res: { responseUrl: RESPONSE_URL } } });
      vi.mocked(axios.post).mockResolvedValue({ status: 200, data: {} });

      // The real web-application shape: the instance that built the authorize
      // URL is gone, and the callback passes the verifier it persisted.
      const client = new SF_WebAppConnect(VALID_WEBAPP_PARAMETERS);
      await client.requestAuthCode();

      const fromSession = 'b'.repeat(43);
      await client.requestAccessTokenWithCode('test-auth-code', fromSession);

      const body = new URLSearchParams(String(vi.mocked(axios.post).mock.calls[0][1]));
      expect(body.get('code_verifier')).toBe(fromSession);
    });

    it('rejects a verifier that violates RFC 7636 without echoing it', () => {
      const tooShort = 'short';
      expect(
        () => new SF_WebAppConnect({ ...VALID_WEBAPP_PARAMETERS, code_verifier: tooShort })
      ).toThrow(/codeVerifier/);

      try {
        // eslint-disable-next-line no-new
        new SF_WebAppConnect({ ...VALID_WEBAPP_PARAMETERS, code_verifier: 'not valid!' });
        expect.unreachable('an invalid verifier must throw');
      } catch (error) {
        // It is a secret; the message names the parameter, never its value.
        expect((error as Error).message).not.toContain('not valid!');
      }
    });
  });
});

// ── U4 transport-client-auth: clientAuth, the optional secret, and Transport ──

const FORM = 'application/x-www-form-urlencoded';
const VERIFIER = 'a'.repeat(43);
const { clientSecret: _secret, ...PUBLIC_WEBAPP_PARAMETERS } = VALID_WEBAPP_PARAMETERS;
const ENCODED_REDIRECT = 'https%3A%2F%2Fapp.example.invalid%2Fcallback';

/** What a synchronous call threw, or `undefined`. */
function thrownBy(action: () => unknown): unknown {
  try {
    action();
  } catch (error) {
    return error;
  }
  return undefined;
}

/** What an asynchronous call rejected with, failing the test if it resolved. */
async function rejectionOf(action: () => Promise<unknown>): Promise<unknown> {
  try {
    await action();
  } catch (error) {
    return error;
  }
  throw new Error('expected the call to reject');
}

function exchangeCall() {
  const [url, body, config] = vi.mocked(axios.post).mock.calls[0];
  return { url: String(url), body: String(body), config };
}

describe('SF_WebAppConnect clientAuth and public client (U4)', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(axios.get).mockResolvedValue({ request: { res: { responseUrl: RESPONSE_URL } } });
    vi.mocked(axios.post).mockResolvedValue({ status: 200, data: {} });
  });

  // BR3.1, NFR2.7 — AC3.2.1
  it("AC3.2.1: rejects a clientAuth outside 'post' | 'basic', naming the field and never the value", () => {
    for (const value of ['plain', '', 42]) {
      const error = thrownBy(
        () => new SF_WebAppConnect({ ...VALID_WEBAPP_PARAMETERS, clientAuth: value as never })
      );
      expect(error).toMatchObject({ name: 'InvalidParameterError', field: 'clientAuth' });
      expect((error as Error).message).toMatch(/^client-sf-oauth: /);
      if (value !== '') {
        expect((error as Error).message).not.toContain(String(value));
      }
    }
    expect(axios.get).not.toHaveBeenCalled();
    expect(axios.post).not.toHaveBeenCalled();
  });

  // BR3.3, NFR2.7 — AC3.2.2
  it("AC3.2.2: rejects clientAuth 'basic' without a clientSecret before any I/O", () => {
    const error = thrownBy(
      () => new SF_WebAppConnect({ ...PUBLIC_WEBAPP_PARAMETERS, clientAuth: 'basic' })
    );
    expect(error).toMatchObject({ name: 'InvalidParameterError', field: 'clientSecret' });
    expect(axios.post).not.toHaveBeenCalled();
  });

  // BR3.2 — AC4.1.3: only `undefined` means "no secret".
  it('AC4.1.3: still rejects a blank or non-string clientSecret', () => {
    for (const value of ['', '  ', null, 0]) {
      const error = thrownBy(
        () => new SF_WebAppConnect({ ...VALID_WEBAPP_PARAMETERS, clientSecret: value as never })
      );
      expect(error).toMatchObject({ name: 'InvalidParameterError', field: 'clientSecret' });
    }
  });

  // BR2.2, BR2.3, NFR2.1 — AC3.1.1 (credential handling, red first)
  it("AC3.1.1: 'basic' sends the secret only in the exact Authorization header", async () => {
    await new SF_WebAppConnect({
      ...VALID_WEBAPP_PARAMETERS,
      clientAuth: 'basic',
      code_verifier: VERIFIER,
    }).requestAccessTokenWithCode('test-auth-code');

    const { url, body, config } = exchangeCall();
    expect(config?.headers).toEqual({
      'Content-Type': FORM,
      Authorization: PLACEHOLDER_BASIC_HEADER,
    });
    expect(body).toBe(
      `grant_type=authorization_code&code=test-auth-code&client_id=test-client-id&redirect_uri=${ENCODED_REDIRECT}&code_verifier=${VERIFIER}`
    );
    expect(body).not.toContain(VALID_WEBAPP_PARAMETERS.clientSecret);
    expect(url).not.toContain(VALID_WEBAPP_PARAMETERS.clientSecret);
  });

  // BR6.1, NFR2.5 — AC3.1.3 (credential handling, red first): redaction through the flow
  it("AC3.1.3: redacts a 'basic' exchange rejection that carries the Authorization header", async () => {
    vi.mocked(axios.post).mockRejectedValue(
      axiosRejectionWithCredentials({ authorization: PLACEHOLDER_BASIC_HEADER })
    );
    const client = new SF_WebAppConnect({ ...VALID_WEBAPP_PARAMETERS, clientAuth: 'basic' });

    const thrown = await rejectionOf(() =>
      client.requestAccessTokenWithCode('test-auth-code', VERIFIER)
    );

    // The request really was a 'basic' request ...
    expect(exchangeCall().config?.headers?.Authorization).toBe(PLACEHOLDER_BASIC_HEADER);
    // ... and nothing of it survives into what the caller can log.
    const rendered = serializeEveryWay(thrown);
    for (const needle of CREDENTIAL_NEEDLES) {
      expect(rendered).not.toContain(needle);
    }
    expect(thrown).toMatchObject({ name: 'OAuthRequestError', status: 400 });
    expect((thrown as Error).message).toBe(
      'client-sf-oauth: authorization code token exchange failed with HTTP 400 — invalid_grant: authentication failure'
    );
  });

  // BR2.4, FR4.3 — AC4.1.2 (credential handling, red first)
  it('AC4.1.2: a public client sends client_id and the verifier, and no secret anywhere', async () => {
    await new SF_WebAppConnect(PUBLIC_WEBAPP_PARAMETERS).requestAccessTokenWithCode(
      'test-auth-code',
      VERIFIER
    );

    const { body, config } = exchangeCall();
    expect([...new URLSearchParams(body).keys()].sort()).toEqual([
      'client_id',
      'code',
      'code_verifier',
      'grant_type',
      'redirect_uri',
    ]);
    expect(config?.headers).toEqual({ 'Content-Type': FORM });
  });

  // BR4.1, NFR2.6 — AC4.1.7
  it('AC4.1.7: a public client refuses to exchange a code without a verifier, before any I/O', async () => {
    const client = new SF_WebAppConnect(PUBLIC_WEBAPP_PARAMETERS);

    const thrown = await rejectionOf(() => client.requestAccessTokenWithCode('test-auth-code'));

    expect(thrown).toMatchObject({ name: 'InvalidParameterError', field: 'codeVerifier' });
    expect(axios.post).not.toHaveBeenCalled();
  });

  // NFR-design R-01 — AC4.1.7: the guard runs at the exchange, not at construction.
  it('AC4.1.7: constructs a public client without a verifier', () => {
    const client = thrownBy(() => new SF_WebAppConnect(PUBLIC_WEBAPP_PARAMETERS));
    expect(client).toBeUndefined();
  });

  // BR3.7, NFR2.8
  it('NFR2.8: never forwards clientAuth to the authorize URL', async () => {
    await new SF_WebAppConnect({
      ...VALID_WEBAPP_PARAMETERS,
      clientAuth: 'basic',
    }).requestAuthCode();

    const requested = String(vi.mocked(axios.get).mock.calls[0][0]);
    expect(new URL(requested).searchParams.has('clientAuth')).toBe(false);
    expect(requested).not.toContain('basic');
  });

  // NFR1.1, BR5.1 — AC3.1.2, AC3.2.3: no new option means the 0.8.1 request, byte for byte.
  it('NFR1.1: sends the 0.8.1 exchange body byte for byte with the 0.8.1 headers only', async () => {
    await new SF_WebAppConnect({
      ...VALID_WEBAPP_PARAMETERS,
      code_verifier: VERIFIER,
    }).requestAccessTokenWithCode('test-auth-code');

    const { url, body, config } = exchangeCall();
    expect(url).toBe('https://login.salesforce.invalid/services/oauth2/token');
    expect(body).toBe(
      'grant_type=authorization_code&code=test-auth-code&client_id=test-client-id' +
        `&client_secret=test-client-secret&redirect_uri=${ENCODED_REDIRECT}&code_verifier=${VERIFIER}`
    );
    expect(config?.headers).toEqual({ 'Content-Type': FORM });
  });

  // NFR2.3 — no redirect on the token POST; the authorize GET still follows them.
  it('NFR2.3: sets maxRedirects 0 on the exchange and nothing on the authorize GET', async () => {
    const client = new SF_WebAppConnect(VALID_WEBAPP_PARAMETERS);
    await client.requestAuthCode();
    await client.requestAccessTokenWithCode('test-auth-code');

    expect(exchangeCall().config?.maxRedirects).toBe(0);
    expect(vi.mocked(axios.get).mock.calls[0]).toHaveLength(1);
  });
});
