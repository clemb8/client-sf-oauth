/**
 * Transport: the single path from every flow to the network.
 *
 * Imports '../transport' directly. The module has no public caller (it is not
 * exported from the entry point), which is the sanctioned exception that
 * `utils.test.ts` already uses.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('axios', () => ({ default: { post: vi.fn(), get: vi.fn() } }));

import axios from 'axios';
import { OAuthRequestError } from '../errors';
import { get, postForm } from '../transport';
import {
  CREDENTIAL_NEEDLES,
  PLACEHOLDER_BASIC_BASE64,
  PLACEHOLDER_BASIC_HEADER,
  VALID_WEBAPP_PARAMETERS,
  axiosRejectionWithCredentials,
  serializeEveryWay,
} from './fixtures';

const HOST = 'https://login.salesforce.invalid';
const PATH = 'services/oauth2/token';
const TOKEN_URL = `${HOST}/${PATH}`;
const OPERATION = 'test token request';
const ID = VALID_WEBAPP_PARAMETERS.clientId;
const SECRET = VALID_WEBAPP_PARAMETERS.clientSecret;
const FORM = 'application/x-www-form-urlencoded';

/** The [url, body, config] of the n-th mocked POST. */
function postCall(index = 0) {
  const [url, body, config] = vi.mocked(axios.post).mock.calls[index];
  return { url, body: String(body), config };
}

/** Run `action` and return what it threw, failing the test if it did not throw. */
async function captureThrown(action: () => unknown): Promise<unknown> {
  try {
    await action();
  } catch (error) {
    return error;
  }
  throw new Error('expected the call to throw');
}

describe('transport', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(axios.post).mockResolvedValue({ status: 200, data: {} });
    vi.mocked(axios.get).mockResolvedValue({ status: 200, data: {} });
  });

  // BR1.3 — AC3.1.5
  it('BR1.3: form-encodes the body in insertion order and returns the raw response', async () => {
    const response = { status: 200, data: { access_token: 'test-access-token' } };
    vi.mocked(axios.post).mockResolvedValue(response);

    const result = await postForm({
      host: HOST,
      path: PATH,
      operation: OPERATION,
      body: { grant_type: 'test', b: 'a b&c=d', a: '+' },
    });

    expect(result).toBe(response);
    const { url, body } = postCall();
    expect(url).toBe(TOKEN_URL);
    expect(body).toBe('grant_type=test&b=a+b%26c%3Dd&a=%2B');
  });

  // BR1.3, BR2.1 — credential placement inside the body order
  it('BR2.1: inserts client_id and client_secret right after credentialAfter, or appends them', async () => {
    const credential = { clientId: ID, clientSecret: SECRET };

    await postForm({
      host: HOST,
      path: PATH,
      operation: OPERATION,
      body: { grant_type: 'g', code: 'c', redirect_uri: 'r' },
      credential,
      credentialAfter: 'code',
    });
    await postForm({
      host: HOST,
      path: PATH,
      operation: OPERATION,
      body: { grant_type: 'g' },
      credential,
    });

    expect(postCall(0).body).toBe(
      `grant_type=g&code=c&client_id=${ID}&client_secret=${SECRET}&redirect_uri=r`
    );
    expect(postCall(1).body).toBe(`grant_type=g&client_id=${ID}&client_secret=${SECRET}`);
  });

  // BR2.1 — 'post' explicit and default are the same request, with no header
  it("BR2.1: 'post' and the default send the secret in the body and no Authorization header", async () => {
    await postForm({
      host: HOST,
      path: PATH,
      operation: OPERATION,
      body: { grant_type: 'g' },
      credential: { clientId: ID, clientSecret: SECRET, clientAuth: 'post' },
    });
    await postForm({
      host: HOST,
      path: PATH,
      operation: OPERATION,
      body: { grant_type: 'g' },
      credential: { clientId: ID, clientSecret: SECRET },
    });

    for (const index of [0, 1]) {
      const { body, config } = postCall(index);
      expect(new URLSearchParams(body).get('client_secret')).toBe(SECRET);
      expect(config?.headers).not.toHaveProperty('Authorization');
    }
  });

  // BR2.2, BR2.3 — AC3.1.1: exact bytes, RFC 6749 form encoding before base64
  it("BR2.3: 'basic' sends the exact Authorization bytes and no credential in the body", async () => {
    await postForm({
      host: HOST,
      path: PATH,
      operation: OPERATION,
      body: { grant_type: 'g' },
      credential: { clientId: 'my id', clientSecret: "a:b%c+d*!'()~", clientAuth: 'basic' },
    });

    const { url, body, config } = postCall();
    // base64("my+id:a%3Ab%25c%2Bd*%21%27%28%29%7E")
    expect(config?.headers?.Authorization).toBe(
      'Basic bXkraWQ6YSUzQWIlMjVjJTJCZColMjElMjclMjglMjklN0U='
    );
    // Verified live: Salesforce refuses client credentials when client_id is in the body too.
    expect(body).toBe('grant_type=g');
    expect(String(url)).not.toContain('a%3Ab');
  });

  // BR6.1, NFR2.5 — the fixture needles are what the encoder really produces.
  it('BR6.1: the placeholder Basic needles match the header Transport sends', async () => {
    await postForm({
      host: HOST,
      path: PATH,
      operation: OPERATION,
      body: { grant_type: 'g' },
      credential: { clientId: ID, clientSecret: SECRET, clientAuth: 'basic' },
    });

    expect(postCall().config?.headers?.Authorization).toBe(PLACEHOLDER_BASIC_HEADER);
    expect(PLACEHOLDER_BASIC_HEADER).toBe(`Basic ${PLACEHOLDER_BASIC_BASE64}`);
    expect(CREDENTIAL_NEEDLES).toEqual(
      expect.arrayContaining([PLACEHOLDER_BASIC_HEADER, PLACEHOLDER_BASIC_BASE64])
    );
  });

  // BR2.4 — AC4.1.2: public client
  it('BR2.4: a credential without a secret sends client_id only and no Authorization header', async () => {
    await postForm({
      host: HOST,
      path: PATH,
      operation: OPERATION,
      body: { grant_type: 'g', code: 'c' },
      credential: { clientId: ID },
      credentialAfter: 'grant_type',
    });

    const { body, config } = postCall();
    expect(body).toBe(`grant_type=g&client_id=${ID}&code=c`);
    expect(config?.headers).not.toHaveProperty('Authorization');
  });

  // NFR-design R-05 — no credential: nothing inserted, credentialAfter ignored
  it('inserts nothing and ignores credentialAfter when there is no credential', async () => {
    await postForm({
      host: HOST,
      path: PATH,
      operation: OPERATION,
      body: { grant_type: 'g', assertion: 'test.signed.jwt' },
      credentialAfter: 'not-a-body-key',
    });

    const { body, config } = postCall();
    expect(body).toBe('grant_type=g&assertion=test.signed.jwt');
    expect(config?.headers).not.toHaveProperty('Authorization');
  });

  // FD R-02 — programming errors fail before any I/O, and never place a secret twice
  it('throws a TypeError for an unknown credentialAfter key or credential keys in body', async () => {
    const credential = { clientId: ID, clientSecret: SECRET };
    const misuses: ReadonlyArray<{ body: Record<string, string>; credentialAfter?: string }> = [
      { body: { grant_type: 'g' }, credentialAfter: 'code' },
      { body: { grant_type: 'g', client_id: ID } },
      { body: { grant_type: 'g', client_secret: SECRET } },
    ];

    for (const misuse of misuses) {
      const thrown = await captureThrown(() =>
        postForm({ host: HOST, path: PATH, operation: OPERATION, credential, ...misuse })
      );
      expect(thrown).toBeInstanceOf(TypeError);
      expect((thrown as Error).message).toMatch(/^client-sf-oauth: /);
      expect(serializeEveryWay(thrown)).not.toContain(SECRET);
    }
    expect(axios.post).not.toHaveBeenCalled();
  });

  // BR1.4 — per-flow Content-Type
  it('BR1.4: sets the form Content-Type by default and none with formContentType false', async () => {
    await postForm({ host: HOST, path: PATH, operation: OPERATION, body: { a: '1' } });
    await postForm({
      host: HOST,
      path: PATH,
      operation: OPERATION,
      body: { a: '1' },
      formContentType: false,
    });

    expect(postCall(0).config?.headers?.['Content-Type']).toBe(FORM);
    expect(postCall(1).config?.headers).not.toHaveProperty('Content-Type');
  });

  // NFR2.3 — no redirects on token POSTs; the authorize GET keeps the default
  it('NFR2.3: sets maxRedirects 0 on every POST and leaves the GET untouched', async () => {
    await postForm({ host: HOST, path: PATH, operation: OPERATION, body: { a: '1' } });
    await get({
      url: `${HOST}/services/oauth2/authorize?response_type=code`,
      operation: OPERATION,
    });

    expect(postCall().config?.maxRedirects).toBe(0);
    expect(vi.mocked(axios.get).mock.calls[0]).toEqual([
      `${HOST}/services/oauth2/authorize?response_type=code`,
    ]);
  });

  // NFR2.2 — a new headers object per request, never shared or retained
  it('NFR2.2: builds a fresh headers object for every request', async () => {
    const credential = { clientId: ID, clientSecret: SECRET, clientAuth: 'basic' as const };
    await postForm({ host: HOST, path: PATH, operation: OPERATION, body: { a: '1' }, credential });
    await postForm({ host: HOST, path: PATH, operation: OPERATION, body: { a: '1' }, credential });

    const first = postCall(0).config?.headers;
    const second = postCall(1).config?.headers;
    expect(first).not.toBe(second);
    expect(first).toEqual(second);
  });

  // NFR2.4, NFR2.5 — AC3.1.3: the single redaction call site
  it('NFR2.4: converts a rejection into a redacted OAuthRequestError naming the operation', async () => {
    vi.mocked(axios.post).mockRejectedValue(
      axiosRejectionWithCredentials({
        authorization: PLACEHOLDER_BASIC_HEADER,
      })
    );
    vi.mocked(axios.get).mockRejectedValue(axiosRejectionWithCredentials());

    const posted = await captureThrown(() =>
      postForm({
        host: HOST,
        path: PATH,
        operation: OPERATION,
        body: { a: '1' },
        credential: { clientId: ID, clientSecret: SECRET, clientAuth: 'basic' },
      })
    );
    const got = await captureThrown(() => get({ url: `${HOST}/x`, operation: 'test authorize' }));

    expect(posted).toBeInstanceOf(OAuthRequestError);
    expect((posted as Error).message).toBe(
      `client-sf-oauth: ${OPERATION} failed with HTTP 400 — invalid_grant: authentication failure`
    );
    expect((got as Error).message).toMatch(/^client-sf-oauth: test authorize failed with HTTP 400/);
    for (const thrown of [posted, got]) {
      const rendered = serializeEveryWay(thrown);
      for (const needle of CREDENTIAL_NEEDLES) {
        expect(rendered).not.toContain(needle);
      }
    }
  });

  // NFR2.3 — a redirect answer surfaces as its 3xx status, redacted
  it('NFR2.3: reports a 307 answer as OAuthRequestError with status 307 and no needle', async () => {
    vi.mocked(axios.post).mockRejectedValue(axiosRejectionWithCredentials({ status: 307 }));

    const thrown = await captureThrown(() =>
      postForm({ host: HOST, path: PATH, operation: OPERATION, body: { a: '1' } })
    );

    expect(thrown).toBeInstanceOf(OAuthRequestError);
    expect((thrown as OAuthRequestError).status).toBe(307);
    const rendered = serializeEveryWay(thrown);
    for (const needle of CREDENTIAL_NEEDLES) {
      expect(rendered).not.toContain(needle);
    }
  });
});
