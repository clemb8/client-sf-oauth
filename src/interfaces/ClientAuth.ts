/**
 * How a confidential client proves its identity to the token endpoint.
 *
 * - `'post'` (the default): the client secret travels as the `client_secret`
 *   form field in the request body, as in every earlier release.
 * - `'basic'`: the client id and secret travel only in an `Authorization: Basic`
 *   header (RFC 6749 §2.3.1), never in the body. Useful when something on the
 *   path (a proxy, an APM agent) records request bodies.
 *
 * Both use the same consumer key and consumer secret of the External Client
 * App (or Connected App); the Salesforce token endpoint accepts either form.
 * Either way the secret is sent in exactly one place per request and never in a
 * URL. `private_key_jwt` is deliberately not supported.
 */
export type ClientAuth = 'post' | 'basic';
