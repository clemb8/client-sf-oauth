# JWT, client credentials, refresh token and username/password examples

These TypeScript scripts demonstrate **`SF_JWTConnect`** (the JWT bearer flow,
`exampleJWT.ts`), **`SF_ClientCredentialsConnect`** (client credentials,
`exampleClientCredentials.ts`), **`SF_RefreshTokenConnect`** (refresh token,
`exampleRefresh.ts`) and the deprecated **`SF_PassConnect`** (the
username-password flow, `examplePass.ts`). Flow selection and the full API
reference are in the root [README](../../README.md#which-flow).

No example ships credentials, and **no key material is committed to this
repository** — `*.pem` is gitignored. Generate your own pair before running
`exampleJWT.ts`; the other scripts need no key.

## Generate a key pair

```bash
openssl req -x509 -sha256 -nodes -days 365 \
  -newkey rsa:4096 -keyout key.pem -out cert.pem \
  -subj "/CN=client-sf-oauth-example"
```

Upload `cert.pem` to your Salesforce Connected App ("Use digital signatures").
Keep `key.pem` local.

To protect the key with a passphrase, drop `-nodes` and set
`privateKeyPassphrase` below to the passphrase you chose.

## Environment variables

| Variable | Used by | Description |
|---|---|---|
| `clientId` | all | Consumer key of the External Client App (or Connected App) |
| `username` | `exampleJWT.ts`, `examplePass.ts` | Salesforce username |
| `privateKeyPath` | `exampleJWT.ts` | Path to your private key (default `./key.pem`) |
| `privateKeyPassphrase` | `exampleJWT.ts` | Passphrase, only if the key is encrypted |
| `secret` | all but `exampleJWT.ts` | Consumer secret |
| `refreshToken` | `exampleRefresh.ts` | Refresh token from an earlier browser login. If the app rotates refresh tokens, one run uses it up |
| `password` | `examplePass.ts` | Salesforce password |
| `usertoken` | `examplePass.ts` | Salesforce security token (empty if your IP is allowlisted) |
| `host` | all but `exampleJWT.ts` | Login host, e.g. `https://login.salesforce.com` — must be `https:`. For `exampleClientCredentials.ts`, the org's My Domain URL |

## Run

```bash
npm install
npx tsc
node dist/exampleJWT.js     # or dist/exampleClientCredentials.js, dist/exampleRefresh.js, dist/examplePass.js
```
