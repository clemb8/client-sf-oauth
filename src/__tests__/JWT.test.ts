import { beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('axios', () => ({ default: { post: vi.fn(), get: vi.fn() } }));
vi.mock('jsonwebtoken', () => ({ sign: vi.fn(() => 'test.signed.jwt') }));
vi.mock('fs', () => ({ default: { readFileSync: vi.fn(() => '-----BEGIN FAKE TEST KEY-----') } }));

import axios from 'axios';
import fs from 'fs';
import { sign } from 'jsonwebtoken';
import { SF_JWTConnect } from '../index';
import {
  CREDENTIAL_NEEDLES,
  VALID_JWT_PARAMETERS,
  axiosRejectionWithCredentials,
  serializeEveryWay,
} from './fixtures';

/** Run `action` and return what it threw, failing the test if it did not throw. */
async function captureThrown(action: () => unknown): Promise<unknown> {
  try {
    await action();
  } catch (error) {
    return error;
  }
  throw new Error('expected the call to throw');
}

describe('SF_JWTConnect', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(fs.readFileSync).mockReturnValue('-----BEGIN FAKE TEST KEY-----');
    // `vi.mocked(sign)` is typed by sign's last (callback, `void`) overload, so a
    // return value cannot be set directly; an implementation returning the token
    // is assignable to it and matches the synchronous overload the flow calls.
    vi.mocked(sign).mockImplementation(() => 'test.signed.jwt');
  });

  // FR9.3 — happy path
  it('signs a JWT from the key file and exchanges it for an access token', async () => {
    const response = { status: 200, data: { access_token: 'test-access-token' } };
    vi.mocked(axios.post).mockResolvedValue(response);

    const connection = new SF_JWTConnect({
      clientId: 'test-client-id',
      username: 'test@example.invalid',
      secret: './test-key.pem',
    });

    const result = await connection.createJWTAndGetAccessToken('test-passphrase');

    expect(result).toBe(response);
    expect(fs.readFileSync).toHaveBeenCalledWith('./test-key.pem', 'utf8');

    const claims = vi.mocked(sign).mock.calls[0][0] as Record<string, unknown>;
    expect(claims.iss).toBe('test-client-id');
    expect(claims.sub).toBe('test@example.invalid');
    expect(claims.aud).toBe('https://login.salesforce.com');

    const [url, body] = vi.mocked(axios.post).mock.calls[0];
    expect(url).toBe('https://login.salesforce.com/services/oauth2/token');

    const parsed = new URLSearchParams(String(body));
    expect(parsed.get('grant_type')).toBe('urn:ietf:params:oauth:grant-type:jwt-bearer');
    expect(parsed.get('assertion')).toBe('test.signed.jwt');
  });

  // US12.1 AC12.1.2 (thin spot TD-11), NFR2.2 — sad path: the key path is never echoed.
  it('throws InvalidParameterError on secret, without the path, when the key file cannot be read', async () => {
    const keyPath = './missing-test-key.pem';
    vi.mocked(fs.readFileSync).mockImplementation(() => {
      throw Object.assign(new Error(`ENOENT: no such file or directory, open '${keyPath}'`), {
        code: 'ENOENT',
      });
    });

    const thrown = await captureThrown(
      () => new SF_JWTConnect({ ...VALID_JWT_PARAMETERS, secret: keyPath, secretText: false })
    );

    expect(thrown).toMatchObject({ name: 'InvalidParameterError', field: 'secret' });
    expect((thrown as Error).message).toMatch(/^client-sf-oauth: parameter "secret" /);
    expect((thrown as Error).message).toContain('(ENOENT)');
    // Neither the message nor an attached cause may carry the path.
    const rendered = serializeEveryWay(thrown);
    expect(rendered).not.toContain(keyPath);
    expect(rendered).not.toContain('missing-test-key');
    expect(axios.post).not.toHaveBeenCalled();
  });

  // US12.1 AC12.1.2 (thin spot TD-11), NFR2.2 — sad path: the rejection is redacted.
  it('redacts a rejected token request down to the status and the Salesforce error', async () => {
    vi.mocked(axios.post).mockRejectedValue(axiosRejectionWithCredentials());
    const connection = new SF_JWTConnect(VALID_JWT_PARAMETERS);

    const thrown = await captureThrown(() => connection.createJWTAndGetAccessToken());
    const rendered = serializeEveryWay(thrown);

    for (const needle of CREDENTIAL_NEEDLES) {
      expect(rendered).not.toContain(needle);
    }
    expect(thrown).not.toHaveProperty('config');
    expect(thrown).not.toHaveProperty('request');
    expect(thrown).not.toHaveProperty('cause');
    expect(thrown).toMatchObject({
      name: 'OAuthRequestError',
      status: 400,
      error: 'invalid_grant',
      errorDescription: 'authentication failure',
    });
    expect((thrown as Error).message).toMatch(
      /^client-sf-oauth: JWT bearer token request failed with HTTP 400/
    );
  });

  // US12.1 AC12.1.2 (thin spot TD-11) — the sandbox origin is the audience and the endpoint.
  it("targets test.salesforce.com for both the audience and the endpoint when environment is 'dev'", async () => {
    vi.mocked(axios.post).mockResolvedValue({ status: 200, data: {} });

    await new SF_JWTConnect({
      ...VALID_JWT_PARAMETERS,
      environment: 'dev',
    }).createJWTAndGetAccessToken();

    const claims = vi.mocked(sign).mock.calls[0][0] as Record<string, unknown>;
    expect(claims.aud).toBe('https://test.salesforce.com');
    expect(vi.mocked(axios.post).mock.calls[0][0]).toBe(
      'https://test.salesforce.com/services/oauth2/token'
    );
  });

  // US12.1 AC12.1.2 (thin spot TD-11) — a caller-supplied expiry is the exp claim.
  it('uses an explicit expiration as the exp claim', () => {
    const expiration = 1_900_000_000;

    new SF_JWTConnect({ ...VALID_JWT_PARAMETERS, expiration }).createJWT();

    const claims = vi.mocked(sign).mock.calls[0][0] as Record<string, unknown>;
    expect(claims.exp).toBe(expiration);
  });

  // US12.1 AC12.1.2 (thin spot TD-11) — key text is used as-is, with no filesystem access.
  it('signs with the key text and never reads a file when secretText is true', () => {
    new SF_JWTConnect(VALID_JWT_PARAMETERS).createJWT();

    expect(fs.readFileSync).not.toHaveBeenCalled();
    expect(vi.mocked(sign).mock.calls[0][1]).toBe(VALID_JWT_PARAMETERS.secret);
  });

  // US6.1 AC6.1.3 — loginUrl is validated at the constructor boundary.
  describe('loginUrl validation', () => {
    const MY_DOMAIN = 'https://acme.my.salesforce.invalid';

    // BR1.1, BR1.2, NFR2.1, NFR2.2, NFR2.5 — each value is rejected without being echoed.
    it.each([
      ['NFR2.1: plain http', 'http://acme.my.salesforce.invalid'],
      ['NFR2.1: a relative host', 'acme.my.salesforce.invalid'],
      ['NFR2.1: a relative path', '/services/oauth2/token'],
      ['NFR2.1: an empty string', ''],
      ['NFR2.1: null', null],
      ['NFR2.1: a number', 42],
      ['BR1.2: a query', `${MY_DOMAIN}?x=1`],
      ['BR1.2: a bare query marker', `${MY_DOMAIN}/portal?`],
      ['BR1.2: a fragment', `${MY_DOMAIN}#a`],
      ['BR1.2: a bare fragment marker', `${MY_DOMAIN}#`],
      ['NFR2.2: a leading space', ` ${MY_DOMAIN}`],
      ['NFR2.2: a trailing space', `${MY_DOMAIN} `],
      ['NFR2.2: an embedded tab', 'https://acme.my.sales\tforce.invalid'],
      ['NFR2.2: a backslash', `${MY_DOMAIN}\\portal`],
      ['NFR2.2: a user name', 'https://user@acme.my.salesforce.invalid'],
      ['NFR2.2: a user name and password', 'https://u:p@acme.my.salesforce.invalid'],
      ['NFR2.2: a password without a user name', 'https://:p@acme.my.salesforce.invalid'],
      ['NFR2.2: the default port', `${MY_DOMAIN}:443`],
      ['NFR2.2: an explicit port', `${MY_DOMAIN}:8443`],
      ['NFR2.2: an empty authority', 'https:///a.invalid'],
      ['NFR2.2: an empty user-info marker', 'https://@a.invalid'],
      ['NFR2.2: an IPv6 literal', 'https://[::1]'],
      ['NFR2.2: a zero-width space', 'https://acme​.my.salesforce.invalid'],
      ['NFR2.2: a non-ASCII host', 'https://acmé.my.salesforce.invalid'],
      ['NFR2.3: an uppercase scheme', 'HTTPS://acme.my.salesforce.invalid'],
      // Code review R-01 — numeric and local hosts are never a Salesforce login host.
      ['NFR2.2: an IPv4 loopback', 'https://127.0.0.1'],
      ['NFR2.2: a link-local metadata address', 'https://169.254.169.254'],
      ['NFR2.2: a decimal IPv4 host', 'https://2130706433'],
      ['NFR2.2: a hexadecimal IPv4 host', 'https://0x7f.1'],
      ['NFR2.2: a single-label host', 'https://localhost'],
      // Code review R-02 — the host is the canonical lower-case DNS name.
      ['NFR2.3: an uppercase host', 'https://ACME.my.salesforce.invalid'],
      ['NFR2.3: an empty host label', 'https://a..my.salesforce.invalid'],
      ['NFR2.3: a label ending in a hyphen', 'https://a-.my.salesforce.invalid'],
      ['NFR2.3: a trailing dot on the host', 'https://acme.my.salesforce.invalid.'],
      // Code review R-03 — the path is sent as written, so it may not be rewritten by the parser.
      ['NFR2.3: a dot-dot path segment', `${MY_DOMAIN}/portal/../other`],
      ['NFR2.3: a dot path segment', `${MY_DOMAIN}/./portal`],
      ['NFR2.3: a percent-encoded path', `${MY_DOMAIN}/%2e%2e/portal`],
    ])('rejects %s with InvalidParameterError on loginUrl', async (_label, loginUrl) => {
      const thrown = await captureThrown(
        () =>
          new SF_JWTConnect({
            ...VALID_JWT_PARAMETERS,
            loginUrl: loginUrl as unknown as string,
          })
      );

      expect(thrown).toMatchObject({ name: 'InvalidParameterError', field: 'loginUrl' });
      const message = (thrown as Error).message;
      expect(message).toMatch(/^client-sf-oauth: parameter "loginUrl" /);
      // NFR2.5 — the message never carries the supplied value.
      if (typeof loginUrl === 'string' && loginUrl.trim().length > 0) {
        expect(message).not.toContain(loginUrl.trim());
        expect(message).not.toContain('acme');
      }
    });

    // BR1.3 — a My Domain origin, a trailing slash and an Experience Cloud path are accepted.
    it.each([
      ['a My Domain origin', MY_DOMAIN],
      ['an origin with a trailing slash', `${MY_DOMAIN}/`],
      ['an Experience Cloud path', 'https://acme.my.site.invalid/portal'],
      [
        'a sandbox My Domain with a double hyphen',
        'https://acme--uat.sandbox.my.salesforce.invalid',
      ],
      ['a digit in a host label', 'https://acme2.my.salesforce.invalid'],
    ])('BR1.3: accepts %s', (_label, loginUrl) => {
      expect(() => new SF_JWTConnect({ ...VALID_JWT_PARAMETERS, loginUrl })).not.toThrow();
    });

    // BR1.8, NFR2.6 — an invalid loginUrl fails before the key file is read.
    it('BR1.8: validates loginUrl before reading the key file', async () => {
      vi.mocked(fs.readFileSync).mockImplementation(() => {
        throw Object.assign(new Error('ENOENT'), { code: 'ENOENT' });
      });

      const thrown = await captureThrown(
        () =>
          new SF_JWTConnect({
            ...VALID_JWT_PARAMETERS,
            secret: './missing-test-key.pem',
            secretText: false,
            loginUrl: 'http://acme.my.salesforce.invalid',
          })
      );

      expect(thrown).toMatchObject({ name: 'InvalidParameterError', field: 'loginUrl' });
      expect(fs.readFileSync).not.toHaveBeenCalled();
    });
  });

  // US6.1 AC6.1.1, AC6.1.2 — the audience and the endpoint follow loginUrl.
  describe('loginUrl audience and endpoint', () => {
    const MY_DOMAIN = 'https://acme.my.salesforce.invalid';

    beforeEach(() => {
      vi.mocked(axios.post).mockResolvedValue({ status: 200, data: {} });
    });

    /** Mint and exchange once, returning the aud claim and the POST target. */
    async function audienceAndEndpoint(
      overrides: Record<string, unknown>
    ): Promise<{ aud: unknown; url: unknown }> {
      await new SF_JWTConnect({
        ...VALID_JWT_PARAMETERS,
        ...overrides,
      }).createJWTAndGetAccessToken();
      const claims = vi.mocked(sign).mock.calls[0][0] as Record<string, unknown>;
      return { aud: claims.aud, url: vi.mocked(axios.post).mock.calls[0][0] };
    }

    // BR1.4, BR1.5, BR1.6, AC6.1.1 — loginUrl wins over environment, silently.
    it('BR1.6: uses loginUrl as the audience and endpoint base, ignoring environment', async () => {
      const { aud, url } = await audienceAndEndpoint({ loginUrl: MY_DOMAIN, environment: 'dev' });

      expect(aud).toBe(MY_DOMAIN);
      expect(url).toBe(`${MY_DOMAIN}/services/oauth2/token`);
    });

    // BR1.4 — a trailing slash yields the same assertion and the same request.
    it('BR1.4: removes trailing slashes from the audience', async () => {
      const { aud, url } = await audienceAndEndpoint({ loginUrl: `${MY_DOMAIN}//` });

      expect(aud).toBe(MY_DOMAIN);
      expect(url).toBe(`${MY_DOMAIN}/services/oauth2/token`);
    });

    // BR1.3, BR1.5, NFR2.3 — an Experience Cloud path is kept in both.
    it('BR1.5: keeps an Experience Cloud path in the audience and the endpoint', async () => {
      const site = 'https://acme.my.site.invalid/portal';
      const { aud, url } = await audienceAndEndpoint({ loginUrl: `${site}/` });

      expect(aud).toBe(site);
      expect(url).toBe(`${site}/services/oauth2/token`);
    });

    // BR1.7, NFR1.1, AC6.1.2 — without loginUrl, any non-'dev' environment is production.
    it('BR1.7: targets login.salesforce.com for a non-dev environment without loginUrl', async () => {
      const { aud, url } = await audienceAndEndpoint({ environment: 'prod' });

      expect(aud).toBe('https://login.salesforce.com');
      expect(url).toBe('https://login.salesforce.com/services/oauth2/token');
    });

    // NFR2.7 — a failure at a loginUrl endpoint is redacted like any other.
    it('NFR2.7: redacts a rejected token request sent to a loginUrl endpoint', async () => {
      vi.mocked(axios.post).mockRejectedValue(axiosRejectionWithCredentials());
      const connection = new SF_JWTConnect({ ...VALID_JWT_PARAMETERS, loginUrl: MY_DOMAIN });

      const thrown = await captureThrown(() => connection.createJWTAndGetAccessToken());
      const rendered = serializeEveryWay(thrown);

      for (const needle of CREDENTIAL_NEEDLES) {
        expect(rendered).not.toContain(needle);
      }
      expect(rendered).not.toContain('test.signed.jwt');
      expect(thrown).not.toHaveProperty('config');
      expect(thrown).not.toHaveProperty('cause');
      expect(thrown).toMatchObject({ name: 'OAuthRequestError', status: 400 });
      expect(vi.mocked(axios.post).mock.calls[0][0]).toBe(`${MY_DOMAIN}/services/oauth2/token`);
    });
  });
});

// U4 transport-client-auth — the JWT request now goes through Transport and
// must still send exactly what 0.8.1 sent.
describe('SF_JWTConnect through Transport (U4)', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(sign).mockImplementation(() => 'test.signed.jwt');
    vi.mocked(axios.post).mockResolvedValue({ status: 200, data: {} });
  });

  // NFR2.3 — no redirect is followed on a token POST.
  it('NFR2.3: posts the assertion with maxRedirects 0', async () => {
    await new SF_JWTConnect(VALID_JWT_PARAMETERS).createJWTAndGetAccessToken();

    const [, , config] = vi.mocked(axios.post).mock.calls[0];
    expect(config?.maxRedirects).toBe(0);
  });

  // BR1.4, NFR1.1 — the library sets no Content-Type, and the body is unchanged.
  it('BR1.4: sets no Content-Type and sends the 0.8.1 body byte for byte', async () => {
    await new SF_JWTConnect(VALID_JWT_PARAMETERS).createJWTAndGetAccessToken();

    const [, body, config] = vi.mocked(axios.post).mock.calls[0];
    expect(config?.headers?.['Content-Type']).toBeUndefined();
    expect(config?.headers?.Authorization).toBeUndefined();
    expect(String(body)).toBe(
      'grant_type=urn%3Aietf%3Aparams%3Aoauth%3Agrant-type%3Ajwt-bearer&assertion=test.signed.jwt'
    );
  });
});
