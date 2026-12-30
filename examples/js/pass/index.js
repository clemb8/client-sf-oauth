const {
    InvalidParameterError,
    OAuthError,
    SF_PassConnect,
    TokenResponseError,
    parseTokenResponse
} = require('client-sf-oauth');


async function getAccessToken() {

    const parameters = {
        clientId: process.env.clientId,
        clientSecret: process.env.clientSecret,
        username: process.env.username,
        password: process.env.password,
        usertoken: process.env.usertoken,
        host: process.env.host
    };

    try {
        const connection = new SF_PassConnect(parameters);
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

getAccessToken();
