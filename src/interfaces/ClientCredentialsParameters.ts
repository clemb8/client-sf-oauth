import { ClientAuth } from './ClientAuth';
import { Parameters } from './Parameters';

export interface ClientCredentialsParameters extends Parameters {
  /** The consumer secret. Required: this grant has no other proof of identity. */
  clientSecret: string;
  /**
   * The org's My Domain URL, such as `https://acme.my.salesforce.com`.
   * Salesforce does not serve this grant on `login.salesforce.com` or
   * `test.salesforce.com`.
   */
  host: string;
  /** Where the client secret travels: `'post'` (default) or `'basic'`. */
  clientAuth?: ClientAuth;
}
