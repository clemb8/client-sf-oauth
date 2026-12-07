/**
 * Type-level contract for `clientAuth` and the optional client secret.
 *
 * The compile-time half is checked by `npm run typecheck:test`: every
 * `@ts-expect-error` below must still be an error, and every construction
 * without one must compile. The runtime half pins what the same inputs do when
 * a JavaScript caller (no type checker) passes them anyway.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('axios', () => ({ default: { post: vi.fn(), get: vi.fn() } }));

import { SF_JWTConnect, SF_PassConnect, SF_WebAppConnect } from '../index';
import { VALID_JWT_PARAMETERS, VALID_PASS_PARAMETERS, VALID_WEBAPP_PARAMETERS } from './fixtures';

const PUBLIC_CLIENT = {
  clientId: VALID_WEBAPP_PARAMETERS.clientId,
  host: VALID_WEBAPP_PARAMETERS.host,
  redirectURI: VALID_WEBAPP_PARAMETERS.redirectURI,
};

/** The field an `InvalidParameterError` names, or `undefined` when nothing was thrown. */
function thrownField(action: () => unknown): string | undefined {
  try {
    action();
  } catch (error) {
    return (error as { field?: string }).field;
  }
  return undefined;
}

describe('clientAuth and clientSecret types', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  // FR4.1, BR3.2 — AC4.1.1: the secret is optional on the web-server flow.
  it('AC4.1.1: constructs SF_WebAppConnect without a clientSecret', () => {
    expect(thrownField(() => new SF_WebAppConnect({ ...PUBLIC_CLIENT }))).toBeUndefined();
  });

  // FR3.1, BR3.6 — AC3.2.4: the union is exactly 'post' | 'basic'.
  it("AC3.2.4: accepts clientAuth 'post' and 'basic' on SF_WebAppConnect", () => {
    expect(
      thrownField(() => new SF_WebAppConnect({ ...VALID_WEBAPP_PARAMETERS, clientAuth: 'post' }))
    ).toBeUndefined();
    expect(
      thrownField(() => new SF_WebAppConnect({ ...VALID_WEBAPP_PARAMETERS, clientAuth: 'basic' }))
    ).toBeUndefined();
  });

  // FR3.6, BR3.6 — AC3.2.4: private_key_jwt is deliberately not supported.
  it("AC3.2.4: rejects clientAuth 'private_key_jwt' at compile time and at run time", () => {
    const field = thrownField(
      () =>
        new SF_WebAppConnect({
          ...VALID_WEBAPP_PARAMETERS,
          // @ts-expect-error -- 'private_key_jwt' is not a ClientAuth value.
          clientAuth: 'private_key_jwt',
        })
    );
    expect(field).toBe('clientAuth');
  });

  // BR3.5 — AC3.2.3: the password and JWT flows get no clientAuth option.
  it('AC3.2.3: offers no clientAuth on SF_PassConnect or SF_JWTConnect', () => {
    expect(
      thrownField(
        () =>
          new SF_PassConnect({
            ...VALID_PASS_PARAMETERS,
            // @ts-expect-error -- the password flow has no clientAuth option.
            clientAuth: 'basic',
          })
      )
    ).toBeUndefined();
    expect(
      thrownField(
        () =>
          new SF_JWTConnect({
            ...VALID_JWT_PARAMETERS,
            // @ts-expect-error -- the JWT flow has no clientAuth option.
            clientAuth: 'basic',
          })
      )
    ).toBeUndefined();
  });

  // BR3.5 — AC4.1.4: the password flow still requires its secret.
  it('AC4.1.4: still requires clientSecret on SF_PassConnect', () => {
    const { clientSecret: _omitted, ...withoutSecret } = VALID_PASS_PARAMETERS;
    // @ts-expect-error -- PassParameters.clientSecret stays required.
    expect(thrownField(() => new SF_PassConnect(withoutSecret))).toBe('clientSecret');
  });
});
