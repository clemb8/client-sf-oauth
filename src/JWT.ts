import { JWTParameters } from './interfaces/JWTParameters';
import { sign } from 'jsonwebtoken';
import type { AxiosResponse } from 'axios';
import fs from 'fs';
import { InvalidParameterError, requireLoginUrl, requireNonEmptyString } from './validation';
import { trimTrailingSlashes } from './url';
import { postForm } from './transport';

export default class JWT {
  private iss: string;
  private sub: string;
  private aud: string;
  private exp: number;
  private key: string;
  private service: string = 'services/oauth2/token';
  private grantType: string = 'urn:ietf:params:oauth:grant-type:jwt-bearer';

  constructor(parameters: JWTParameters) {
    if (typeof parameters !== 'object' || parameters === null) {
      throw new TypeError('client-sf-oauth: parameters object is required.');
    }

    // Validate before anything else, so the filesystem read below can never run
    // on an absent or empty path.
    this.iss = requireNonEmptyString(parameters.clientId, 'clientId');
    this.sub = requireNonEmptyString(parameters.username, 'username');
    const secret = requireNonEmptyString(parameters.secret, 'secret');
    const loginUrl =
      parameters.loginUrl !== undefined
        ? requireLoginUrl(parameters.loginUrl, 'loginUrl')
        : undefined;

    this.key = parameters.secretText ? secret : JWT.readKeyFile(secret);

    this.exp = parameters.expiration
      ? parameters.expiration
      : Math.floor(Date.now() / 1000) + 60 * 60;
    this.aud = JWT.audienceFor(loginUrl, parameters.environment);
  }

  /**
   * Choose the audience, which is also the base of the token endpoint.
   *
   * A caller-supplied `loginUrl` (My Domain or Experience Cloud site) wins over
   * `environment`. It has passed `requireLoginUrl` and is used verbatim apart
   * from trailing slashes, so the validated value is exactly the one that
   * receives the assertion. Without it, the audience is one of the two fixed
   * Salesforce origins, as in 0.7.1.
   */
  private static audienceFor(loginUrl: string | undefined, environment?: string): string {
    if (loginUrl !== undefined) {
      return trimTrailingSlashes(loginUrl);
    }
    return environment === 'dev' ? 'https://test.salesforce.com' : 'https://login.salesforce.com';
  }

  /**
   * Read the PEM private key from disk.
   *
   * The error deliberately omits the path: when `secretText` is set the same
   * parameter carries key material, and a message that echoes it would put a
   * private key into the caller's log.
   */
  private static readKeyFile(path: string): string {
    try {
      return fs.readFileSync(path, 'utf8');
    } catch (cause) {
      const code = (cause as NodeJS.ErrnoException | undefined)?.code;
      const detail = code ? ` (${code})` : '';
      throw new InvalidParameterError('secret', `could not be read as a private key file${detail}`);
    }
  }

  public createJWT(passphrase?: string): string {
    const claims = { iss: this.iss, sub: this.sub, aud: this.aud, exp: this.exp };
    const options = { header: { alg: 'RS256' } };
    const secret = passphrase ? { key: this.key, passphrase } : this.key;

    return sign(claims, secret, options);
  }

  public async requestAccessToken(jwt: string): Promise<AxiosResponse> {
    // No client credential: the signed assertion is the proof. No Content-Type
    // either, so axios adds its own default for a form body exactly as in 0.8.1.
    // Transport redacts any failure, because the rejection carries the
    // assertion on `config`.
    return postForm({
      host: this.aud,
      path: this.service,
      operation: 'JWT bearer token request',
      body: { grant_type: this.grantType, assertion: jwt },
      formContentType: false,
    });
  }

  public async createJWTAndGetAccessToken(passphrase?: string): Promise<AxiosResponse> {
    const jwt = this.createJWT(passphrase);
    return await this.requestAccessToken(jwt);
  }
}
