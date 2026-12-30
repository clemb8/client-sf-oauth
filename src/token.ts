/**
 * Token-response parsing.
 *
 * A token response is a live credential, and it usually meets its first check
 * inside a `try` block whose `catch` logs the error. A parse error that quoted
 * the body, or the one value it refused, would write the token to that log.
 *
 * `TokenResponseError` therefore carries a field name and a fixed text, never
 * anything read from the response. Its constructor has no parameter for a
 * value, and the URL check uses `URL.canParse`, because the error `new URL`
 * throws carries the rejected URL.
 */

import { TokenResponse } from './interfaces/TokenResponse';

const BODY_PROBLEM = 'must be a JSON object; call parseTokenResponse({ input: response })';

type Problem = 'is missing' | 'is invalid' | typeof BODY_PROBLEM;

/** Checked in this order, after the required fields. */
const OPTIONAL_FIELDS = [
  'id',
  'issued_at',
  'signature',
  'scope',
  'refresh_token',
  'id_token',
  'sfdc_community_url',
  'sfdc_community_id',
];

/**
 * Salesforce answered, but the body is not a usable token response.
 * Carries the field name only; never a value from the response.
 */
export class TokenResponseError extends Error {
  /** The field that was missing or invalid, or `body` when there was no JSON object to read. */
  public readonly field: string;

  constructor(field: string, problem: Problem) {
    super(`client-sf-oauth: token response field "${field}" ${problem}.`);
    this.name = 'TokenResponseError';
    this.field = field;

    Object.setPrototypeOf(this, TokenResponseError.prototype);
  }
}

function isObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/** A response is told from a body by `access_token`: only the body has its own. */
function findBody(input: unknown): unknown {
  if (!isObject(input) || Object.prototype.hasOwnProperty.call(input, 'access_token')) {
    return input;
  }
  return 'data' in input ? input.data : input;
}

function isAbsent(value: unknown): value is null | undefined {
  return value === undefined || value === null;
}

function isNonBlankString(value: unknown): boolean {
  return typeof value === 'string' && value.trim().length > 0;
}

/**
 * The URL parser accepts `https:host`, leading spaces, newlines and backslashes
 * by repairing them, and the caller gets the raw string, not the repaired one.
 */
const HTTPS_URL = /^https:\/\/[^\s\\/@][^\s\\@]*$/i;

function isHttpsUrl(value: unknown): boolean {
  return typeof value === 'string' && HTTPS_URL.test(value) && URL.canParse(value);
}

function requireField(
  fields: Record<string, unknown>,
  field: string,
  isValid: (value: unknown) => boolean
): void {
  const value = fields[field];
  if (isAbsent(value)) {
    throw new TokenResponseError(field, 'is missing');
  }
  if (!isValid(value)) {
    throw new TokenResponseError(field, 'is invalid');
  }
}

/**
 * Check a token response and return its body with types.
 *
 * Pass what a flow method resolved to, or its `data`:
 * `parseTokenResponse({ input: response })`. The result is a new object. A
 * documented optional field is a string or absent, and a field this library
 * does not know is kept as `unknown`. The signature is not verified.
 *
 * The result holds the access token: never log it, print named fields only.
 *
 * @throws TokenResponseError when the body is not a JSON object, when
 * `access_token`, `instance_url` (an absolute `https:` URL) or `token_type` is
 * missing or invalid, or when a documented optional field is not a string
 */
export function parseTokenResponse(options: { input: unknown }): TokenResponse {
  // `?.` serves plain JavaScript callers, who can pass nothing or the bare response.
  const body = findBody(options?.input);
  if (!isObject(body)) {
    throw new TokenResponseError('body', BODY_PROBLEM);
  }

  // Object.fromEntries, not spread: spread compiles to Object.assign, which
  // would turn a "__proto__" key of the JSON into the copy's prototype.
  const fields = Object.fromEntries(
    Object.entries(body).filter(
      ([field, value]) => !(OPTIONAL_FIELDS.includes(field) && isAbsent(value))
    )
  );

  requireField(fields, 'access_token', isNonBlankString);
  requireField(fields, 'instance_url', isHttpsUrl);
  requireField(fields, 'token_type', isNonBlankString);
  for (const field of OPTIONAL_FIELDS) {
    if (field in fields && typeof fields[field] !== 'string') {
      throw new TokenResponseError(field, 'is invalid');
    }
  }

  return fields as TokenResponse;
}
