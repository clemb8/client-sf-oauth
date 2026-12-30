/**
 * Client-credentials flow, against a real Salesforce org.
 *
 * Requires an External Client App (or Connected App) with the flow enabled and
 * a "run as" user set. See e2e/README.md for the org-side setup.
 */

import { afterAll, describe, expect, it } from 'vitest';
import { SF_ClientCredentialsConnect } from '../src/index';
import { env, hasEnv, skipReason } from './helpers/env';
import { expectRedactedOAuthError, expectTokenResponse, serializeEveryWay } from './helpers/assertions';
import { fetchUserInfo, revokeToken } from './helpers/salesforce';

const run = hasEnv('clientCredentials');

describe.skipIf(!run)(
  `Client credentials flow [${run ? 'live' : skipReason('clientCredentials')}]`,
  () => {
    const minted: Array<{ instanceUrl: string; token: string }> = [];

    afterAll(async () => {
      await Promise.all(minted.map(({ instanceUrl, token }) => revokeToken(instanceUrl, token)));
    });

    function connect(clientAuth: 'post' | 'basic', clientSecret = env('SF_CC_CLIENT_SECRET')) {
      return new SF_ClientCredentialsConnect({
        clientId: env('SF_CC_CLIENT_ID'),
        clientSecret,
        host: env('SF_CC_HOST'),
        clientAuth,
      });
    }

    // FR8.3 — AC8.1.5 ('post'), AC8.1.7 ('basic')
    it.each(['post', 'basic'] as const)(
      "obtains a token Salesforce accepts, with clientAuth '%s'",
      async (clientAuth) => {
        const response = await connect(clientAuth).requestAccessToken();

        expect(response.status).toBe(200);
        const { access_token, instance_url } = expectTokenResponse(response.data);
        minted.push({ instanceUrl: instance_url, token: access_token });

        const userInfo = await fetchUserInfo(instance_url, access_token);
        expect(userInfo.user_id, 'userinfo must identify the run-as user').toBeTruthy();
      },
    );

    it.each(['post', 'basic'] as const)(
      "rejects a wrong secret with a redacted error, with clientAuth '%s'",
      async (clientAuth) => {
        const wrongSecret = 'definitely-not-the-secret';
        const thrown = await connect(clientAuth, wrongSecret)
          .requestAccessToken()
          .catch((error: unknown) => error);

        const redacted = expectRedactedOAuthError(thrown);
        expect(['invalid_client', 'invalid_client_id', 'invalid_grant']).toContain(redacted.error);

        // The leak check above knows only the values in `.env`; this secret is not one.
        const basic = Buffer.from(`${env('SF_CC_CLIENT_ID')}:${wrongSecret}`).toString('base64');
        const rendered = serializeEveryWay(thrown);
        expect(rendered).not.toContain(wrongSecret);
        expect(rendered).not.toContain(basic);
      },
    );
  },
);
