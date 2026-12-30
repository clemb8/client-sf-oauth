import {
  ClientCredentialsParameters,
  InvalidParameterError,
  OAuthError,
  SF_ClientCredentialsConnect,
  TokenResponseError,
  parseTokenResponse
} from 'client-sf-oauth';

async function clientCredentialsConnect() {

  const parameters: ClientCredentialsParameters = {
    clientId: process.env.clientId!,
    clientSecret: process.env.secret!,
    // The org's My Domain URL: Salesforce refuses this grant on login.salesforce.com.
    host: process.env.host!
  };
  try {
    const connection = new SF_ClientCredentialsConnect(parameters);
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
      console.error('Client credentials connect failed:', error.message);
    } else {
      console.error('Client credentials connect failed: unexpected error.');
    }
  }
}

clientCredentialsConnect();
