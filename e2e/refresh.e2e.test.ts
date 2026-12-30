/**
 * Refresh-token flow, against a real Salesforce org.
 *
 * Only a browser login can issue a refresh token, so the round trip is opt-in:
 * paste one into `SF_WEB_REFRESH_TOKEN` and it unskips. See e2e/README.md. The
 * rejection case needs no refresh token and runs with the web-server variables.
 */

import { describe, expect, it } from 'vitest';
import { SF_RefreshTokenConnect, SF_WebAppConnect } from '../src/index';
import { env, hasEnv, optionalEnv, skipReason } from './helpers/env';
import { expectRedactedOAuthError, expectTokenResponse, serializeEveryWay } from './helpers/assertions';
import { fetchUserInfo, revokeToken } from './helpers/salesforce';

const webSecret = optionalEnv('SF_WEB_CLIENT_SECRET');

function client() {
  return {
    clientId: env('SF_WEB_CLIENT_ID'),
    clientSecret: webSecret,
    host: env('SF_WEB_HOST'),
  };
}

const canReject = hasEnv('webapp');

describe.skipIf(!canReject)(
  `Refresh token flow, rejection [${canReject ? 'live' : skipReason('webapp')}]`,
  () => {
    // AC7.1.6 — sad path
    it('rejects a refresh token Salesforce never issued with a redacted error', async () => {
      const invalid = 'deliberately-invalid-refresh-token';
      const thrown = await new SF_RefreshTokenConnect(client())
        .requestAccessToken(invalid)
        .catch((error: unknown) => error);

      const redacted = expectRedactedOAuthError(thrown);
      // Verified live: Salesforce answers `unknown_error` to a token it never issued,
      // whether or not the secret is right. So this case proves redaction, not that
      // a valid refresh token would work. `invalid_grant` is the documented code.
      const accepted = ['unknown_error', 'invalid_grant'];
      // Without a secret, an app that requires one may answer `invalid_client`.
      if (webSecret === undefined) {
        accepted.push('invalid_client');
      }
      expect(accepted).toContain(redacted.error);
      // The leak check above knows only the values in `.env`; this token is not one.
      expect(serializeEveryWay(thrown)).not.toContain(invalid);
    });
  },
);

const canRefresh = hasEnv('refresh');

describe.skipIf(!canRefresh)(
  `Refresh token flow, round trip [${canRefresh ? 'live' : skipReason('refresh')}]`,
  () => {
    // FR7.4 — AC7.1.6, AC7.2.1
    it('refreshes through both classes and gets tokens Salesforce accepts [manual: SF_WEB_REFRESH_TOKEN]', async () => {
      const supplied = env('SF_WEB_REFRESH_TOKEN');
      const minted: Array<{ instanceUrl: string; token: string }> = [];

      const verify = async (data: unknown) => {
        const { access_token, instance_url } = expectTokenResponse(data);
        minted.push({ instanceUrl: instance_url, token: access_token });
        // Rotation replaced the supplied refresh token: revoke the new one too.
        const { refresh_token } = data as { refresh_token?: string };
        if (refresh_token !== undefined) {
          minted.push({ instanceUrl: instance_url, token: refresh_token });
        }
        expect(data, 'Salesforce sends no expires_in').not.toHaveProperty('expires_in');
        expect((await fetchUserInfo(instance_url, access_token)).user_id).toBeTruthy();
      };

      try {
        const first = await new SF_RefreshTokenConnect(client()).requestAccessToken(supplied);
        await verify(first.data);

        // With rotation on, the first call has invalidated the supplied token.
        const rotated = (first.data as { refresh_token?: string }).refresh_token;
        const second = await new SF_WebAppConnect({
          ...client(),
          redirectURI: env('SF_WEB_REDIRECT_URI'),
          // The first call used 'post', so one run covers both placements.
          clientAuth: webSecret === undefined ? 'post' : 'basic',
        }).refresh(rotated ?? supplied);
        await verify(second.data);
      } finally {
        await Promise.all(minted.map(({ instanceUrl, token }) => revokeToken(instanceUrl, token)));
      }
    });
  },
);
