import { JWTParameters } from './interfaces/JWTParameters';
import { PassParameters } from './interfaces/PassParameters';
import { WebAppParameters } from './interfaces/WebAppParameters';
import { WebAuthCodeParameters } from './interfaces/WebAuthCodeParameters';

export { JWTParameters, PassParameters, WebAppParameters, WebAuthCodeParameters };

export { default as SF_JWTConnect } from './JWT';
export { default as SF_PassConnect } from './UsernamePassword';
export { default as SF_WebAppConnect } from './WebApp';

export type { RefreshTokenParameters } from './interfaces/RefreshTokenParameters';
export type { ClientCredentialsParameters } from './interfaces/ClientCredentialsParameters';
export { default as SF_RefreshTokenConnect } from './RefreshToken';
export { default as SF_ClientCredentialsConnect } from './ClientCredentials';

export type { TokenResponse } from './interfaces/TokenResponse';
export { parseTokenResponse, TokenResponseError } from './token';

export type { OAuthErrorCode } from './errors';
export { OAuthRequestError, OAuthRequestError as OAuthError } from './errors';
export { InvalidParameterError } from './validation';
