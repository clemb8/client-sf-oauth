/**
 * The error classes and response types as a consumer imports them (US2.1,
 * US2.2). The compile-time half (`expectTypeOf`, `@ts-expect-error`) is checked
 * by `npm run typecheck:test`; the runtime half by the unit suite.
 */
import { beforeEach, describe, expect, expectTypeOf, it, vi } from 'vitest';

vi.mock('axios', () => ({ default: { post: vi.fn(), get: vi.fn() } }));

import axios from 'axios';
import {
  InvalidParameterError,
  OAuthError,
  OAuthErrorCode,
  OAuthRequestError,
  SF_PassConnect,
  TokenResponse,
  TokenResponseError,
  parseTokenResponse,
} from '../index';
import {
  HOSTILE_VALUE,
  VALID_PASS_PARAMETERS,
  axiosRejectionWithCredentials,
  serializeEveryWay,
  webServerTokenBody,
} from './fixtures';

/** What `action` throws or rejects with, as `unknown`, the way a `catch` sees it. */
async function caught(action: () => unknown): Promise<unknown> {
  try {
    await action();
  } catch (error) {
    return error;
  }
  throw new Error('expected the action to fail');
}

const failedLogin = () =>
  caught(() => new SF_PassConnect(VALID_PASS_PARAMETERS).requestAccessToken());

describe('typed public surface', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(axios.post).mockRejectedValue(axiosRejectionWithCredentials());
  });

  // FR2.1, BR4.1 — AC2.1.1
  it('AC2.1.1: exports one transport error class under two names', async () => {
    const error = await failedLogin();

    expect(OAuthError).toBe(OAuthRequestError);
    expect(error).toBeInstanceOf(OAuthError);
    expect(error).toBeInstanceOf(OAuthRequestError);
    expect((error as OAuthError).name).toBe('OAuthRequestError');
  });

  // FR2.2, BR4.2 — AC2.1.2
  it('AC2.1.2: types error_description as a read-only string', () => {
    expectTypeOf<OAuthError['error_description']>().toEqualTypeOf<string | undefined>();
    // Compiled, never called: the assignment must stay a type error.
    const _assign = (error: OAuthError): void => {
      // @ts-expect-error -- error_description is read-only.
      error.error_description = 'changed';
    };
  });

  // FR2.3, BR4.4, NFR4.1 — AC2.1.4
  it('AC2.1.4: types error as the known codes plus any string, not as plain string', () => {
    // Not through NonNullable: its `& {}` would itself collapse the union to string.
    type ErrorField = OAuthError['error'];

    expectTypeOf<OAuthErrorCode>().toExtend<ErrorField>();
    expectTypeOf<string>().toExtend<ErrorField>();
    expectTypeOf<ErrorField>().not.toEqualTypeOf<string | undefined>();
    expectTypeOf<'app_not_found'>().not.toExtend<OAuthErrorCode>();
  });

  // FR2.4, BR4.5 — AC2.2.1, AC2.2.2
  it('AC2.2.1: a constructor throws the exported InvalidParameterError without the value', async () => {
    const error = await caught(
      () => new SF_PassConnect({ ...VALID_PASS_PARAMETERS, host: HOSTILE_VALUE })
    );

    expect(error).toBeInstanceOf(InvalidParameterError);
    expect((error as InvalidParameterError).field).toBe('host');
    expect(serializeEveryWay(error)).not.toContain(HOSTILE_VALUE);
  });

  // FR1.1, FR1.4, BR1.3
  it('AC1.1.1: types the documented fields, and a mistyped name as unknown', () => {
    expectTypeOf<TokenResponse['access_token']>().toEqualTypeOf<string>();
    expectTypeOf<TokenResponse['refresh_token']>().toEqualTypeOf<string | undefined>();
    expectTypeOf<TokenResponse['acces_token']>().toEqualTypeOf<unknown>();
    expectTypeOf(parseTokenResponse).returns.toEqualTypeOf<TokenResponse>();
  });

  // FR2.6, BR3.1, BR6.1 — AC2.3.3: the classes are independent; the 0.7 prefix check still works.
  it('AC2.3.3: tells the three classes apart, and keeps the message prefix on each', async () => {
    const thrown = [
      { type: OAuthError, error: await failedLogin() },
      {
        type: InvalidParameterError,
        error: await caught(() => new SF_PassConnect({ ...VALID_PASS_PARAMETERS, host: '' })),
      },
      {
        type: TokenResponseError,
        error: await caught(() =>
          parseTokenResponse({ input: webServerTokenBody({ instance_url: null }) })
        ),
      },
    ];

    for (const { type, error } of thrown) {
      const matches = thrown.map((other) => other.type).filter((other) => error instanceof other);
      expect(matches).toEqual([type]);
      expect((error as Error).message.startsWith('client-sf-oauth:')).toBe(true);
    }
  });
});
