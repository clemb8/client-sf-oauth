import { beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('axios', () => ({ default: { post: vi.fn(), get: vi.fn() } }));

import axios from 'axios';
import { SF_PassConnect } from '../index';
import {
  CREDENTIAL_NEEDLES,
  VALID_PASS_PARAMETERS,
  axiosRejectionWithCredentials,
  serializeEveryWay,
} from './fixtures';

/**
 * The shared rejection for a request that never completed: no `response`, and
 * the transport `code` only when one is given. Credentials stay on `config`, so
 * the redaction assertions still mean something.
 */
function rejectionWithoutResponse(code?: string) {
  const { response: _response, code: _code, ...rejection } = axiosRejectionWithCredentials();
  return {
    ...rejection,
    message: `connect ${code ?? 'failed'} ${rejection.config.url}`,
    ...(code === undefined ? {} : { code }),
  };
}

async function captureThrown(): Promise<unknown> {
  const connection = new SF_PassConnect(VALID_PASS_PARAMETERS);
  return connection.requestAccessToken().then(
    () => {
      throw new Error('expected requestAccessToken to reject');
    },
    (error: unknown) => error
  );
}

describe('transport error redaction', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(axios.post).mockRejectedValue(axiosRejectionWithCredentials());
  });

  // FR7.1, NFR1 — must fail against the pre-fix code, which has no try/catch.
  it('rethrows without any credential material from the request', async () => {
    const thrown = await captureThrown();
    const rendered = serializeEveryWay(thrown);

    for (const needle of CREDENTIAL_NEEDLES) {
      expect(rendered).not.toContain(needle);
    }
    // The whole axios request envelope must be gone, not just the values.
    expect(rendered).not.toContain('Authorization');
    expect(rendered).not.toContain('grant_type=password');
    expect(thrown).not.toHaveProperty('config');
    expect(thrown).not.toHaveProperty('request');
  });

  // FR7.2 — the caller still gets what it needs to act.
  it('preserves the HTTP status and the Salesforce error description', async () => {
    const thrown = (await captureThrown()) as Error & {
      status?: number;
      error?: string;
      errorDescription?: string;
    };

    expect(thrown).toBeInstanceOf(Error);
    expect(thrown.status).toBe(400);
    expect(thrown.error).toBe('invalid_grant');
    expect(thrown.errorDescription).toBe('authentication failure');
    expect(thrown.message).toContain('400');
    expect(thrown.message).toContain('invalid_grant');
    expect(thrown.message).toContain('authentication failure');
  });

  // US12.1 AC12.1.6 — the shared fixture's overrides reach the same redaction path.
  it('keeps any status and error pair while redacting the body and Authorization header', async () => {
    vi.mocked(axios.post).mockRejectedValue(
      axiosRejectionWithCredentials({
        status: 401,
        error: 'invalid_client',
        errorDescription: 'invalid client credentials',
        data: `grant_type=authorization_code&client_secret=${VALID_PASS_PARAMETERS.clientSecret}`,
        authorization: `Basic ${VALID_PASS_PARAMETERS.clientSecret}`,
      })
    );

    const thrown = (await captureThrown()) as Error & {
      status?: number;
      error?: string;
      errorDescription?: string;
    };
    const rendered = serializeEveryWay(thrown);

    expect(thrown.status).toBe(401);
    expect(thrown.error).toBe('invalid_client');
    expect(thrown.errorDescription).toBe('invalid client credentials');
    for (const needle of CREDENTIAL_NEEDLES) {
      expect(rendered).not.toContain(needle);
    }
    expect(rendered).not.toContain('Basic');
    expect(rendered).not.toContain('grant_type=authorization_code');
  });

  // US12.1 AC12.1.2 (thin spot TD-26, src/errors.ts no-response branch), NFR2.2 — sad path.
  it('reports a request that got no response by its transport code only', async () => {
    vi.mocked(axios.post).mockRejectedValue(rejectionWithoutResponse('ECONNREFUSED'));

    const thrown = (await captureThrown()) as Error & Record<string, unknown>;
    const rendered = serializeEveryWay(thrown);

    expect(thrown.message).toBe(
      'client-sf-oauth: password grant token request failed before a response was received (ECONNREFUSED)'
    );
    expect(thrown.code).toBe('ECONNREFUSED');
    expect(thrown.status).toBeUndefined();
    expect(thrown.error).toBeUndefined();
    expect(thrown.errorDescription).toBeUndefined();
    for (const needle of CREDENTIAL_NEEDLES) {
      expect(rendered).not.toContain(needle);
    }
    // The transport message embeds the request URL; it must not surface.
    expect(rendered).not.toContain('login.salesforce.invalid');
    expect(thrown).not.toHaveProperty('config');
    expect(thrown).not.toHaveProperty('request');
  });

  // US12.1 AC12.1.2 (thin spot TD-26, src/errors.ts no-response branch), NFR2.2 — sad path.
  it('reports a request that got no response and no transport code without a suffix', async () => {
    vi.mocked(axios.post).mockRejectedValue(rejectionWithoutResponse());

    const thrown = (await captureThrown()) as Error & Record<string, unknown>;
    const rendered = serializeEveryWay(thrown);

    expect(thrown.message).toBe(
      'client-sf-oauth: password grant token request failed before a response was received'
    );
    expect(thrown.code).toBeUndefined();
    expect(thrown.status).toBeUndefined();
    for (const needle of CREDENTIAL_NEEDLES) {
      expect(rendered).not.toContain(needle);
    }
    expect(rendered).not.toContain('login.salesforce.invalid');
    expect(thrown).not.toHaveProperty('config');
    expect(thrown).not.toHaveProperty('request');
  });

  // FR2.2, BR4.2, NFR2.3 — AC2.1.2
  it('AC2.1.2: error_description is an own, enumerable copy of errorDescription', async () => {
    const thrown = (await captureThrown()) as Error & Record<string, unknown>;

    expect(thrown.error_description).toBe('authentication failure');
    expect(thrown.error_description).toBe(thrown.errorDescription);
    expect(Object.keys(thrown)).toContain('error_description');
    expect(JSON.parse(JSON.stringify(thrown))).toMatchObject({
      errorDescription: 'authentication failure',
      error_description: 'authentication failure',
    });
  });

  // FR2.3, BR4.4 — AC2.1.4
  it('AC2.1.4: keeps an OAuth error code it does not know as it is', async () => {
    vi.mocked(axios.post).mockRejectedValue(
      axiosRejectionWithCredentials({ error: 'app_not_found' })
    );

    expect(await captureThrown()).toMatchObject({ error: 'app_not_found', status: 400 });
  });

  // FR2.5, BR4.3 — AC2.1.5: both description names stay in step when there is no response.
  it('AC2.1.5: reports ECONNRESET with the code only, under both description names', async () => {
    vi.mocked(axios.post).mockRejectedValue(rejectionWithoutResponse('ECONNRESET'));
    const thrown = (await captureThrown()) as Error & Record<string, unknown>;

    expect(thrown.code).toBe('ECONNRESET');
    for (const absent of ['status', 'error', 'errorDescription', 'error_description']) {
      expect(thrown, absent).toHaveProperty(absent, undefined);
    }
  });

  // BR4.3, NFR2.3 — AC2.1.3: the alias opens no path back to the request.
  it('AC2.1.3: carries exactly the redacted properties, with no response and no cause', async () => {
    const thrown = (await captureThrown()) as Error;

    expect(Object.keys(thrown).sort()).toEqual([
      'code',
      'error',
      'errorDescription',
      'error_description',
      'name',
      'status',
    ]);
    for (const absent of ['config', 'request', 'response', 'cause']) {
      expect(thrown).not.toHaveProperty(absent);
    }
  });
});
