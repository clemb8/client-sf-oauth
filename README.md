# client-sf-oauth

Get a Salesforce access token from Node.js with OAuth 2.0 — JWT bearer, client credentials, web-server (authorization code) with PKCE, refresh token, or username-password — in TypeScript with typed parameters.

[![npm version](https://img.shields.io/npm/v/client-sf-oauth)](https://www.npmjs.com/package/client-sf-oauth)
[![npm downloads](https://img.shields.io/npm/dm/client-sf-oauth)](https://www.npmjs.com/package/client-sf-oauth)
[![license](https://img.shields.io/npm/l/client-sf-oauth)](https://github.com/clemb8/client-sf-oauth/blob/main/License.txt)
[![node](https://img.shields.io/node/v/client-sf-oauth)](https://github.com/clemb8/client-sf-oauth#install)

The library does one thing: it turns a Connected App configuration plus a
credential (a certificate, a client secret, a browser login, a refresh token,
or a password) into a Salesforce token response. It does not call the
Salesforce data APIs, store tokens, or manage sessions — use the token it
returns with any Salesforce REST, Bulk, or Tooling client.

## Table of contents

- [Install](#install)
- [Which flow?](#which-flow)
- [Quick start: JWT bearer](#quick-start-jwt-bearer)
- [Quick start: Web server flow with PKCE](#quick-start-web-server-flow-with-pkce)
- [Quick start: Client credentials](#quick-start-client-credentials)
- [Quick start: Refresh token](#quick-start-refresh-token)
- [Quick start: Username/password (deprecated)](#quick-start-usernamepassword-deprecated)
- [API reference](#api-reference)
- [Errors](#errors)
- [Examples](#examples)
- [Security](#security)
- [Contributing](#contributing)
- [Changelog](#changelog)
- [License](#license)

## Install

```bash
npm install client-sf-oauth
```

- **Node.js 20 or newer** (`engines.node >=20`). npm prints a warning on older
  versions; the install still proceeds unless `engine-strict` is set.
- **Module format: CommonJS** (`main: dist/index.js`) with bundled TypeScript
  declarations (`types: dist/index.d.ts`). No build step is needed on your side.
- **Importing** — three shapes, depending on how your project is built:

  ```ts
  // TypeScript compiled to CommonJS (`module: commonjs`, or `node16`/`nodenext`
  // with CommonJS output) — the shape every sample in this README uses.
  import { SF_JWTConnect, parseTokenResponse, OAuthError } from 'client-sf-oauth';
  ```

  ```javascript
  // Plain CommonJS JavaScript
  const { SF_JWTConnect, parseTokenResponse, OAuthError } = require('client-sf-oauth');
  ```

  ```javascript
  // Native ESM (a `.mjs` file, or `"type": "module"` in package.json):
  // import the default export and destructure it.
  import pkg from 'client-sf-oauth';
  const { SF_JWTConnect, parseTokenResponse, OAuthError } = pkg;
  ```

  Every class and function in the [API reference](#api-reference) is available
  in all three shapes, and `instanceof` works on the error classes in each.

  **Named ESM imports are not available in 0.8.x.** In native ESM,
  `import { SF_JWTConnect } from 'client-sf-oauth'` fails with
  `SyntaxError: Named export 'SF_JWTConnect' not found`.
  The package ships CommonJS only, with no `exports` map or ESM build, and the
  getter-style re-exports `tsc` emits are not detected by Node's CommonJS
  export lexer. Use the default import above from native ESM.

The package ships `dist/` (JavaScript plus `.d.ts`), this README, `CHANGELOG.md`,
`License.txt`, and two machine-readable guides for AI coding assistants,
`llms.txt` and `AGENTS.md`. Runtime dependencies: `axios` and `jsonwebtoken`.

## Which flow?

| If you are | Use | Grant |
|---|---|---|
| A backend service, scheduled job, CLI, or integration with no user present | **`SF_JWTConnect`** — a certificate registered on the Connected App replaces any password | `urn:ietf:params:oauth:grant-type:jwt-bearer` |
| A web application where a user logs in through the browser | **`SF_WebAppConnect`** — the user authenticates with Salesforce directly; your app never sees their password. PKCE (`S256`) is on by default | `authorization_code` |
| The same kind of backend, with a client secret instead of a certificate | **`SF_ClientCredentialsConnect`** — the token is issued for one "run as" integration user set on the app | `client_credentials` |
| Holding a refresh token from an earlier browser login | **`SF_RefreshTokenConnect`**, or `refresh()` on your `SF_WebAppConnect` | `refresh_token` |
| Stuck with a legacy org that still permits it | `SF_PassConnect` — **deprecated**, see [below](#quick-start-usernamepassword-deprecated) | `password` |

Two rules apply to every flow:

> **Never log a caught error object wholesale.** The library redacts what it
> throws — an error carries the HTTP status plus Salesforce's `error` and
> `error_description`, and never the request body, URL, or headers — so log
> `error.message`, not the object you happened to catch.

> **`host` must be an absolute `https:` URL** (`https://login.salesforce.com`,
> `https://test.salesforce.com`, or your My Domain). A trailing slash is
> optional. `http:` is rejected before any network call.

Salesforce's own guide to these flows:
[Authorize Apps with OAuth](https://help.salesforce.com/s/articleView?id=sf.remoteaccess_authenticate.htm&type=5).

## Quick start: JWT bearer

Prerequisites on the Salesforce side: a Connected App with *Use digital
signatures* enabled and your certificate uploaded, and the user
pre-authorized on the app (Manage → Edit Policies → *Admin approved users are
pre-authorized*). The private key stays on your server.

```ts
import { SF_JWTConnect, JWTParameters, parseTokenResponse } from 'client-sf-oauth';

const parameters: JWTParameters = {
  clientId: process.env.SF_CLIENT_ID!,          // Connected App consumer key
  username: process.env.SF_USERNAME!,           // the user the token is issued for
  secret: process.env.SF_PRIVATE_KEY_PATH!,     // path to the PEM private key
  // secretText: true,                          // ...or pass the key text itself in `secret`
  // environment: 'dev',                        // sandbox: token endpoint becomes test.salesforce.com
  // loginUrl: 'https://acme.my.salesforce.com', // My Domain or Experience Cloud site URL; overrides `environment`
};

async function main(): Promise<void> {
  try {
    const client = new SF_JWTConnect(parameters);
    // Signs an RS256 assertion and exchanges it in one call. The passphrase is
    // only needed when the private key is encrypted.
    const response = await client.createJWTAndGetAccessToken(process.env.SF_PRIVATE_KEY_PASSPHRASE);

    const token = parseTokenResponse({ input: response });
    console.log('Token issued for', token.instance_url);   // never log `token` itself
    // Use `Authorization: Bearer ${token.access_token}` against `${token.instance_url}/services/data/...`
  } catch (error) {
    // The error is redacted; its message is safe to log. The object is not.
    console.error('JWT bearer login failed:', error instanceof Error ? error.message : String(error));
  }
}

main();
```

Sandbox orgs: set `environment: 'dev'` and the audience and token endpoint
switch to `https://test.salesforce.com`. Any other value (or none) targets
`https://login.salesforce.com`.

My Domain or Experience Cloud: set `loginUrl` to your org's login URL
(`https://acme.my.salesforce.com`, or a site URL with its path such as
`https://acme.my.site.com/portal`). It becomes the assertion's audience
(trailing slashes removed) and the base of the token endpoint, and it takes
precedence over `environment`. It must be a lowercase `https://` URL whose
host is a lower-case DNS name (no IP address, no `localhost`), with no port,
user information, query, fragment, percent-encoding, `.`/`..` path segment,
whitespace or backslash. The signed assertion is sent to this URL, so take it from trusted
configuration, never from end-user input.

## Quick start: Web server flow with PKCE

The web server flow is **two HTTP requests to your application**, and the two
values that bind them — the PKCE `codeVerifier` and the CSRF `state` — must be
stored **per user session** in between. Salesforce requires PKCE by default on
Connected Apps created since Winter '23; the library generates the pair for
you and never puts the verifier in a URL.

Prerequisites: a Connected App whose *Callback URL* is exactly your
`redirectURI` (scheme, host, port, and path).

```ts
import { randomBytes } from 'node:crypto';
import { SF_WebAppConnect, WebAuthCodeParameters, parseTokenResponse } from 'client-sf-oauth';

const parameters: WebAuthCodeParameters = {
  host: process.env.SF_HOST ?? 'https://login.salesforce.com',
  clientId: process.env.SF_CLIENT_ID!,
  clientSecret: process.env.SF_CLIENT_SECRET!,
  redirectURI: process.env.SF_REDIRECT_URI!,    // must match the Connected App callback URL exactly
};

/** What your session store keeps for one user between the two requests. */
interface PendingAuthorization {
  state: string;         // single-use CSRF token
  codeVerifier: string;  // PKCE secret — server-side only, never in a browser-readable cookie
}

/**
 * Request 1 — the user clicks "Log in with Salesforce".
 * Save `pending` in the user's session, then redirect the browser to `redirectTo`.
 */
async function beginLogin(): Promise<{ redirectTo: string; pending: PendingAuthorization }> {
  // `state` is a constructor parameter, so build one client per authorization.
  const state = randomBytes(16).toString('base64url');
  const client = new SF_WebAppConnect({ ...parameters, state });

  // Builds the authorize URL (with an S256 code challenge), follows Salesforce's
  // redirects, and resolves to the URL to send the user's browser to.
  const redirectTo = await client.requestAuthCode();

  return { redirectTo, pending: { state, codeVerifier: client.codeVerifier! } };
}

/**
 * Request 2 — Salesforce redirects the browser to `redirectURI?code=...&state=...`.
 * Load `pending` from the session and delete it BEFORE redeeming the code, so a
 * replayed callback finds nothing.
 */
async function finishLogin(
  query: { code?: string; state?: string },
  pending: PendingAuthorization | undefined,
): Promise<{ accessToken: string; instanceUrl: string }> {
  // CSRF check: the callback must carry the state this server issued.
  if (pending === undefined || query.code === undefined || query.state !== pending.state) {
    throw new Error('Callback does not match an authorization this server started.');
  }

  const client = new SF_WebAppConnect(parameters);
  // The verifier travels in the request body, never in a URL.
  const response = await client.requestAccessTokenWithCode(query.code, pending.codeVerifier);

  const token = parseTokenResponse({ input: response });
  return { accessToken: token.access_token, instanceUrl: token.instance_url };
}

export { beginLogin, finishLogin };
```

Wire `beginLogin` to your login route and `finishLogin` to the callback route
with whatever session middleware you use. A complete Express 5 application
with an in-memory pending-authorization store is in
[`examples/WebApp`](https://github.com/clemb8/client-sf-oauth/tree/main/examples/WebApp).

If you manage your own PKCE pair, pass `code_verifier` (the challenge is
derived from it) or `code_challenge` + `code_challenge_method` to the
constructor, and pass the verifier to `requestAccessTokenWithCode` yourself.
A single long-lived instance in a script needs neither: it reuses its own
verifier automatically.

### Where the client secret travels: `clientAuth`

By default (`clientAuth: 'post'`) the token exchange sends the client secret as
the `client_secret` field of the form-encoded request body, as every earlier
release did. With `clientAuth: 'basic'` the client id and secret travel only in
an `Authorization: Basic` header (RFC 6749 §2.3.1) and neither is in the body,
which keeps the secret out of anything on the path that records request bodies. Both use the same consumer key and consumer secret of
your External Client App (or Connected App); the Salesforce token endpoint
accepts either form. Either way the secret is sent in **exactly one place per
request** and never in a URL, and the token request never follows a redirect.

```ts
import { SF_WebAppConnect } from 'client-sf-oauth';

const basicClient = new SF_WebAppConnect({
  host: 'https://login.salesforce.com',
  clientId: process.env.SF_CLIENT_ID!,
  clientSecret: process.env.SF_CLIENT_SECRET!,
  redirectURI: process.env.SF_REDIRECT_URI!,
  clientAuth: 'basic', // 'post' (default) or 'basic'; anything else throws
});

export { basicClient };
```

### Public client (no secret)

When the External Client App (or Connected App) has **"Require secret for Web
Server Flow"** turned off, omit `clientSecret`. The token exchange then sends
`client_id` and no secret at all, and **PKCE is what protects the exchange**:
`requestAccessTokenWithCode` refuses to send a code without a verifier (it
throws an error whose `field` is `codeVerifier`, before any network call).

```ts
import { SF_WebAppConnect } from 'client-sf-oauth';

const publicClient = new SF_WebAppConnect({
  host: 'https://login.salesforce.com',
  clientId: process.env.SF_CLIENT_ID!,
  redirectURI: process.env.SF_REDIRECT_URI!,
});

async function redeem(code: string, codeVerifier: string) {
  // Same callback handling as above: verify `state`, then pass the saved verifier.
  return publicClient.requestAccessTokenWithCode(code, codeVerifier);
}

export { redeem };
```

> **A missing secret now selects the public-client mode.** Before this
> release, constructing `SF_WebAppConnect` without `clientSecret` threw. It now
> succeeds, and a confidential app that forgot its secret fails at the first
> token request (`invalid_client`) instead of at startup. If your app is
> confidential, check that the secret is actually configured, or set
> `clientAuth: 'basic'`, which still throws at construction without one. An
> empty or blank `clientSecret` is still rejected.

## Quick start: Client credentials

Your service gets a token with its client id and secret alone. Two
prerequisites on the Salesforce side:

- The External Client App (or Connected App) has **Enable Client Credentials
  Flow** on, and its policies name a **"run as" user**. Every token is issued
  for that integration user, so give it only the permissions your service needs.
- `host` is your org's **My Domain URL**. Salesforce refuses this grant on
  `login.salesforce.com` and `test.salesforce.com`.

```ts
import { ClientCredentialsParameters, SF_ClientCredentialsConnect, parseTokenResponse } from 'client-sf-oauth';

const parameters: ClientCredentialsParameters = {
  host: process.env.SF_HOST!,                   // e.g. https://acme.my.salesforce.com
  clientId: process.env.SF_CLIENT_ID!,
  clientSecret: process.env.SF_CLIENT_SECRET!,  // required for this flow
  // clientAuth: 'basic',                       // secret in the Authorization header instead of the body
};

async function main(): Promise<void> {
  try {
    const response = await new SF_ClientCredentialsConnect(parameters).requestAccessToken();
    console.log('Token issued for', parseTokenResponse({ input: response }).instance_url);
  } catch (error) {
    console.error('Client credentials login failed:', error instanceof Error ? error.message : String(error));
  }
}

main();
```

This flow gives no refresh token. Call `requestAccessToken()` again when
Salesforce answers 401.

## Quick start: Refresh token

After a browser login, an app with the `refresh_token` scope also returns a
refresh token. Exchange it for a new access token without the user. If you
already have an `SF_WebAppConnect`, call `client.refresh(refreshToken)`: it
sends the same request with the settings that client holds.

```ts
import { SF_RefreshTokenConnect, TokenResponse, parseTokenResponse } from 'client-sf-oauth';

const client = new SF_RefreshTokenConnect({
  host: process.env.SF_HOST ?? 'https://login.salesforce.com',
  clientId: process.env.SF_CLIENT_ID!,
  clientSecret: process.env.SF_CLIENT_SECRET!,
});

/** `save` replaces the refresh token you stored for this user. */
async function refresh(stored: string, save: (refreshToken: string) => Promise<void>): Promise<TokenResponse> {
  const token = parseTokenResponse({ input: await client.requestAccessToken(stored) });
  if (token.refresh_token !== undefined) {
    await save(token.refresh_token);   // the app rotates refresh tokens: the old one no longer works
  }
  return token;
}

export { refresh };
```

- **The response has no `expires_in`.** Refresh when Salesforce answers 401. To
  read a token's lifetime, call Salesforce's introspection endpoint,
  `<host>/services/oauth2/introspect`.
- **With refresh token rotation on, a refresh token works once.** Save the new
  one, and do not refresh the same token twice in parallel: the second request
  fails with `invalid_grant`.
- **`invalid_grant` means the user must log in again**: the refresh token was
  revoked, has expired, or was already used.
- A refresh token is a long-lived credential. Store it server-side, encrypted,
  and never log it.
- Omit `clientSecret` only when the app has "Require secret for Refresh Token
  Flow" turned off.

## Quick start: Username/password (deprecated)

**Salesforce is retiring this grant.** It is disabled by default on new orgs,
and on many orgs the *Allow OAuth Username-Password Flows* setting no longer
exists at all — so it cannot be enabled there by any configuration.

It is also the weakest flow here: it sends a user's password and security
token on every call, it cannot support multi-factor authentication, and it
leaves your application holding a human credential rather than a scoped token.
Prefer `SF_JWTConnect` or `SF_ClientCredentialsConnect` for server-to-server work, or `SF_WebAppConnect` when a
user is present.

`SF_PassConnect` still works where an org permits the grant, carries the same
security fixes as the other flows, and is **not scheduled for removal from
this library**. The class is marked `@deprecated`, so editors flag it; the
deprecation reflects Salesforce's direction, not ours.

```ts
import { SF_PassConnect, PassParameters, parseTokenResponse } from 'client-sf-oauth';

const parameters: PassParameters = {
  host: process.env.SF_HOST ?? 'https://login.salesforce.com',
  clientId: process.env.SF_CLIENT_ID!,
  clientSecret: process.env.SF_CLIENT_SECRET!,
  username: process.env.SF_USERNAME!,
  password: process.env.SF_PASSWORD!,
  usertoken: process.env.SF_SECURITY_TOKEN ?? '',   // empty when your IP range is allowlisted
};

async function main(): Promise<void> {
  try {
    const client = new SF_PassConnect(parameters);
    const response = await client.requestAccessToken();
    console.log('Token issued for', parseTokenResponse({ input: response }).instance_url);
  } catch (error) {
    console.error('Password login failed:', error instanceof Error ? error.message : String(error));
  }
}

main();
```

In plain JavaScript:

```javascript
const { SF_PassConnect, parseTokenResponse } = require('client-sf-oauth');

async function main() {
  const client = new SF_PassConnect({
    host: process.env.SF_HOST || 'https://login.salesforce.com',
    clientId: process.env.SF_CLIENT_ID,
    clientSecret: process.env.SF_CLIENT_SECRET,
    username: process.env.SF_USERNAME,
    password: process.env.SF_PASSWORD,
    usertoken: process.env.SF_SECURITY_TOKEN || '',
  });
  try {
    const response = await client.requestAccessToken();
    console.log('Token issued for', parseTokenResponse({ input: response }).instance_url);
  } catch (error) {
    console.error('Password login failed:', error && error.message ? error.message : error);
  }
}

main();
```

## API reference

The entry point exports the names below.

| Export | Kind | Used by |
|---|---|---|
| `SF_JWTConnect` | class | JWT bearer flow |
| `SF_WebAppConnect` | class | Web server (authorization code) flow with PKCE |
| `SF_ClientCredentialsConnect` | class | Client credentials flow |
| `SF_RefreshTokenConnect` | class | Refresh token flow |
| `SF_PassConnect` | class (`@deprecated`) | Username-password flow |
| `JWTParameters` | interface | `new SF_JWTConnect(parameters)` |
| `WebAuthCodeParameters` | interface | `new SF_WebAppConnect(parameters)` |
| `ClientCredentialsParameters` | interface | `new SF_ClientCredentialsConnect(parameters)` |
| `RefreshTokenParameters` | interface | `new SF_RefreshTokenConnect(parameters)` |
| `PassParameters` | interface | `new SF_PassConnect(parameters)` |
| `WebAppParameters` | interface | Base of `WebAuthCodeParameters` (`clientId`, `clientSecret?`, `host`, `redirectURI`, `clientAuth?`) |
| `parseTokenResponse` | function | Checks a token response and returns it with types (see [Token response](#token-response)) |
| `TokenResponse` | interface | What `parseTokenResponse` returns |
| `OAuthError` | class | Thrown when Salesforce refuses or the request does not complete (see [Errors](#errors)) |
| `OAuthRequestError` | class | The same class as `OAuthError`, under its original name |
| `OAuthErrorCode` | type | The OAuth error codes Salesforce documents |
| `InvalidParameterError` | class | Thrown when a constructor or method input is invalid |
| `TokenResponseError` | class | Thrown when `parseTokenResponse` refuses a response |

Every constructor validates its input **before** any network or filesystem
access and throws on a missing, empty, non-string, or non-`https:` value. Every
token method returns the `AxiosResponse` from the token endpoint; pass it to
`parseTokenResponse` to read it with types (see [Token response](#token-response)).

### SF_JWTConnect

Constructor: `new SF_JWTConnect(parameters: JWTParameters)`

| Parameter | Type | Required | Meaning | Default |
|---|---|---|---|---|
| `clientId` | `string` | yes | Connected App consumer key (the `iss` claim) | — |
| `username` | `string` | yes | Salesforce username the token is issued for (the `sub` claim) | — |
| `secret` | `string` | yes | Path to the PEM private key — or the key text itself when `secretText` is `true` | — |
| `secretText` | `boolean` | no | Treat `secret` as key material rather than a file path | `false` (read the file) |
| `expiration` | `number` | no | The `exp` claim, in epoch **seconds** | now + 3600 s |
| `environment` | `string` | no | `'dev'` targets `https://test.salesforce.com`; anything else targets `https://login.salesforce.com`. Ignored when `loginUrl` is set | production login host |
| `loginUrl` | `string` | no | My Domain or Experience Cloud site login URL (a path is allowed); the `aud` claim and token endpoint base, trailing slashes removed. Trusted configuration only | — (use `environment`) |

| Method | Returns | What it does |
|---|---|---|
| `createJWT(passphrase?: string)` | `string` | Signs the RS256 assertion (`iss`, `sub`, `aud`, `exp`). `passphrase` decrypts an encrypted private key |
| `requestAccessToken(jwt: string)` | `Promise<AxiosResponse>` | POSTs `grant_type=urn:ietf:params:oauth:grant-type:jwt-bearer` and `assertion` to `<audience>/services/oauth2/token` |
| `createJWTAndGetAccessToken(passphrase?: string)` | `Promise<AxiosResponse>` | The two steps above in one call |

A key file that cannot be read throws before any network access; the error
names the parameter and the errno code, never the path or the key.

### SF_WebAppConnect

Constructor: `new SF_WebAppConnect(parameters: WebAuthCodeParameters)`

| Parameter | Type | Required | Meaning | Default |
|---|---|---|---|---|
| `host` | `string` | yes | Absolute `https:` login host; trailing slash optional | — |
| `clientId` | `string` | yes | Connected App consumer key | — |
| `clientSecret` | `string` | no | External Client App (or Connected App) consumer secret. Sent only on the token exchange, in exactly one place (see `clientAuth`), never in a URL. Omit it for a public client ("Require secret for Web Server Flow" off), where PKCE protects the exchange. When set it must be non-empty | — (public client) |
| `clientAuth` | `'post' \| 'basic'` | no | Where the secret travels on the token exchange: `'post'` = the `client_secret` body field; `'basic'` = an `Authorization: Basic` header that carries the client id and secret, with neither in the body. `'basic'` requires `clientSecret`. Never forwarded to the authorize URL | `'post'` |
| `redirectURI` | `string` | yes | Callback URL, matched exactly against the Connected App | — |
| `state` | `string` | no | Opaque value Salesforce echoes back on the callback; use it as the CSRF check | — |
| `scope` | `string` | no | Space-separated scopes to request | Connected App defaults |
| `code_verifier` | `string` | no | A PKCE verifier you persisted; its `S256` challenge is derived for you. Never placed in a URL | generated |
| `code_challenge` | `string` | no | Your own PKCE challenge; you then own the verifier and must pass it to `requestAccessTokenWithCode` | derived from the verifier |
| `code_challenge_method` | `string` | no | `S256` or `plain` (`plain` offers no protection) | `S256` |
| `immediate` | `boolean` | no | Forwarded to the authorize request | — |
| `display`, `login_hint`, `nonce`, `prompt` | `string` | no | Forwarded to the authorize request, percent-encoded | — |

| Member | Returns | What it does |
|---|---|---|
| `codeVerifier` (getter) | `string \| undefined` | The PKCE verifier bound to the last `requestAuthCode()` call, or the one supplied at construction. `undefined` before the first authorize request. Treat it as a credential |
| `requestAuthCode()` | `Promise<string>` | Builds `<host>/services/oauth2/authorize?client_id&redirect_uri&response_type=code&code_challenge&code_challenge_method[&state&scope&...]`, performs the request server-side following Salesforce's redirects, and resolves to the URL to send the user's browser to |
| `requestAccessTokenWithCode(code: string, codeVerifier?: string)` | `Promise<AxiosResponse>` | POSTs `grant_type=authorization_code`, `code`, `client_id` and `client_secret` (only with `clientAuth: 'post'`; a public client sends `client_id` alone), `redirect_uri`, and `code_verifier` in the request body; with `clientAuth: 'basic'` both go in the `Authorization` header instead. Does not follow redirects. An explicit `codeVerifier` wins over the instance's own; pass it whenever the callback is a different request from the authorize step. A public client (no `clientSecret`) throws before any network call when no verifier is known |
| `refresh(refreshToken: string)` | `Promise<AxiosResponse>` | Sends the request `SF_RefreshTokenConnect` sends, with this client's `host`, `clientId`, `clientSecret` and `clientAuth` |

### SF_ClientCredentialsConnect

Constructor: `new SF_ClientCredentialsConnect(parameters: ClientCredentialsParameters)`

| Parameter | Type | Required | Meaning | Default |
|---|---|---|---|---|
| `host` | `string` | yes | Your org's My Domain URL, absolute `https:`; trailing slash optional | — |
| `clientId` | `string` | yes | External Client App (or Connected App) consumer key | — |
| `clientSecret` | `string` | yes | Its consumer secret | — |
| `clientAuth` | `'post' \| 'basic'` | no | Where the secret travels, as on `SF_WebAppConnect` | `'post'` |

| Method | Returns | What it does |
|---|---|---|
| `requestAccessToken()` | `Promise<AxiosResponse>` | POSTs `grant_type=client_credentials` with the client credential to `<host>/services/oauth2/token` |

### SF_RefreshTokenConnect

Constructor: `new SF_RefreshTokenConnect(parameters: RefreshTokenParameters)`

| Parameter | Type | Required | Meaning | Default |
|---|---|---|---|---|
| `host` | `string` | yes | Absolute `https:` login host; trailing slash optional | — |
| `clientId` | `string` | yes | External Client App (or Connected App) consumer key | — |
| `clientSecret` | `string` | no | Its consumer secret. Omit it only when the app does not require one for the refresh token flow | — (public client) |
| `clientAuth` | `'post' \| 'basic'` | no | Where the secret travels, as on `SF_WebAppConnect`. `'basic'` requires `clientSecret` | `'post'` |

| Method | Returns | What it does |
|---|---|---|
| `requestAccessToken(refreshToken: string)` | `Promise<AxiosResponse>` | POSTs `grant_type=refresh_token`, `refresh_token` and the client credential to `<host>/services/oauth2/token`. A blank refresh token throws before any network call |

### SF_PassConnect (deprecated)

Constructor: `new SF_PassConnect(parameters: PassParameters)`

| Parameter | Type | Required | Meaning | Default |
|---|---|---|---|---|
| `host` | `string` | yes | Absolute `https:` login host; trailing slash optional | — |
| `clientId` | `string` | yes | Connected App consumer key | — |
| `clientSecret` | `string` | yes | Connected App consumer secret | — |
| `username` | `string` | yes | Salesforce username | — |
| `password` | `string` | yes | Salesforce password only — the security token goes in `usertoken` | — |
| `usertoken` | `string` | declared required; pass `''` when your IP range is allowlisted | Security token, appended to the password before form-encoding | `''` |

| Method | Returns | What it does |
|---|---|---|
| `requestAccessToken()` | `Promise<AxiosResponse>` | POSTs `grant_type=password` with `client_id`, `client_secret`, `username`, and `password` + `usertoken` to `<host>/services/oauth2/token` |

### Token response

Every token method resolves to the `AxiosResponse` of the token endpoint.
`parseTokenResponse` checks it and returns the Salesforce JSON as a
`TokenResponse`:

```ts
import { SF_JWTConnect, TokenResponse, parseTokenResponse } from 'client-sf-oauth';

async function getToken(client: SF_JWTConnect): Promise<TokenResponse> {
  const response = await client.createJWTAndGetAccessToken();
  return parseTokenResponse({ input: response });   // `response.data` works too
}

export { getToken };
```

> **Never log a `TokenResponse`.** It holds the access token, and may hold a
> refresh token and an ID token. Print named fields such as `instance_url`
> only. The same goes for `response` and `response.data`.

| Field | Type | Meaning |
|---|---|---|
| `access_token` | `string` | The bearer token. Send it as `Authorization: Bearer <access_token>` |
| `instance_url` | `string` | Base URL of the org's API, e.g. `https://myorg.my.salesforce.com`. Always an absolute `https:` URL |
| `token_type` | `string` | `Bearer` |
| `id` | `string`, optional | Identity URL of the user the token belongs to |
| `issued_at` | `string`, optional | Issue time, epoch milliseconds as a string. Absent on the JWT bearer flow |
| `signature` | `string`, optional | Base64 HMAC-SHA256 of `id` + `issued_at`, keyed with the consumer secret. Absent on the JWT bearer flow. The parser does not verify it |
| `scope` | `string`, optional | Granted scopes |
| `refresh_token` | `string`, optional | Refresh token, when the app was granted one. After a refresh, present only when the app rotates refresh tokens |
| `id_token` | `string`, optional | OpenID Connect ID token, when `openid` was granted. Not verified |
| `sfdc_community_url`, `sfdc_community_id` | `string`, optional | Experience Cloud site, when the user logged in through one |
| any other field | `unknown` | Kept as Salesforce sent it |

The parser throws a `TokenResponseError` when a required field is missing or
invalid, when an optional field listed here is not a string, or when there is
no JSON object to read. An optional field that is `null` is left out.

To derive a narrower type, use `Pick<TokenResponse, 'instance_url' | 'id'>`.
`Omit` loses the named fields, because the type also accepts unknown ones.

The parser is opt-in. Code that reads `response.data.access_token` keeps
working; `response.data` has no declared type.

## Errors

Every error the library throws has a message that starts with `client-sf-oauth:`,
except a JWT signing failure (a wrong passphrase or an unusable key), which
keeps the message of `jsonwebtoken`. The library's own errors carry **no
credential material**: nothing on them derives from the request body, URL, or
headers, and the original transport rejection is deliberately not attached as
`cause`.

Three classes tell you what went wrong:

| Class | When | Read |
|---|---|---|
| `OAuthError` | Salesforce refused, or the request did not complete | `error`, `error_description`, `status`, `code` |
| `InvalidParameterError` | An input is missing or invalid. Thrown before any network call | `field` |
| `TokenResponseError` | Salesforce answered, but not with a usable token | `field` |

```ts
import {
  InvalidParameterError,
  JWTParameters,
  OAuthError,
  SF_JWTConnect,
  TokenResponseError,
  parseTokenResponse,
} from 'client-sf-oauth';

async function login(parameters: JWTParameters): Promise<string> {
  try {
    const response = await new SF_JWTConnect(parameters).createJWTAndGetAccessToken();
    return parseTokenResponse({ input: response }).access_token;
  } catch (error) {
    if (error instanceof OAuthError && error.error === 'invalid_grant') {
      // Wrong user, user not pre-authorized on the app, or expired assertion.
      throw new Error(`Salesforce refused the login: ${error.error_description ?? error.message}`);
    }
    if (error instanceof InvalidParameterError) {
      throw new Error(`Check the "${error.field}" setting.`);
    }
    if (error instanceof TokenResponseError) {
      throw new Error(`Salesforce sent an unusable "${error.field}".`);
    }
    // Anything else, such as a wrong key passphrase: a plain Error from jsonwebtoken.
    throw error;
  }
}

export { login };
```

What an `OAuthError` carries:

| Property | Meaning |
|---|---|
| `message` | Human-readable summary, safe to log |
| `status` | HTTP status, when Salesforce responded |
| `error` | Salesforce's `error` field, e.g. `invalid_grant`. Editors suggest the documented codes (`OAuthErrorCode`); any other code is kept as it is |
| `error_description` | Salesforce's `error_description` field |
| `errorDescription` | The same value, under the name earlier releases used |
| `code` | Transport code when no response arrived, e.g. `ECONNREFUSED` |

`OAuthRequestError` is the same class as `OAuthError`, and `error.name` is
always `'OAuthRequestError'`.

`InvalidParameterError` and `TokenResponseError` carry `field`, the name of
the parameter or response field at fault. For a response with no JSON object
to read, `field` is `body`. Neither message ever echoes the value. A malformed
PKCE verifier and a non-object `parameters` argument throw a `TypeError`.

**Fallback without the classes.** The check that code written for 0.7 uses still
works: `error instanceof Error && error.message.startsWith('client-sf-oauth:')`,
then read the properties above. Use it when two copies of the package may be
installed, because `instanceof` is false across copies.

## Examples

Three runnable projects live under `examples/` in the repository (they are not
part of the npm package):

- [`examples/JWTandPass`](https://github.com/clemb8/client-sf-oauth/tree/main/examples/JWTandPass) — TypeScript scripts for the JWT bearer, client credentials and refresh token flows and the deprecated password flow, with key-pair generation instructions.
- [`examples/WebApp`](https://github.com/clemb8/client-sf-oauth/tree/main/examples/WebApp) — an Express 5 application running the web server flow with per-request PKCE and a single-use `state` check.
- [`examples/js/pass`](https://github.com/clemb8/client-sf-oauth/tree/main/examples/js/pass) — the password flow from plain CommonJS JavaScript.

## Security

See [`SECURITY.md`](https://github.com/clemb8/client-sf-oauth/blob/main/SECURITY.md)
for supported versions, how to report a vulnerability privately, and the
credential-handling guarantees the library makes (input validation before I/O,
`https:`-only hosts, credentials in exactly one place per request and never in a
URL, no redirects on token requests, redacted errors).

## Contributing

See [`CONTRIBUTING.md`](https://github.com/clemb8/client-sf-oauth/blob/main/CONTRIBUTING.md):
Node 20+, `npm ci`, `npm test`, `npm run lint`, and how to run the end-to-end
suite against a Developer Edition org.

## Changelog

See [`CHANGELOG.md`](https://github.com/clemb8/client-sf-oauth/blob/main/CHANGELOG.md).
The 0.7.0 entry documents the PKCE addition, the error-redaction change, and
the constructor validation that upgraders should read before moving from 0.5.x.

## License

MIT — see [`License.txt`](https://github.com/clemb8/client-sf-oauth/blob/main/License.txt).
