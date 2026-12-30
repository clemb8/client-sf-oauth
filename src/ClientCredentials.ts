/**
 * Salesforce OAuth 2.0 client-credentials flow.
 *
 * The client id and secret are the whole proof of identity, so the secret is
 * required here, unlike in the flows where PKCE or a refresh token stands in
 * for it. Salesforce issues the token for the "run as" user an administrator
 * set on the app. Requests go through `transport.ts`, which places the secret
 * in one spot and redacts failures.
 */
import type { AxiosResponse } from 'axios';
import { ClientCredentialsParameters } from './interfaces/ClientCredentialsParameters';
import { requireHttpsUrl, requireNonEmptyString, resolveClientAuth } from './validation';
import { postForm, TransportCredential } from './transport';

export default class ClientCredentials {
  private readonly host: string;
  private readonly credential: TransportCredential;

  constructor(parameters: ClientCredentialsParameters) {
    if (typeof parameters !== 'object' || parameters === null) {
      throw new TypeError('client-sf-oauth: parameters object is required.');
    }

    this.host = requireHttpsUrl(parameters.host, 'host');
    this.credential = {
      clientId: requireNonEmptyString(parameters.clientId, 'clientId'),
      clientSecret: requireNonEmptyString(parameters.clientSecret, 'clientSecret'),
      clientAuth: resolveClientAuth(parameters.clientAuth, 'clientAuth'),
    };
  }

  /**
   * Request an access token for the app's "run as" user.
   *
   * There is no refresh token: call this again when Salesforce answers 401.
   */
  public async requestAccessToken(): Promise<AxiosResponse> {
    return postForm({
      host: this.host,
      path: 'services/oauth2/token',
      operation: 'client credentials token request',
      body: { grant_type: 'client_credentials' },
      credential: this.credential,
    });
  }
}
