import {
  InvalidParameterError,
  JWTParameters,
  OAuthError,
  SF_JWTConnect,
  TokenResponseError,
  parseTokenResponse
} from 'client-sf-oauth';

async function JWTConnect() {

  const JWTParameters: JWTParameters = {
    secret: process.env.privateKeyPath ?? './key.pem',
    clientId: process.env.clientId!,
    username: process.env.username!
  };
  try {
    const connection = new SF_JWTConnect(JWTParameters);
    const result = await connection.createJWTAndGetAccessToken(process.env.privateKeyPassphrase);
    const token = parseTokenResponse({ input: result });
    // Never log `token` or `result` themselves: both hold the access token.
    console.log('Token received for', token.instance_url);
  } catch (error) {
    // Never log the error object itself. The library redacts what it
    // throws, so its message is safe to print.
    if (error instanceof InvalidParameterError) {
      console.error(`Check the "${error.field}" setting:`, error.message);
    } else if (error instanceof OAuthError || error instanceof TokenResponseError) {
      console.error('JWT connect failed:', error.message);
    } else if (error instanceof Error) {
      // A bad key or passphrase is a plain Error from the signing library.
      console.error('Could not sign the JWT:', error.message);
    }
  }
}

JWTConnect();
