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
});
