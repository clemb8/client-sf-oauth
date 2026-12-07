import { ClientAuth } from './ClientAuth';
import { Parameters } from './Parameters';

export interface WebAppParameters extends Parameters {
  /**
   * The consumer secret. Omit it for a public client: an External Client App
   * (or Connected App) with "Require secret for Web Server Flow" turned off,
   * where PKCE is what protects the code exchange. When present it must be a
   * non-empty string.
   */
  clientSecret?: string;
  host: string;
  redirectURI: string;
  /**
   * Where the client secret travels on the token request: `'post'` (default,
   * the `client_secret` body field) or `'basic'` (an `Authorization: Basic`
   * header). `'basic'` requires `clientSecret`.
   */
  clientAuth?: ClientAuth;
}
