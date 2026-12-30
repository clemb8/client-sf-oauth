/**
 * Salesforce OAuth 2.0 web-server (authorization code) flow, with PKCE.
 *
 * Inputs are validated at construction, before any I/O. Without a client secret
 * the client is public and PKCE alone protects the exchange. Requests go through
 * `transport.ts`, which places the secret in one spot and redacts failures.
 */
import type { AxiosResponse } from 'axios';
import { WebAuthCodeParameters } from './interfaces/WebAuthCodeParameters';
import { includeParametersQuery } from './utils';
import {
  InvalidParameterError,
  optionalNonEmptyString,
  requireHttpsUrl,
  requireNonEmptyString,
  requireSecretForBasic,
  resolveClientAuth,
} from './validation';
import { joinUrl } from './url';
import { assertValidVerifier, createPkcePair, deriveChallenge } from './pkce';
import { get, postForm, TransportCredential } from './transport';
import RefreshToken from './RefreshToken';

export default class WebApp {
  private parameters: WebAuthCodeParameters;
  /** The client identity Transport places on every token request, fixed at construction. */
  private readonly credential: TransportCredential;

  /**
   * The PKCE verifier for the in-flight authorization, when this instance
   * generated one. Read it after `requestAuthCode()` and persist it alongside
   * the user's session: in a real web application the authorize redirect and
   * the callback are different HTTP requests, so the instance that built the
   * authorize URL is usually gone by the time the code comes back.
   */
  private verifier?: string;

  constructor(parameters: WebAuthCodeParameters) {
    if (typeof parameters !== 'object' || parameters === null) {
      throw new TypeError('client-sf-oauth: parameters object is required.');
    }

    // Validate before anything else so a bad host can never reach the network (BR3.4 order).
    const host = requireHttpsUrl(parameters.host, 'host');
    const clientId = requireNonEmptyString(parameters.clientId, 'clientId');
    // `undefined` means a public client; a blank or non-string secret still fails.
    const clientSecret = optionalNonEmptyString(parameters.clientSecret, 'clientSecret');
    const redirectURI = requireNonEmptyString(parameters.redirectURI, 'redirectURI');
    const clientAuth = resolveClientAuth(parameters.clientAuth, 'clientAuth');
    requireSecretForBasic(clientAuth, clientSecret, 'clientSecret');

    // A caller-supplied challenge means the caller owns the verifier too, and
    // must pass it to requestAccessTokenWithCode. Validate the pair it implies.
    if (parameters.code_verifier !== undefined) {
      assertValidVerifier(parameters.code_verifier);
      this.verifier = parameters.code_verifier;
    }

    // Defensive copy: the caller keeps ownership of the object it passed in.
    this.parameters = { ...parameters, host, clientId, clientSecret, redirectURI };
    this.credential = { clientId, clientSecret, clientAuth };
  }

  /**
   * The PKCE code verifier bound to the most recent `requestAuthCode()` call,
   * or the one supplied at construction.
   *
   * `undefined` before the first authorize request. Treat the value as a
   * credential: store it in the user's server-side session, never in a cookie
   * readable by the browser and never in a log.
   */
  public get codeVerifier(): string | undefined {
    return this.verifier;
  }

  public async requestAuthCode(): Promise<string> {
    const query = new URLSearchParams();
    query.append('client_id', this.parameters.clientId);
    query.append('redirect_uri', this.parameters.redirectURI);
    query.append('response_type', 'code');

    // PKCE, which Salesforce requires by default since Winter '23. In precedence
    // order: a caller-supplied verifier (derive its challenge); a caller-supplied
    // challenge only (the caller owns the verifier; forward it untouched); else
    // generate a pair and keep the verifier for the exchange.
    if (this.parameters.code_verifier !== undefined) {
      this.verifier = this.parameters.code_verifier;
      query.append('code_challenge', deriveChallenge(this.verifier));
      query.append('code_challenge_method', 'S256');
    } else if (this.parameters.code_challenge !== undefined) {
      query.append('code_challenge', this.parameters.code_challenge);
      query.append('code_challenge_method', this.parameters.code_challenge_method ?? 'S256');
    } else {
      const pair = createPkcePair();
      this.verifier = pair.codeVerifier;
      query.append('code_challenge', pair.codeChallenge);
      query.append('code_challenge_method', pair.codeChallengeMethod);
    }

    const authorizeUrl = joinUrl(this.parameters.host, 'services/oauth2/authorize');
    // Extra parameters (scope, state, ...) are encoded by `includeParametersQuery`;
    // no credential-bearing key, and not `clientAuth`, is ever included.
    const endpoint = includeParametersQuery(this.parameters, `${authorizeUrl}?${query.toString()}`);

    const response = await get({ url: endpoint, operation: 'authorization code request' });
    return response.request.res.responseUrl;
  }

  /**
   * Redeem an authorization code for an access token.
   *
   * @param code          the `code` query parameter Salesforce sent to the redirect URI
   * @param codeVerifier  the PKCE verifier for this authorization. Optional only
   *                      when the same instance issued the authorize request and
   *                      still holds it — which is true in a script, and false in
   *                      a web application, where the callback is a different
   *                      request. Read `codeVerifier` after `requestAuthCode()`,
   *                      persist it in the session, and pass it back here.
   *                      Required for a public client (no `clientSecret`): with
   *                      no secret, nothing else proves possession of the code.
   */
  public async requestAccessTokenWithCode(
    code: string,
    codeVerifier?: string
  ): Promise<AxiosResponse> {
    // An explicit argument wins: the caller knows which authorization the code is for.
    const verifier = codeVerifier ?? this.verifier;
    if (verifier === undefined && this.credential.clientSecret === undefined) {
      throw new InvalidParameterError('codeVerifier', 'is required for a client without a secret');
    }
    if (verifier !== undefined) {
      assertValidVerifier(verifier);
    }

    // Nothing travels in the URL. Transport places the secret in exactly one spot: the
    // body for 'post', the Authorization header for 'basic', nowhere for a public client.
    return postForm({
      host: this.parameters.host,
      path: 'services/oauth2/token',
      operation: 'authorization code token exchange',
      body: {
        grant_type: 'authorization_code',
        code,
        redirect_uri: this.parameters.redirectURI,
        ...(verifier === undefined ? {} : { code_verifier: verifier }),
      },
      credential: this.credential,
      credentialAfter: 'code',
    });
  }

  /**
   * Exchange a refresh token for a new access token, with this client's host,
   * id, secret and `clientAuth`. The same request as `SF_RefreshTokenConnect`.
   *
   * @param refreshToken  the `refresh_token` of an earlier login. A credential: never log it.
   */
  public async refresh(refreshToken: string): Promise<AxiosResponse> {
    return new RefreshToken({
      host: this.parameters.host,
      ...this.credential,
    }).requestAccessToken(refreshToken);
  }
}
