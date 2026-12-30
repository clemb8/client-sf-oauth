/**
 * The JSON body Salesforce returns from the token endpoint, as
 * `parseTokenResponse` returns it.
 *
 * **This object is a credential.** `access_token`, `refresh_token` and
 * `id_token` each grant access on their own, so never log the object, never
 * serialise it into an error report, and print named fields such as
 * `instance_url` only.
 *
 * A field Salesforce sends that is not listed here is kept and typed `unknown`.
 */
export interface TokenResponse {
  /** The bearer token: `Authorization: Bearer <access_token>`. Credential. */
  access_token: string;
  /** Base URL of the org's API: always an absolute `https:` URL. */
  instance_url: string;
  /** `Bearer`. */
  token_type: string;
  /** Identity URL of the user the token belongs to. */
  id?: string;
  /** Issue time, in epoch milliseconds, as a string. Absent on the JWT bearer flow. */
  issued_at?: string;
  /**
   * Base64 HMAC-SHA256 of `id` + `issued_at`, keyed with the consumer secret.
   * Absent on the JWT bearer flow. The parser does not verify it.
   */
  signature?: string;
  /** Granted scopes, separated by spaces. */
  scope?: string;
  /** Present when the app was granted the refresh token scope. Credential. */
  refresh_token?: string;
  /** OpenID Connect ID token, present when `openid` was granted. Not verified. Credential. */
  id_token?: string;
  /** Experience Cloud site URL, when the user logged in through a site. */
  sfdc_community_url?: string;
  /** Experience Cloud site id, when the user logged in through a site. */
  sfdc_community_id?: string;
  /** Any field Salesforce adds that this type does not list. */
  [field: string]: unknown;
}
