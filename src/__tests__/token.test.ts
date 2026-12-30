/**
 * `parseTokenResponse` and `TokenResponseError` (US1.1, US1.2).
 *
 * The parser is pure, so nothing is mocked. BR and NFR ids refer to the
 * `typed-surface` unit.
 */
import { describe, expect, it } from 'vitest';
import { TokenResponseError, parseTokenResponse } from '../index';
import {
  CREDENTIAL_NEEDLES,
  PLACEHOLDER_ACCESS_TOKEN,
  axiosRejectionWithCredentials,
  jwtTokenBody,
  serializeEveryWay,
  webServerTokenBody,
} from './fixtures';

/** What a flow resolves to: the body on `data`, and the request's credentials on `config`. */
function responseWith(data: unknown) {
  const { config, request } = axiosRejectionWithCredentials();
  return { status: 200, statusText: 'OK', headers: {}, config, request, data };
}

/** Call the parser as a plain JavaScript caller can, and return what it throws. */
function refusal(...args: unknown[]): unknown {
  const untyped = parseTokenResponse as (...values: unknown[]) => unknown;
  try {
    untyped(...args);
  } catch (error) {
    return error;
  }
  throw new Error('expected parseTokenResponse to refuse');
}

function without(field: string): Record<string, unknown> {
  return Object.fromEntries(
    Object.entries(webServerTokenBody()).filter(([name]) => name !== field)
  );
}

interface Refusal {
  title: string;
  /** The arguments of the call: a row for a bad body passes one `{ input }`. */
  args: unknown[];
  field: string;
  problem: string;
  /** The offending value as text, when there is one that could leak. */
  rejected?: string;
}

const REJECTED_HTTP_URL = 'http://rejected.example.invalid';
const REJECTED_PATH = '/services/rejected-path';
const REJECTED_NUMBER = 987654321;

/** One row per wrong value: `field` set to `value` on an otherwise valid body. */
function badValue(field: string, title: string, value: unknown, problem = 'is invalid'): Refusal {
  return {
    title: `${field}: ${title}`,
    args: [{ input: webServerTokenBody({ [field]: value }) }],
    field,
    problem,
    ...(typeof value === 'string' || typeof value === 'number'
      ? { rejected: String(value).trim() || undefined }
      : {}),
  };
}

const NOT_A_BODY = 'must be a JSON object; call parseTokenResponse({ input: response })';

const REFUSALS: Refusal[] = [
  // BR1.2, NFR2.2 — no usable body.
  { title: 'no argument', args: [], field: 'body', problem: NOT_A_BODY },
  { title: 'null', args: [null], field: 'body', problem: NOT_A_BODY },
  { title: 'an empty options object', args: [{}], field: 'body', problem: NOT_A_BODY },
  {
    title: 'a bare response, without { input }',
    args: [responseWith(webServerTokenBody())],
    field: 'body',
    problem: NOT_A_BODY,
  },
  {
    title: 'a bare body, without { input }',
    args: [webServerTokenBody()],
    field: 'body',
    problem: NOT_A_BODY,
  },
  {
    title: 'a string body',
    args: [{ input: PLACEHOLDER_ACCESS_TOKEN }],
    field: 'body',
    problem: NOT_A_BODY,
  },
  {
    title: 'an array body',
    args: [{ input: [webServerTokenBody()] }],
    field: 'body',
    problem: NOT_A_BODY,
  },
  {
    title: 'a response whose body is HTML',
    args: [{ input: responseWith('<html>maintenance page</html>') }],
    field: 'body',
    problem: NOT_A_BODY,
    rejected: 'maintenance page',
  },
  {
    title: 'a response without a body',
    args: [{ input: responseWith(undefined) }],
    field: 'body',
    problem: NOT_A_BODY,
  },

  // BR2.1 — the three required fields.
  ...['access_token', 'instance_url', 'token_type'].flatMap((field): Refusal[] => [
    { title: `${field}: missing`, args: [{ input: without(field) }], field, problem: 'is missing' },
    badValue(field, 'null', null, 'is missing'),
    badValue(field, 'blank', '   '),
    badValue(field, 'a number', REJECTED_NUMBER),
    badValue(field, 'an object', { nested: PLACEHOLDER_ACCESS_TOKEN }),
  ]),
  // NFR2.4 — an absolute https URL only.
  badValue('instance_url', 'an http: URL', REJECTED_HTTP_URL),
  badValue('instance_url', 'a relative path', REJECTED_PATH),
  badValue('instance_url', 'an impossible port', 'https://rejected.example.invalid:99999'),
  // The URL parser repairs each of these into another host or path; the caller gets the raw string.
  badValue('instance_url', 'no slashes', 'https:rejected.example.invalid'),
  badValue('instance_url', 'one slash', 'https:/rejected.example.invalid'),
  badValue('instance_url', 'three slashes', 'https:///rejected.example.invalid'),
  badValue('instance_url', 'leading whitespace', ' https://rejected.example.invalid'),
  badValue('instance_url', 'an embedded newline', 'https://rejected.exa\nmple.invalid'),
  badValue('instance_url', 'a backslash', 'https://rejected.example.invalid\\@b.invalid'),
  badValue('instance_url', 'user information', 'https://a.invalid@rejected.example.invalid'),

  // BR2.2 — an optional field is a string or absent.
  ...[
    'id',
    'issued_at',
    'signature',
    'scope',
    'refresh_token',
    'id_token',
    'sfdc_community_url',
    'sfdc_community_id',
  ].map((field) => badValue(field, 'a number', REJECTED_NUMBER)),
];

describe('parseTokenResponse: accepted responses (US1.1)', () => {
  // FR1.1, BR1.1 — AC1.1.1
  it('AC1.1.1: returns every documented field of a web-server response', () => {
    expect(parseTokenResponse({ input: responseWith(webServerTokenBody()) })).toEqual(
      webServerTokenBody()
    );
  });

  // BR2.2 — AC1.1.2
  it('AC1.1.2: accepts a JWT bearer response without issued_at and signature', () => {
    const token = parseTokenResponse({ input: responseWith(jwtTokenBody()) });

    expect(token).toEqual(jwtTokenBody());
    expect(token.issued_at).toBeUndefined();
    expect(token.signature).toBeUndefined();
  });

  // FR1.4, BR1.3 — AC1.1.3
  it('AC1.1.3: keeps an undocumented field unchanged, null included', () => {
    const limits = { daily: 15000 };
    const token = parseTokenResponse({
      input: webServerTokenBody({
        api_instance_url: 'https://api.salesforce.invalid',
        limits,
        x: null,
      }),
    });

    expect(token.api_instance_url).toBe('https://api.salesforce.invalid');
    expect(token.limits).toBe(limits);
    expect(token.x).toBeNull();
  });

  // FR1.2, BR1.1 — AC1.1.4
  it('AC1.1.4: gives the same result for a response and for its body', () => {
    const body = webServerTokenBody();
    expect(parseTokenResponse({ input: responseWith(body) })).toEqual(
      parseTokenResponse({ input: body })
    );
  });

  // BR1.1 — a body with its own access_token is the body, even with a `data` key.
  it('BR1.1: reads a body that happens to carry a data field as the body', () => {
    const body = webServerTokenBody({ data: 'undocumented' });
    expect(parseTokenResponse({ input: body })).toEqual(body);
  });

  // BR1.4, NFR9 — pure
  it('BR1.4: returns a new object and leaves the input untouched', () => {
    const body = Object.freeze(webServerTokenBody({ scope: null }));
    const token = parseTokenResponse({ input: body });

    expect(token).not.toBe(body);
    expect(body).toEqual(webServerTokenBody({ scope: null }));
  });

  // BR2.2
  it('BR2.2: drops an optional field that is null or undefined, and keeps an empty string', () => {
    const token = parseTokenResponse({
      input: webServerTokenBody({ scope: null, id: undefined, signature: '' }),
    });

    expect(token).not.toHaveProperty('scope');
    expect(token).not.toHaveProperty('id');
    expect(token.signature).toBe('');
  });

  // A JSON body can carry a "__proto__" key; it must stay data.
  it('BR2.1: does not read a required field through a __proto__ key', () => {
    const input = JSON.parse(
      '{"__proto__":{"access_token":"x"},"instance_url":"https://a.invalid","token_type":"Bearer"}'
    ) as unknown;
    expect(refusal({ input })).toMatchObject({ field: 'access_token' });
  });
});

describe('parseTokenResponse: refused responses (US1.2)', () => {
  // FR1.3, BR2.1, BR2.2, BR3.1, NFR2.2 — AC1.1.6, AC1.2.1, AC1.2.2
  it.each(REFUSALS)('AC1.2.1: refuses $title', ({ args, field, problem }) => {
    const error = refusal(...args);

    expect(error).toBeInstanceOf(TokenResponseError);
    expect(error).toBeInstanceOf(Error);
    expect(error).toMatchObject({
      name: 'TokenResponseError',
      field,
      message: `client-sf-oauth: token response field "${field}" ${problem}.`,
    });
  });

  // FR1.3, BR3.2, NFR2.1, NFR2.7 — AC1.2.3
  it.each(REFUSALS)('AC1.2.3: leaks nothing when it refuses $title', ({ args, rejected }) => {
    const error = refusal(...args);
    const rendered = serializeEveryWay(error);

    for (const needle of CREDENTIAL_NEEDLES) {
      expect(rendered).not.toContain(needle);
    }
    if (rejected !== undefined) {
      expect(rendered).not.toContain(rejected);
    }
    expect(error).not.toHaveProperty('cause');
  });

  // BR2.3
  it('BR2.3: reports the first bad field in the documented order', () => {
    const input = webServerTokenBody({ scope: 1, issued_at: 2, instance_url: 'nope' });
    expect(refusal({ input })).toMatchObject({ field: 'instance_url' });
    expect(refusal({ input: webServerTokenBody({ scope: 1, issued_at: 2 }) })).toMatchObject({
      field: 'issued_at',
    });
  });
});
