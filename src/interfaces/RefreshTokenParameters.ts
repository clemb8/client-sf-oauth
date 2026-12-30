import { ClientAuth } from './ClientAuth';
import { Parameters } from './Parameters';

export interface RefreshTokenParameters extends Parameters {
  /** Absolute `https:` login host, usually the one that issued the refresh token. */
  host: string;
  /**
   * The consumer secret. Omit it only for an External Client App (or Connected
   * App) with "Require secret for Refresh Token Flow" turned off. When present
   * it must be a non-empty string.
   */
  clientSecret?: string;
  /** Where the client secret travels: `'post'` (default) or `'basic'`, which requires `clientSecret`. */
  clientAuth?: ClientAuth;
}
