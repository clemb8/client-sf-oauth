import { Parameters } from './Parameters';

export interface JWTParameters extends Parameters {
  secret: string;
  secretText?: boolean;
  username: string;
  expiration?: number;
  environment?: string;
  /**
   * The Salesforce login URL the assertion is minted for: a My Domain origin
   * (`https://acme.my.salesforce.com`) or an Experience Cloud site URL with its
   * path (`https://acme.my.site.com/portal`). It becomes the `aud` claim
   * (trailing slashes removed) and the base of the token endpoint.
   *
   * When set it takes precedence over `environment`, which is then ignored.
   * Accepted form: a lowercase `https://` URL whose host is a lower-case DNS
   * name (no IP address, no `localhost`), an optional path, and no port, user
   * info, query, fragment, percent-encoding, `.`/`..` path segment, whitespace
   * or backslash.
   *
   * The signed assertion is sent to this URL, so it must come from trusted
   * configuration, never from end-user input.
   */
  loginUrl?: string;
}
