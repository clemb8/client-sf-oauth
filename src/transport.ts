/**
 * Transport: the single path from every flow to the network.
 *
 * Why one module. A client secret, a password or a signed assertion is on every
 * request this library sends, and every way it could leak is a property of the
 * request path rather than of a flow: where the secret is placed, whether a
 * redirect re-sends the body to another host, and what a rejection carries. So
 * that path is written once, here, and the flows only describe their grant.
 *
 * - **One placement per request.** The client secret goes either in the
 *   `client_secret` body field (`'post'`) or in an `Authorization: Basic` header
 *   (`'basic'`, which then carries the client id too), never both and never in a
 *   URL. Without a secret (a public client) only `client_id` is sent. A flow cannot put `client_id` / `client_secret` in
 *   the body itself: Transport refuses, so a secret can never be placed twice.
 * - **No redirects on token POSTs.** Following a 307/308 makes the HTTP client
 *   re-send the body (and the header) to whatever `Location` names, so every
 *   POST sets `maxRedirects: 0` and a redirect answer becomes an error.
 * - **No shared state.** The axios module functions are used directly: no
 *   instance and no defaults that could keep a header for a later request. The
 *   headers object is built fresh for every call.
 * - **One redaction point.** The only network `try/catch` in `src/` is in
 *   `send`, which converts every rejection with `redactTransportError`, because
 *   a raw axios rejection carries the body and the headers on `config`.
 *
 * Callers validate their inputs (host, credential strings) before calling;
 * Transport does not re-validate the host. No timeout and no retry are added.
 */
import axios, { AxiosResponse } from 'axios';
import { ClientAuth } from './interfaces/ClientAuth';
import { redactTransportError } from './errors';
import { joinUrl } from './url';

/** The client identity Transport places on a request, built from a flow's validated fields. */
export interface TransportCredential {
  readonly clientId: string;
  /** Absent for a public client: then only `client_id` is sent. */
  readonly clientSecret?: string;
  /** Defaults to `'post'`. */
  readonly clientAuth?: ClientAuth;
}

/** One form-encoded POST to a Salesforce OAuth endpoint. */
export interface PostFormParams {
  readonly host: string;
  readonly path: string;
  /** A fixed, credential-free label used in the redacted error message. */
  readonly operation: string;
  /** The grant's fields, in wire order. Must not contain `client_id` or `client_secret`. */
  readonly body: Readonly<Record<string, string>>;
  /** Absent for the JWT flow, which authenticates with the signed assertion. */
  readonly credential?: TransportCredential;
  /** The body key after which the credential fields go; appended when absent. */
  readonly credentialAfter?: string;
  /** Default `true`. `false` sets no `Content-Type` and lets axios add its own. */
  readonly formContentType?: boolean;
}

/** One GET, used by the authorize request. The URL carries no credential. */
export interface GetParams {
  readonly url: string;
  readonly operation: string;
}

const FORM_CONTENT_TYPE = 'application/x-www-form-urlencoded';
const CREDENTIAL_KEYS: readonly string[] = ['client_id', 'client_secret'];

type Field = [string, string];

/** The `application/x-www-form-urlencoded` serialisation of one value (RFC 6749 §2.3.1). */
function formEncode(value: string): string {
  return new URLSearchParams([['', value]]).toString().slice(1);
}

/**
 * The `Authorization` value for `'basic'` with a secret, otherwise `undefined`:
 * `Basic base64(formEncode(id) ":" formEncode(secret))`, as RFC 6749 §2.3.1 requires.
 */
function basicAuthorization(credential: TransportCredential | undefined): string | undefined {
  if (credential?.clientAuth !== 'basic' || credential.clientSecret === undefined) {
    return undefined;
  }
  const pair = `${formEncode(credential.clientId)}:${formEncode(credential.clientSecret)}`;
  return `Basic ${Buffer.from(pair, 'utf8').toString('base64')}`;
}

/**
 * The body fields for the credential: none when it goes in the header. Salesforce
 * refuses client credentials (`invalid_client`) when `client_id` is in both places.
 */
function credentialFields(credential: TransportCredential): readonly Field[] {
  const id: Field = ['client_id', credential.clientId];
  if (credential.clientSecret === undefined) {
    return [id];
  }
  return credential.clientAuth === 'basic' ? [] : [id, ['client_secret', credential.clientSecret]];
}

function buildBody(params: PostFormParams): URLSearchParams {
  const entries = Object.entries(params.body);
  if (entries.some(([key]) => CREDENTIAL_KEYS.includes(key))) {
    throw new TypeError(
      'client-sf-oauth: postForm body must not contain "client_id" or "client_secret"; pass them as credential.'
    );
  }
  if (params.credential === undefined) {
    return new URLSearchParams(entries);
  }

  const fields = credentialFields(params.credential);
  if (params.credentialAfter === undefined) {
    return new URLSearchParams([...entries, ...fields]);
  }

  const at = entries.findIndex(([key]) => key === params.credentialAfter);
  if (at === -1) {
    throw new TypeError(
      `client-sf-oauth: postForm body has no "${params.credentialAfter}" key to place the credential after.`
    );
  }
  return new URLSearchParams([...entries.slice(0, at + 1), ...fields, ...entries.slice(at + 1)]);
}

/** A new headers object for every request; never stored, never merged with a default. */
function buildHeaders(params: PostFormParams): Record<string, string> {
  const authorization = basicAuthorization(params.credential);
  return {
    ...(params.formContentType === false ? {} : { 'Content-Type': FORM_CONTENT_TYPE }),
    ...(authorization === undefined ? {} : { Authorization: authorization }),
  };
}

/** The only network `try/catch` in `src/`: every rejection leaves redacted. */
async function send(
  operation: string,
  request: () => Promise<AxiosResponse>
): Promise<AxiosResponse> {
  try {
    return await request();
  } catch (cause) {
    throw redactTransportError(cause, operation);
  }
}

/**
 * POST a form-encoded body to `host` + `path`, placing the client credential.
 *
 * Programming errors (a credential key in `body`, an unknown `credentialAfter`)
 * throw a `TypeError` before any I/O. A transport failure or a non-2xx answer,
 * including a redirect, throws a redacted `OAuthRequestError`.
 */
export async function postForm(params: PostFormParams): Promise<AxiosResponse> {
  const body = buildBody(params);
  const headers = buildHeaders(params);
  const endpoint = joinUrl(params.host, params.path);
  return send(params.operation, () => axios.post(endpoint, body, { headers, maxRedirects: 0 }));
}

/**
 * GET `url` unchanged and return the raw response. Redirects are followed: the
 * authorize request needs the final URL, and it carries no secret.
 */
export async function get(params: GetParams): Promise<AxiosResponse> {
  return send(params.operation, () => axios.get(params.url));
}
