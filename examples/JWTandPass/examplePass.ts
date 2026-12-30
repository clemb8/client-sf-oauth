import {
  InvalidParameterError,
  OAuthError,
  PassParameters,
  SF_PassConnect,
  TokenResponseError,
  parseTokenResponse
} from 'client-sf-oauth';

async function PassConnect() {

  const PassParameters: PassParameters = {
    clientId: process.env.clientId!,
    clientSecret: process.env.secret!,
    username: process.env.username!,
    password: process.env.password!,
    usertoken: process.env.usertoken!,
    host: process.env.host!
  };
  try {
    const connection = new SF_PassConnect(PassParameters);
    const result = await connection.requestAccessToken();
    const token = parseTokenResponse({ input: result });
    // Never log `token` or `result` themselves: both hold the access token.
    console.log('Token received for', token.instance_url);
  } catch (error) {
    // Never log the error object itself. The library redacts what it
    // throws, so its message is safe to print.
    if (error instanceof InvalidParameterError) {
      console.error(`Check the "${error.field}" setting:`, error.message);
    } else if (error instanceof OAuthError || error instanceof TokenResponseError) {
      console.error('Password connect failed:', error.message);
    } else {
      console.error('Password connect failed: unexpected error.');
    }
  }
}

PassConnect();