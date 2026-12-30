# AGENTS.md — using `client-sf-oauth` from generated code

This file is for a coding agent that is **consuming** this package on a
developer's behalf. It tells you which flow to pick, exactly how to wire it,
and what never to do with the credentials involved. Contributor instructions
are in `CONTRIBUTING.md`; the full API reference is in `README.md`; a compact
machine summary is in `llms.txt`.

Package facts you can rely on: CommonJS, Node `>=20`, bundled `.d.ts`. These
names, and nothing else, are importable from the entry point:

- Flows: `SF_JWTConnect`, `SF_WebAppConnect`, `SF_ClientCredentialsConnect`,
  `SF_RefreshTokenConnect`, `SF_PassConnect`.
- Their parameters: `JWTParameters`, `WebAuthCodeParameters`,
  `ClientCredentialsParameters`, `RefreshTokenParameters`, `PassParameters`,
  `WebAppParameters`.
- Token response: `parseTokenResponse`, `TokenResponse`.
- Errors: `OAuthError` (also exported as `OAuthRequestError`),
  `InvalidParameterError`, `TokenResponseError`, and the type `OAuthErrorCode`.

## 1. Choose the flow

| Situation | Use | Do not use |
|---|---|---|
| No human present: backend service, job, CLI, integration | `SF_JWTConnect` | `SF_PassConnect` |
| The same, and the developer has a client secret rather than a certificate | `SF_ClientCredentialsConnect` | `SF_PassConnect` |
| A human logs in through a browser | `SF_WebAppConnect` | `SF_PassConnect` |
| An access token expired and you hold the user's refresh token | `SF_RefreshTokenConnect`, or `refresh()` on an existing `SF_WebAppConnect` | A new browser login |
| The developer explicitly asks for username/password and their org still permits it | `SF_PassConnect`, and say it is deprecated | — |

`SF_PassConnect` is `@deprecated`: Salesforce is retiring the grant, it is
disabled by default on new orgs, and it cannot support MFA. Do not choose it
by default. It is not scheduled for removal from the library, so existing code
that uses it keeps working.

## 2. Wire the JWT bearer flow

```ts
import { SF_JWTConnect, JWTParameters, parseTokenResponse } from 'client-sf-oauth';

const parameters: JWTParameters = {
  clientId: process.env.SF_CLIENT_ID!,        // Connected App consumer key
  username: process.env.SF_USERNAME!,         // user the token is issued for; must be pre-authorized on the app
  secret: process.env.SF_PRIVATE_KEY_PATH!,   // path to the PEM private key
  // secretText: true,                        // set this if `secret` holds the key text, not a path
  // environment: 'dev',                      // sandbox orgs: test.salesforce.com
  // loginUrl: 'https://acme.my.salesforce.com', // My Domain / Experience Cloud login URL; overrides environment
};

export async function getSalesforceToken(): Promise<{ accessToken: string; instanceUrl: string }> {
  const client = new SF_JWTConnect(parameters);
  const response = await client.createJWTAndGetAccessToken(process.env.SF_PRIVATE_KEY_PASSPHRASE);
  const token = parseTokenResponse({ input: response });
  return { accessToken: token.access_token, instanceUrl: token.instance_url };
}
```

- `createJWTAndGetAccessToken(passphrase?)` signs the RS256 assertion and
  exchanges it in one call. Pass a passphrase only for an encrypted key.
- The audience (and token endpoint base) is `loginUrl` when set: the org's My
  Domain login URL or an Experience Cloud site URL with its path, trailing
  slashes removed, taking precedence over `environment`. Without it, the
  audience is `https://login.salesforce.com`, or `https://test.salesforce.com`
  when `environment` is `'dev'`. `loginUrl` must be a lowercase `https://` URL
  with a lower-case DNS host (no IP address, no `localhost`) and no port, user
  info, query, fragment, percent-encoding or `.`/`..` path segment; read it from
  trusted configuration, never from end-user input.
- The token is short-lived and this flow gives no refresh token. Call again when
  Salesforce answers 401.

## 3. Wire the web server flow with PKCE

Two HTTP requests hit the application. Persist two values **per user session**
between them: `state` and `codeVerifier`.

```ts
import { randomBytes } from 'node:crypto';
import { SF_WebAppConnect, WebAuthCodeParameters, parseTokenResponse } from 'client-sf-oauth';

const parameters: WebAuthCodeParameters = {
  host: process.env.SF_HOST ?? 'https://login.salesforce.com',
  clientId: process.env.SF_CLIENT_ID!,
  clientSecret: process.env.SF_CLIENT_SECRET!,
  redirectURI: process.env.SF_REDIRECT_URI!,   // must equal the Connected App callback URL exactly
};

export interface PendingAuthorization {
  state: string;
  codeVerifier: string;
}

/** Request 1: store `pending` in the user's session, redirect the browser to `redirectTo`. */
export async function beginLogin(): Promise<{ redirectTo: string; pending: PendingAuthorization }> {
  const state = randomBytes(16).toString('base64url');
  const client = new SF_WebAppConnect({ ...parameters, state });   // one client per authorization
  const redirectTo = await client.requestAuthCode();
  return { redirectTo, pending: { state, codeVerifier: client.codeVerifier! } };
}

/** Request 2: the callback. Remove `pending` from the session before calling this. */
export async function finishLogin(
  query: { code?: string; state?: string },
  pending: PendingAuthorization | undefined,
): Promise<{ accessToken: string; instanceUrl: string }> {
  if (pending === undefined || query.code === undefined || query.state !== pending.state) {
    throw new Error('Callback does not match an authorization this server started.');
  }
  const client = new SF_WebAppConnect(parameters);
  const response = await client.requestAccessTokenWithCode(query.code, pending.codeVerifier);
  const token = parseTokenResponse({ input: response });
  return { accessToken: token.access_token, instanceUrl: token.instance_url };
}
```

Rules that are not optional:

- **`state` is single-use.** Generate it with `crypto.randomBytes`, pass it to
  the constructor, store it with the session, compare it on the callback, and
  delete it before redeeming the code. A missing, unknown, or reused `state`
  means the callback is not yours: reject it.
- **Persist `codeVerifier` server-side** (session store, database), never in a
  cookie the browser can read, never in a log. Read it from
  `client.codeVerifier` after `requestAuthCode()` resolves.
- **Never put the verifier in the authorize URL.** The library excludes it; do
  not add it as a query parameter yourself.
- **Pass the verifier to `requestAccessTokenWithCode(code, codeVerifier)`** in
  the callback. The callback is a different request, so the client instance
  that generated the pair is gone; a fresh instance with the verifier argument
  is the correct pattern.
- `requestAuthCode()` performs the authorize request server-side and resolves
  to the URL Salesforce landed on. Redirect the user's browser to that URL; do
  not fetch it again.
- If the developer supplies their own PKCE pair, pass `code_verifier` (the
  challenge is derived) or `code_challenge` + `code_challenge_method`, and pass
  that verifier to the exchange yourself.
- **`clientAuth` chooses where the client secret travels** on the token
  exchange: `'post'` (default) = the `client_secret` body field; `'basic'` = an
  `Authorization: Basic` header that carries the client id and secret, with
  neither in the body. Any other value throws at construction, and `'basic'`
  without `clientSecret` throws.
  Both work with the same consumer key and secret of the External Client App
  (or Connected App). Never put `clientAuth` in the authorize URL yourself; the
  library keeps it out.
- **A public client omits `clientSecret`** (External Client App or Connected
  App with "Require secret for Web Server Flow" off). PKCE then protects the
  exchange, and `requestAccessTokenWithCode` throws (`field: 'codeVerifier'`)
  before any network call when no verifier is known: always pass the persisted
  verifier. Do not pass an empty string to mean "no secret"; it throws. If the
  app is confidential, read the secret from the environment and fail fast when
  it is missing, because a missing secret now selects the public-client mode.

```ts
import { SF_WebAppConnect, WebAuthCodeParameters, parseTokenResponse } from 'client-sf-oauth';

// Confidential client, secret in the Authorization header.
export const basicParameters: WebAuthCodeParameters = {
  host: process.env.SF_HOST ?? 'https://login.salesforce.com',
  clientId: process.env.SF_CLIENT_ID!,
  clientSecret: process.env.SF_CLIENT_SECRET!,
  redirectURI: process.env.SF_REDIRECT_URI!,
  clientAuth: 'basic',
};

// Public client: no clientSecret; the verifier is mandatory on the exchange.
export async function finishPublicLogin(code: string, codeVerifier: string): Promise<string> {
  const client = new SF_WebAppConnect({
    host: process.env.SF_HOST ?? 'https://login.salesforce.com',
    clientId: process.env.SF_CLIENT_ID!,
    redirectURI: process.env.SF_REDIRECT_URI!,
  });
  const response = await client.requestAccessTokenWithCode(code, codeVerifier);
  return parseTokenResponse({ input: response }).access_token;
}
```

## 4. Credential rules

- **Never log the caught error object.** Log `error.message` only. The library
  redacts what it throws, but a logger that serializes the whole object is the
  habit to avoid.
- **Never log a `TokenResponse`, `response` or `response.data`.** They carry
  `access_token`, and may carry a refresh token and an ID token. Print
  `instance_url` and a fixed text such as "token received" instead.
- **Never commit a key, secret, or `.env` file.** Read every credential from
  the environment or a secret manager; keep the PEM private key outside the
  repository.
- **A client secret travels in exactly one place per request**, the body or
  the `Authorization` header (`clientAuth`), never a URL. Token requests do not
  follow redirects; a `3xx` answer is a redacted error, not something to retry
  against the `Location`.
- **`host` must be an absolute `https:` URL.** `http:` is rejected before any
  network call. Use `https://login.salesforce.com`,
  `https://test.salesforce.com`, or the org's My Domain.
- **Every constructor validates before I/O.** A missing, empty, non-string, or
  non-`https:` value throws an error naming the parameter and never echoing
  the value. Do not wrap constructors in code that swallows the error.

## 5. Read the token

Every token method resolves to the `AxiosResponse` of the token endpoint. Pass
it to `parseTokenResponse({ input: response })`. Pass an object with an `input`
key: the bare response is refused.

| Field of `TokenResponse` | Meaning |
|---|---|
| `access_token` | Bearer token: `Authorization: Bearer <access_token>` |
| `instance_url` | Base URL for API calls, always an absolute `https:` URL |
| `token_type` | `Bearer` |
| `id?` | Identity URL of the user |
| `issued_at?` | Epoch milliseconds, as a string. Absent on the JWT bearer flow |
| `signature?` | HMAC of `id` + `issued_at`, keyed with the consumer secret. Absent on the JWT bearer flow, and not verified by the parser |
| `scope?` | Granted scopes |
| `refresh_token?`, `id_token?` | Present when the app was granted them. Credentials |
| `sfdc_community_url?`, `sfdc_community_id?` | Experience Cloud site |

Any other field Salesforce sends is kept and typed `unknown`. Do not write a
cast or your own shape check around the response: the parser replaces both.

## 6. Handle errors

Check the class with `instanceof`. The three classes are independent, so the
order does not matter.

```ts
import {
  InvalidParameterError,
  OAuthError,
  TokenResponseError,
} from 'client-sf-oauth';

/** One log line for a failed login. It never contains a credential. */
export function describeLoginFailure(error: unknown): string {
  if (error instanceof OAuthError) {
    // Salesforce refused, or the request did not complete.
    return `Login refused: ${error.error ?? error.code ?? 'unknown'} (HTTP ${error.status ?? 'none'})`;
  }
  if (error instanceof InvalidParameterError) {
    return `Wrong configuration: ${error.field}`;
  }
  if (error instanceof TokenResponseError) {
    // Salesforce answered, but not with a usable token.
    return `Unusable token response: ${error.field}`;
  }
  // Anything else, such as a wrong key passphrase (a plain Error).
  return 'Login failed: unexpected error';
}
```

- `OAuthError`: `status?`, `error?` (Salesforce `error`, e.g. `invalid_grant`),
  `error_description?` (also as `errorDescription?`), `code?` (e.g.
  `ECONNREFUSED`). `error` accepts codes outside `OAuthErrorCode`: always keep
  a default branch.
- `InvalidParameterError` and `TokenResponseError`: `field` names the parameter
  or the response field, never its value.
- A non-object `parameters` argument or a malformed PKCE verifier throws a
  `TypeError`.
- Every message starts with `client-sf-oauth:`, except a JWT signing failure
  (wrong passphrase, unusable key), which is a plain `Error` from
  `jsonwebtoken`. Existing code that checks
  `error instanceof Error && error.message.startsWith('client-sf-oauth:')` keeps
  working. Use it only as the fallback, for example when two copies of the
  package are installed.

## 7. Wire client credentials and refresh tokens

```ts
import {
  SF_ClientCredentialsConnect,
  SF_RefreshTokenConnect,
  TokenResponse,
  parseTokenResponse,
} from 'client-sf-oauth';

/** Server-to-server: the token belongs to the app's "run as" user. */
export async function getServiceToken(): Promise<TokenResponse> {
  const client = new SF_ClientCredentialsConnect({
    host: process.env.SF_HOST!,                  // My Domain URL, not login.salesforce.com
    clientId: process.env.SF_CLIENT_ID!,
    clientSecret: process.env.SF_CLIENT_SECRET!, // required for this flow
  });
  return parseTokenResponse({ input: await client.requestAccessToken() });
}

/** Renew a user's access token. `save` replaces the stored refresh token. */
export async function renewUserToken(
  storedRefreshToken: string,
  save: (refreshToken: string) => Promise<void>,
): Promise<TokenResponse> {
  const client = new SF_RefreshTokenConnect({
    host: process.env.SF_HOST ?? 'https://login.salesforce.com',
    clientId: process.env.SF_CLIENT_ID!,
    clientSecret: process.env.SF_CLIENT_SECRET!,
  });
  const token = parseTokenResponse({ input: await client.requestAccessToken(storedRefreshToken) });
  if (token.refresh_token !== undefined) {
    await save(token.refresh_token);             // rotation: the old one no longer works
  }
  return token;
}
```

- **Client credentials needs a "run as" user** on the External Client App (or
  Connected App), and `host` must be the org's My Domain URL. Without either,
  Salesforce refuses the login. Tell the developer to check both; do not retry.
- **A refresh response has no `expires_in`.** Do not compute an expiry from it.
  Refresh when Salesforce answers 401, or read the lifetime from
  `<host>/services/oauth2/introspect`.
- **Always save a returned `refresh_token`**, and never refresh the same token
  twice in parallel. With rotation on, a refresh token works once.
- **`invalid_grant` on a refresh is final**: send the user through a browser
  login again.
- **A refresh token is a long-lived credential.** Store it server-side and
  encrypted, never in a browser or a log.
- Both classes take `clientAuth` as in section 3. Omit `clientSecret` on
  `SF_RefreshTokenConnect` only when the app does not require one for the
  refresh token flow.

## 8. Deprecated password flow, if you must

```ts
import { SF_PassConnect, PassParameters, parseTokenResponse } from 'client-sf-oauth';

const parameters: PassParameters = {
  host: process.env.SF_HOST ?? 'https://login.salesforce.com',
  clientId: process.env.SF_CLIENT_ID!,
  clientSecret: process.env.SF_CLIENT_SECRET!,
  username: process.env.SF_USERNAME!,
  password: process.env.SF_PASSWORD!,          // password only
  usertoken: process.env.SF_SECURITY_TOKEN ?? '', // security token; '' when the IP range is allowlisted
};

export async function getSalesforceTokenWithPassword(): Promise<string> {
  const client = new SF_PassConnect(parameters);   // editors flag this as deprecated; that is expected
  const response = await client.requestAccessToken();
  return parseTokenResponse({ input: response }).access_token;
}
```

Tell the developer it is deprecated and point them to the JWT bearer or web
server flow.
