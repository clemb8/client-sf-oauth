# Security policy

`client-sf-oauth` moves Salesforce credentials — certificates, client secrets,
passwords, authorization codes, and the tokens they buy. A defect in this
library can expose one of them, so anything that could is treated as a
security issue, not only what a dependency scanner reports.

## Supported versions

| Version | Supported |
|---|---|
| 0.9.x | Yes — security fixes are released as patch versions |
| < 0.9.0 | No — upgrade; 0.9.0 has no breaking changes. 0.8.2 stopped token requests from following redirects (see `CHANGELOG.md`). 0.7.0 fixed several credential-exposure defects in earlier versions. |

## Reporting a vulnerability

**Please do not open a public issue for a security problem.**

1. Preferred: use GitHub's private vulnerability reporting on the repository —
   <https://github.com/clemb8/client-sf-oauth/security/advisories/new>. The
   maintainer enables this in the repository's security settings; if the page
   reports that private reporting is not enabled, use the e-mail below.
2. Fallback: e-mail the maintainer of record on npm, `clem.boschet@gmail.com`,
   with `client-sf-oauth security` in the subject.

Include the version, the flow involved (`SF_JWTConnect`, `SF_WebAppConnect`,
`SF_ClientCredentialsConnect`, `SF_RefreshTokenConnect`, `SF_PassConnect`), a description of the impact, and steps to reproduce. Do not
include real credentials, keys, or tokens in the report; describe them.

**Response window.** This is a single-maintainer project. Expect an
acknowledgement within 7 days and a fix or a mitigation plan within 30 days of
acknowledgement for a confirmed issue. You will be credited in the changelog
unless you ask otherwise.

## What the library guarantees

These are the properties a report should be measured against; each is covered
by the unit suite (`npm test`, no network, no credentials):

- **Validation before I/O.** Every constructor checks its input before any
  network or filesystem access. `host` must be an absolute `https:` URL; the
  required strings must be present and non-empty. Error messages name the
  parameter and never echo its value.
- **HTTPS only.** An `http:` host is rejected, so a credential is never sent
  in cleartext.
- **`loginUrl` is trusted configuration.** The JWT flow sends its signed
  assertion to `loginUrl` when one is set, and the assertion can be redeemed
  by whoever receives it until it expires. The library checks the form (a
  lowercase `https://` URL with a lower-case DNS host name, no IP address or
  `localhost`, and no port, user information, query, fragment,
  percent-encoding, `.`/`..` path segment, whitespace or backslash) but not the domain,
  so the value must come from the application's own configuration, never
  from end-user input. A report that an attacker-chosen `loginUrl` receives
  the assertion is out of scope; a value of the accepted form being sent
  somewhere else, or a rejected form slipping through, is in scope.
- **Credentials in one place, never a URL.** Passwords, assertions,
  authorization codes, PKCE verifiers, and refresh tokens travel in a
  form-encoded request body. A client secret travels in exactly one place per
  request, body or `Authorization` header (`clientAuth: 'basic'`), never a URL;
  a public client sends none. Nothing credential-bearing
  goes in a query string, and every query-string value is percent-encoded.
- **No redirects on token requests.** A token request does not follow an HTTP
  redirect, so a `3xx` answer cannot make the HTTP client re-send the body or
  the header to another location; it fails with a redacted error instead. Only
  the authorize request, which carries no secret, follows redirects.
- **Redacted errors.** A network failure throws an error built only from the
  HTTP status and Salesforce's `error` / `error_description`. The request
  body, URL, headers, and the original transport rejection are never attached,
  not even as `cause`.
- **Parse errors without values.** When `parseTokenResponse` refuses a response,
  the `TokenResponseError` names the field and carries nothing read from the
  response: no value, no body, no `cause`. `instance_url` is accepted only as
  an absolute `https:` URL.
- **PKCE on the web server flow.** `SF_WebAppConnect` generates a
  `crypto.randomBytes`-based verifier and an `S256` challenge, and never places
  the verifier in a URL.
- **No key material in the package or the repository.** `*.pem`, `*.key`, and
  `.env*` are ignored by both git and npm packing.

Things the library deliberately does **not** do, so a report about them is a
feature request rather than a vulnerability: automatic token refresh, token
revocation, token storage, and session management. Those belong to the consuming
application.

Two limits to know when you use `parseTokenResponse`. A `TokenResponse` holds
the tokens in clear, so never log one. The parser checks the shape of the
response but not its `signature`, so it does not prove that Salesforce sent it.
