import {
  InvalidParameterError,
  OAuthError,
  RefreshTokenParameters,
  SF_RefreshTokenConnect,
  TokenResponseError,
  parseTokenResponse
} from 'client-sf-oauth';

// If your app rotates refresh tokens, each run uses up the one you pass and this
// script does not save the new one. Your own code must save it.
async function refreshConnect() {

  const parameters: RefreshTokenParameters = {
    clientId: process.env.clientId!,
    clientSecret: process.env.secret!,
    host: process.env.host!
  };
  try {
    const connection = new SF_RefreshTokenConnect(parameters);
    const result = await connection.requestAccessToken(process.env.refreshToken!);
    const token = parseTokenResponse({ input: result });
    // Never log `token` or `result` themselves: both hold the access token.
    console.log('Token received for', token.instance_url);
    if (token.refresh_token !== undefined) {
      // The app rotates refresh tokens. Save the new one where you keep the
      // old one: the old one no longer works.
      console.log('A new refresh token was issued.');
    }
  } catch (error) {
    // Never log the error object itself. The library redacts what it
    // throws, so its message is safe to print.
    if (error instanceof InvalidParameterError) {
      console.error(`Check the "${error.field}" setting:`, error.message);
    } else if (error instanceof OAuthError || error instanceof TokenResponseError) {
      console.error('Refresh failed:', error.message);
    } else {
      console.error('Refresh failed: unexpected error.');
    }
  }
}

refreshConnect();
