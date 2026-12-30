/**
 * Salesforce OAuth 2.0 refresh-token flow.
 *
 * A refresh token is a long-lived credential: whoever holds it can mint access
 * tokens until it is revoked. It is a method argument rather than a constructor
 * parameter, so an instance never retains one and can serve every user of an
 * app. Requests go through `transport.ts`, which places the client secret in
 * one spot and redacts failures.
 */
import type { AxiosResponse } from 'axios';
import { RefreshTokenParameters } from './interfaces/RefreshTokenParameters';
import {
  optionalNonEmptyString,
  requireHttpsUrl,
  requireNonEmptyString,
  requireSecretForBasic,
  resolveClientAuth,
} from './validation';
import { postForm, TransportCredential } from './transport';

export default class RefreshToken {
  private readonly host: string;
  private readonly credential: TransportCredential;

  constructor(parameters: RefreshTokenParameters) {
    if (typeof parameters !== 'object' || parameters === null) {
      throw new TypeError('client-sf-oauth: parameters object is required.');
    }

    this.host = requireHttpsUrl(parameters.host, 'host');
    const clientId = requireNonEmptyString(parameters.clientId, 'clientId');
    const clientSecret = optionalNonEmptyString(parameters.clientSecret, 'clientSecret');
    const clientAuth = resolveClientAuth(parameters.clientAuth, 'clientAuth');
    requireSecretForBasic(clientAuth, clientSecret, 'clientSecret');
    this.credential = { clientId, clientSecret, clientAuth };
  }

  /**
   * Exchange a refresh token for a new access token.
   *
   * The response has no `expires_in`: Salesforce reports a token's lifetime only
   * through its introspection endpoint. It carries a `refresh_token` only when
   * the app rotates refresh tokens; store that one, the old one stops working.
   *
   * @param refreshToken  the refresh token of an earlier login. A credential: never log it.
   */
  public async requestAccessToken(refreshToken: string): Promise<AxiosResponse> {
    return postForm({
      host: this.host,
      path: 'services/oauth2/token',
      operation: 'refresh token request',
      body: {
        grant_type: 'refresh_token',
        refresh_token: requireNonEmptyString(refreshToken, 'refreshToken'),
      },
      credential: this.credential,
    });
  }
}
