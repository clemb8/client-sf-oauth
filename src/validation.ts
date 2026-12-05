/**
 * Constructor-boundary input validation.
 *
 * This library moves long-lived Salesforce credentials to an OAuth endpoint, so
 * every value that shapes the destination URL or the request body is checked
 * before any network or filesystem access happens.
 *
 * Validation messages name the offending field and NEVER echo its value — the
 * fields being validated are credentials, and an error message is an observable
 * channel like any other.
 */

const PREFIX = 'client-sf-oauth';

/**
 * Thrown when a constructor input is missing, empty, or malformed.
 * Carries the field name only; never the field value.
 */
export class InvalidParameterError extends Error {
  public readonly field: string;

  constructor(field: string, problem: string) {
    super(`${PREFIX}: parameter "${field}" ${problem}.`);
    this.name = 'InvalidParameterError';
    this.field = field;

    // Preserve the prototype chain across the ES5 downlevel target so that
    // `instanceof InvalidParameterError` holds for consumers.
    Object.setPrototypeOf(this, InvalidParameterError.prototype);
  }
}

/**
 * Assert that `value` is a present, non-empty string.
 *
 * @param value     the caller-supplied value
 * @param field     the parameter name, used verbatim in the error message
 * @returns         the validated string
 * @throws InvalidParameterError when absent, not a string, or blank
 */
export function requireNonEmptyString(value: unknown, field: string): string {
  if (typeof value !== 'string') {
    throw new InvalidParameterError(field, 'is required and must be a string');
  }
  if (value.trim().length === 0) {
    throw new InvalidParameterError(field, 'is required and must not be empty');
  }
  return value;
}

/**
 * Assert that `value` is a syntactically valid absolute `https:` URL.
 *
 * A caller-supplied host is concatenated into the endpoint that receives the
 * credential, so an unvalidated host redirects that credential to an arbitrary
 * origin. Plain `http:` is rejected as well: it would put the credential on the
 * wire in cleartext.
 *
 * @param value     the caller-supplied host
 * @param field     the parameter name, used verbatim in the error message
 * @returns         the validated host, unchanged
 * @throws InvalidParameterError when not an absolute `https:` URL
 */
export function requireHttpsUrl(value: unknown, field: string): string {
  const candidate = requireNonEmptyString(value, field);

  let parsed: URL;
  try {
    parsed = new URL(candidate);
  } catch {
    throw new InvalidParameterError(
      field,
      'must be an absolute URL (for example "https://login.salesforce.com")'
    );
  }

  if (parsed.protocol !== 'https:') {
    throw new InvalidParameterError(field, 'must use the "https:" scheme');
  }

  return candidate;
}

/**
 * Assert that `value` is a string when supplied, and normalise absence to `''`.
 *
 * Used for genuinely optional credential fragments such as the Salesforce
 * security token, which is empty for orgs that allowlist the caller's IP range.
 *
 * @throws InvalidParameterError when supplied but not a string
 */
export function optionalString(value: unknown, field: string): string {
  if (value === undefined || value === null) {
    return '';
  }
  if (typeof value !== 'string') {
    throw new InvalidParameterError(field, 'must be a string when supplied');
  }
  return value;
}

/** Printable ASCII except space: rejects whitespace, control and non-ASCII characters. */
const PRINTABLE_ASCII = /^[\x21-\x7E]+$/;

/**
 * A lower-case DNS name with at least two labels whose last label starts with a
 * letter. Each label is letters, digits and inner hyphens. This leaves out user
 * info, ports, IPv6 literals, IPv4 in dotted, decimal or hex form, single-label
 * hosts such as `localhost`, and any case the URL parser would fold.
 */
const HOST_NAME = /^(?:[a-z0-9](?:[a-z0-9-]*[a-z0-9])?\.)+[a-z](?:[a-z0-9-]*[a-z0-9])?$/;

/** A `.` or `..` path segment, which the URL parser would resolve away. */
const DOT_SEGMENT = /\/\.{1,2}(?=\/|$)/;

const HTTPS_PREFIX = 'https://';

/**
 * Assert that `value` is a Salesforce login URL usable as a JWT audience.
 *
 * The value becomes both the `aud` claim and the base of the endpoint that
 * receives the signed assertion, verbatim apart from trailing slashes. The URL
 * parser normalises away a default port, a bare `?` or `#`, an embedded tab, a
 * backslash and the scheme's case, so every check after the first is made on
 * the raw string: what is validated is exactly what is sent.
 *
 * @param value     the caller-supplied login URL
 * @param field     the parameter name, used verbatim in the error message
 * @returns         the validated value, unchanged
 * @throws InvalidParameterError when the value is not a plain `https://` URL
 */
export function requireLoginUrl(value: unknown, field: string): string {
  const candidate = requireHttpsUrl(value, field);

  if (!candidate.startsWith(HTTPS_PREFIX)) {
    throw new InvalidParameterError(field, 'must start with a lowercase "https://"');
  }
  if (!PRINTABLE_ASCII.test(candidate) || candidate.includes('\\')) {
    throw new InvalidParameterError(
      field,
      'must not contain whitespace, control, non-ASCII or backslash characters'
    );
  }
  if (candidate.includes('?') || candidate.includes('#')) {
    throw new InvalidParameterError(field, 'must not contain a query or fragment');
  }

  const parsed = new URL(candidate);
  if (parsed.username !== '' || parsed.password !== '') {
    throw new InvalidParameterError(field, 'must not include user information');
  }

  const rest = candidate.slice(HTTPS_PREFIX.length);
  const slash = rest.indexOf('/');
  const authority = slash === -1 ? rest : rest.slice(0, slash);
  if (!HOST_NAME.test(authority)) {
    throw new InvalidParameterError(
      field,
      'must name a lower-case DNS host, with no port, user information or IP address'
    );
  }

  const path = slash === -1 ? '' : rest.slice(slash);
  if (path.includes('%') || DOT_SEGMENT.test(path)) {
    throw new InvalidParameterError(
      field,
      'must not contain percent-encoding or "." / ".." path segments'
    );
  }

  return candidate;
}
