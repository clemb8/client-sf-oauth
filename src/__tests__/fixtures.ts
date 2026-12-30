/**
 * Shared fixtures for the test suite.
 *
 * Excluded from the published build by `tsconfig.json`. No value in this file
 * is a real credential; every one is an obvious placeholder.
 */

import { inspect } from 'node:util';

/** Every character `encodeURI()` fails to escape. This string is the point of the encoding tests. */
export const HOSTILE_VALUE = 'a&b=c+d?e#f/g';

export const VALID_PASS_PARAMETERS = {
  clientId: 'test-client-id',
  clientSecret: 'test-client-secret',
  username: 'test@example.invalid',
  password: 'test-password',
  usertoken: 'test-usertoken',
  host: 'https://login.salesforce.invalid',
};

export const VALID_WEBAPP_PARAMETERS = {
  clientId: 'test-client-id',
  clientSecret: 'test-client-secret',
  redirectURI: 'https://app.example.invalid/callback',
  host: 'https://login.salesforce.invalid',
};

export const VALID_JWT_PARAMETERS = {
  clientId: 'test-client-id',
  username: 'test@example.invalid',
  secret: '-----BEGIN FAKE TEST KEY-----',
  secretText: true,
};

/**
 * What a test may vary on the shared rejection. Every field is optional and
 * defaults to the value the 0.7.1 fixture always used, so a call without
 * overrides returns exactly the same rejection as before.
 */
export interface AxiosRejectionOverrides {
  /** HTTP status on `response.status`. */
  status?: number;
  /** Salesforce's `error` on `response.data`. */
  error?: string;
  /** Salesforce's `error_description` on `response.data`. */
  errorDescription?: string;
  /** The request body on `config.data`, where the credentials travel. */
  data?: string;
  /** The `Authorization` request header on `config.headers`. */
  authorization?: string;
}

/**
 * A rejection shaped like a real axios failure, with credentials on `config`.
 * Every flow's redaction test builds its rejection here rather than copying it
 * (team.md § Testing Posture). A test that needs no `response` at all removes
 * it from the returned object; `config` and `request` keep the credentials.
 */
export function axiosRejectionWithCredentials(overrides: AxiosRejectionOverrides = {}) {
  const {
    status = 400,
    error = 'invalid_grant',
    errorDescription = 'authentication failure',
    data = `grant_type=password&client_secret=${VALID_PASS_PARAMETERS.clientSecret}&password=${VALID_PASS_PARAMETERS.password}`,
    authorization = 'Bearer test-bearer-token',
  } = overrides;

  return {
    name: 'AxiosError',
    message: `Request failed with status code ${status}`,
    code: 'ERR_BAD_REQUEST',
    config: {
      url: `https://login.salesforce.invalid/services/oauth2/token?client_secret=${VALID_PASS_PARAMETERS.clientSecret}`,
      data,
      headers: { Authorization: authorization },
    },
    request: { path: '/services/oauth2/token' },
    response: {
      status,
      data: {
        error,
        error_description: errorDescription,
      },
    },
  };
}

/** Placeholder tokens for a parsed response. Each one is in `CREDENTIAL_NEEDLES` (BR3.3). */
export const PLACEHOLDER_ACCESS_TOKEN = 'test-access-token';
export const PLACEHOLDER_REFRESH_TOKEN = 'test-refresh-token';
export const PLACEHOLDER_ID_TOKEN = 'test-id-token';

/** A token body as the web-server flow returns it, with every token it can carry. */
export function webServerTokenBody(overrides: Record<string, unknown> = {}) {
  return {
    access_token: PLACEHOLDER_ACCESS_TOKEN,
    refresh_token: PLACEHOLDER_REFRESH_TOKEN,
    id_token: PLACEHOLDER_ID_TOKEN,
    signature: 'test-signature',
    scope: 'refresh_token openid api',
    instance_url: 'https://acme.my.salesforce.invalid',
    id: 'https://login.salesforce.invalid/id/00D000000000000EAA/005000000000000AAA',
    token_type: 'Bearer',
    issued_at: '1735500000000',
    ...overrides,
  };
}

/** A token body as the JWT bearer flow returns it: no `issued_at` and no `signature`. */
export function jwtTokenBody() {
  return {
    access_token: PLACEHOLDER_ACCESS_TOKEN,
    scope: 'api',
    instance_url: 'https://acme.my.salesforce.invalid',
    id: 'https://login.salesforce.invalid/id/00D000000000000EAA/005000000000000AAA',
    token_type: 'Bearer',
  };
}

/**
 * Render a thrown value every way an observer could reach it: the message, the
 * stack, `String()`, `inspect` with hidden properties and getters, and
 * `JSON.stringify` both as-is and over every own property name (which also
 * reaches non-enumerable fields). The single redaction helper every suite
 * shares: a leak test asserts that no `CREDENTIAL_NEEDLES` value survives in
 * the result.
 */
export function serializeEveryWay(value: unknown): string {
  const error = value as Partial<Error> | null | undefined;
  const ownNames =
    typeof value === 'object' && value !== null ? Object.getOwnPropertyNames(value) : [];

  return [
    error?.message ?? '',
    error?.stack ?? '',
    String(value),
    inspect(value, { depth: null, showHidden: true, getters: true }),
    JSON.stringify(value) ?? '',
    JSON.stringify(value, ownNames) ?? '',
  ].join('\n');
}

/**
 * The base64 part of the `Authorization: Basic` value for the placeholder web
 * client (`clientAuth: 'basic'`): base64("test-client-id:test-client-secret").
 * A precomputed literal, so `transport.test.ts` can cross-check it against the
 * encoder and an encoder change fails there instead of silently moving a needle.
 */
export const PLACEHOLDER_BASIC_BASE64 = 'dGVzdC1jbGllbnQtaWQ6dGVzdC1jbGllbnQtc2VjcmV0';

/** The full `Authorization` header value for the placeholder web client in `'basic'` mode. */
export const PLACEHOLDER_BASIC_HEADER = `Basic ${PLACEHOLDER_BASIC_BASE64}`;

/** Every credential-ish string that must never survive into a thrown error. */
export const CREDENTIAL_NEEDLES = [
  VALID_PASS_PARAMETERS.clientSecret,
  VALID_PASS_PARAMETERS.password,
  'test-bearer-token',
  // BR6.1, NFR2.5 — the secret's other shape once it travels in a Basic header.
  PLACEHOLDER_BASIC_HEADER,
  PLACEHOLDER_BASIC_BASE64,
  // BR3.3 — the tokens a parsed response carries.
  PLACEHOLDER_ACCESS_TOKEN,
  PLACEHOLDER_REFRESH_TOKEN,
  PLACEHOLDER_ID_TOKEN,
];
