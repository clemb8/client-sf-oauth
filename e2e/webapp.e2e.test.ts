/**
 * Web Server (authorization code) flow, against a real Salesforce org.
 *
 * **This flow cannot be fully automated.** Its middle step is a human logging
 * in to Salesforce in a browser and granting consent; there is no headless
 * substitute that does not amount to scripting a login form, which would be
 * both brittle and a credential-handling liability in its own right.
 *
 * So this suite tests the two halves that ARE machine-verifiable:
 *
 *  - the authorize URL this library builds is one Salesforce accepts;
 *  - the token exchange sends its parameters where it claims to, and fails
 *    safely on a bad code.
 *
 * The full round trip is available as an opt-in manual run: paste a real code
 * into `SF_WEB_AUTH_CODE` and the final test unskips. See e2e/README.md.
 *
 * `SF_WEB_CLIENT_SECRET` is optional (FR4.4). Without it every case runs the
 * flow as a public client, where PKCE alone protects the exchange. With it, an
 * extra probe checks that Salesforce accepts the secret in an
 * `Authorization: Basic` header (`clientAuth: 'basic'`).
 */

import { describe, expect, it } from 'vitest';
import axios from 'axios';
import { SF_WebAppConnect } from '../src/index';
import { createPkcePair } from '../src/pkce';
import { postForm } from '../src/transport';
import { env, hasEnv, optionalEnv, skipReason } from './helpers/env';
import { expectNoCredentialLeak, expectRedactedOAuthError, expectTokenResponse } from './helpers/assertions';
import { fetchUserInfo, revokeToken } from './helpers/salesforce';

const run = hasEnv('webapp');
const webSecret = optionalEnv('SF_WEB_CLIENT_SECRET');

/**
 * OAuth errors that mean "the code was rejected" for a deliberately invalid
 * code: a well-formed-but-wrong code yields `invalid_grant`; a code Salesforce
 * cannot even parse yields `unknown_error`.
 */
const INVALID_CODE_ERRORS = ['invalid_grant', 'unknown_error', 'invalid_request'] as const;

/**
 * BR6.3, NFR1.2 — answers from the introspection endpoint that prove the client
 * authenticated: Salesforce checks client credentials first, then rejects the
 * dummy token. A failed client authentication is `invalid_client` instead.
 */
const CLIENT_ACCEPTED_ERRORS = ['unsupported_token_type', 'invalid_token'] as const;

/**
 * Probe client authentication on `/services/oauth2/introspect` through the
 * library's own Transport, so the header and body are exactly what the flows send.
 *
 * Why not an invalid authorization code: Salesforce answers every code it cannot
 * redeem with `unknown_error` ("retry your request") BEFORE checking the client.
 * Verified live: a wrong secret gets that same answer, in both modes, so an
 * invalid-code request cannot tell an accepted client from a rejected one.
 */
async function probeClientAuth(
  clientAuth: 'post' | 'basic',
  clientSecret: string
): Promise<{ accepted: boolean; error?: string }> {
  try {
    const response = await postForm({
      host: env('SF_WEB_HOST'),
      path: 'services/oauth2/introspect',
      operation: 'client authentication probe',
      body: { token: 'not-a-real-token', token_type_hint: 'access_token' },
      credential: { clientId: env('SF_WEB_CLIENT_ID'), clientSecret, clientAuth },
    });
    expect((response.data as { active?: unknown }).active, 'a dummy token is never active').toBe(
      false
    );
    return { accepted: true };
  } catch (error) {
    const redacted = expectRedactedOAuthError(error);
    expectNoCredentialLeak(error);
    if (redacted.error === 'invalid_client') {
      return { accepted: false, error: redacted.error };
    }
    expect(CLIENT_ACCEPTED_ERRORS, `${clientAuth}: unexpected introspection answer`).toContain(
      redacted.error
    );
    return { accepted: true, error: redacted.error };
  }
}

/** BR6.4 — the manual round trip's mode, from SF_WEB_CLIENT_AUTH ('post' by default). */
function manualClientAuth(): 'post' | 'basic' {
  const value = optionalEnv('SF_WEB_CLIENT_AUTH') ?? 'post';
  if (value !== 'post' && value !== 'basic') {
    throw new Error('E2E: SF_WEB_CLIENT_AUTH must be "post" or "basic" when set.');
  }
  return value;
}

describe.skipIf(!run)(`Web Server flow [${run ? 'live' : skipReason('webapp')}]`, () => {
  function connect(overrides: Record<string, unknown> = {}) {
    return new SF_WebAppConnect({
      clientId: env('SF_WEB_CLIENT_ID'),
      // Unset means a public client (FR4.4); blank counts as unset.
      clientSecret: webSecret,
      host: env('SF_WEB_HOST'),
      redirectURI: env('SF_WEB_REDIRECT_URI'),
      ...overrides,
    } as never);
  }

  /**
   * Turn Salesforce's authorize-endpoint rejection into a diagnosis.
   *
   * The authorize endpoint answers with an HTML error page rather than JSON,
   * so the library's redacted error carries a bare `HTTP 400` and no
   * description. This probe replays the same shape of request the library
   * sends — including an `S256` PKCE challenge, which the library has sent on
   * every authorize request since 0.7.0 — and reads the page for a reason.
   */
  async function diagnoseAuthorizeFailure(): Promise<string> {
    const host = env('SF_WEB_HOST').replace(/\/$/, '');
    const pkce = createPkcePair();
    const url =
      `${host}/services/oauth2/authorize` +
      `?client_id=${encodeURIComponent(env('SF_WEB_CLIENT_ID'))}` +
      `&redirect_uri=${encodeURIComponent(env('SF_WEB_REDIRECT_URI'))}` +
      `&response_type=code` +
      `&code_challenge=${encodeURIComponent(pkce.codeChallenge)}` +
      `&code_challenge_method=${pkce.codeChallengeMethod}`;
    const probe = await axios.get(url, { maxRedirects: 0, validateStatus: () => true });
    const body = typeof probe.data === 'string' ? probe.data : '';

    if (/code[_%20]*challenge/i.test(body)) {
      return (
        'Salesforce rejected the PKCE challenge. This library sends an S256 code_challenge on ' +
        'every authorize request and the matching code_verifier on the token exchange, so a ' +
        'challenge complaint means the Connected App does not accept the S256 method or its ' +
        'OAuth settings have not finished propagating (allow a few minutes after saving).'
      );
    }
    if (/redirect_uri_mismatch/i.test(body)) {
      return 'the Connected App Callback URL does not match SF_WEB_REDIRECT_URI exactly.';
    }
    const hint = body.match(/error[^<]{0,160}/i);
    return hint ? hint[0].replace(/\s+/g, ' ') : `HTTP ${probe.status} with no error detail.`;
  }

  it('builds an authorize URL Salesforce accepts', async () => {
    const landed = await connect()
      .requestAuthCode()
      .catch(async (cause) => {
        throw new Error(`authorize request rejected — ${await diagnoseAuthorizeFailure()}`, { cause });
      });

    // Salesforce answers a valid authorize request by redirecting to its login
    // page. An invalid client id or redirect URI instead lands on an error
    // page carrying `error=` in the query string.
    expect(typeof landed, 'requestAuthCode must return the landing URL').toBe('string');
    expect(landed, 'a rejected authorize request lands on an OAuth error').not.toMatch(/[?&]error=/);
    expect(landed, 'a valid authorize request reaches a Salesforce page').toMatch(/salesforce\.com|force\.com/);
  });

  it('percent-encodes parameters it puts in the authorize URL', async () => {
    // `state` is forwarded verbatim into the query string. A value containing
    // form delimiters proves the encoding: unencoded, it would split into
    // extra query parameters and Salesforce would reject the request.
    const hostile = 'a&b=c d/e';
    const landed = await connect({ state: hostile })
      .requestAuthCode()
      .catch(async (cause) => {
        throw new Error(`authorize request rejected — ${await diagnoseAuthorizeFailure()}`, { cause });
      });

    expect(landed, 'the request must still be accepted').not.toMatch(/[?&]error=/);
    expect(landed, 'the raw unencoded value must never appear').not.toContain('a&b=c d/e');
  });

  it('sends the token exchange in a request body, never in the query string', async () => {
    // FR6.1, verified at the wire rather than through a mock. An axios
    // interceptor observes the request this library actually builds.
    let observedUrl = '';
    let observedBody: unknown;

    const interceptor = axios.interceptors.request.use((config) => {
      observedUrl = `${config.baseURL ?? ''}${config.url ?? ''}`;
      observedBody = config.data;
      return config;
    });

    try {
      // A verifier is passed so a public client (no SF_WEB_CLIENT_SECRET) reaches the wire too.
      await connect()
        .requestAccessTokenWithCode('deliberately-invalid-code', createPkcePair().codeVerifier)
        .catch(() => undefined);
    } finally {
      axios.interceptors.request.eject(interceptor);
    }

    if (webSecret !== undefined) {
      expect(observedUrl, 'the client secret must never be in a URL').not.toContain(webSecret);
    }
    expect(observedUrl, 'the authorization code must never be in a URL').not.toContain('deliberately-invalid-code');
    expect(observedUrl, 'no OAuth parameter belongs in the query string').not.toMatch(/[?&](client_secret|code|redirect_uri)=/);

    const body = String(observedBody ?? '');
    expect(body, 'the exchange parameters belong in the body').toContain('grant_type=authorization_code');
    expect(body).toContain('code=deliberately-invalid-code');
  });

  it('rejects an invalid authorization code with a redacted error', async () => {
    try {
      // A public client needs a PKCE verifier to exchange a code, so always pass one.
      await connect().requestAccessTokenWithCode('deliberately-invalid-code', createPkcePair().codeVerifier);
      expect.unreachable('an invalid code must not yield a token');
    } catch (error) {
      const redacted = expectRedactedOAuthError(error);
      expect(redacted.status).toBe(400);
      // Which rejection a given string produces is Salesforce's business, not
      // this library's. The assertion that matters is the redaction below.
      //
      // AC4.1.5 — run as a public client (no SF_WEB_CLIENT_SECRET) against an
      // External Client App that still requires a secret for the web-server
      // flow, the token endpoint answers `invalid_client`. That is an org
      // configuration outcome, not a library failure, so it is accepted only
      // in that configuration.
      const accepted: readonly string[] =
        webSecret === undefined ? [...INVALID_CODE_ERRORS, 'invalid_client'] : INVALID_CODE_ERRORS;
      expect(accepted, 'an invalid code must be rejected with a recognisable OAuth error').toContain(
        redacted.error,
      );
      expectNoCredentialLeak(error);
    }
  });

  // BR6.3, NFR1.2 — Salesforce accepts the secret in an Authorization: Basic header.
  // Special-character encoding is proven by the unit tests only (exact header bytes).
  it.skipIf(webSecret === undefined)(
    "authenticates the client with clientAuth 'basic' and 'post' (introspection probe) [needs SF_WEB_CLIENT_SECRET]",
    async () => {
      for (const clientAuth of ['basic', 'post'] as const) {
        const outcome = await probeClientAuth(clientAuth, webSecret as string);
        if (!outcome.accepted) {
          throw new Error(
            `E2E: Salesforce rejected the client in clientAuth '${clientAuth}' mode (invalid_client). ` +
              'Check that SF_WEB_CLIENT_SECRET is the consumer secret of the External Client App ' +
              '(or Connected App) named by SF_WEB_CLIENT_ID.'
          );
        }
      }

      // Control: without it a probe that accepts everything would prove nothing.
      const control = await probeClientAuth('basic', 'definitely-not-the-secret');
      expect(control, 'a wrong secret must be refused as invalid_client').toEqual({
        accepted: false,
        error: 'invalid_client',
      });
    }
  );

  it('refuses a non-https host before any network call is made', () => {
    const insecure = env('SF_WEB_HOST').replace(/^https:/, 'http:');
    expect(() => connect({ host: insecure })).toThrow(/host/);
  });

  // ---------------------------------------------------------------------
  // Opt-in: the full round trip, with a code obtained by hand.
  // ---------------------------------------------------------------------

  const manualCode = optionalEnv('SF_WEB_AUTH_CODE');
  // The code was minted against a PKCE challenge, so it can only be redeemed
  // with the verifier that produced that challenge. See e2e/README.md for how
  // to obtain the pair.
  const manualVerifier = optionalEnv('SF_WEB_CODE_VERIFIER');

  it.skipIf(!manualCode)(
    'exchanges a real authorization code for a working token [manual: SF_WEB_AUTH_CODE, optional SF_WEB_CLIENT_AUTH]',
    async () => {
      // BR6.4 — SF_WEB_CLIENT_AUTH=basic runs the round trip with the secret in
      // the Authorization header; unset or 'post' keeps it in the body.
      const response = await connect({ clientAuth: manualClientAuth() }).requestAccessTokenWithCode(
        manualCode as string,
        manualVerifier,
      );

      expect(response.status).toBe(200);
      const { access_token, instance_url } = expectTokenResponse(response.data);

      try {
        const userInfo = await fetchUserInfo(instance_url, access_token);
        expect(userInfo.user_id).toBeTruthy();
      } finally {
        await revokeToken(instance_url, access_token);
      }
    },
  );
});
