# Contributing

Thanks for helping. This is a small library with one job — obtaining a
Salesforce access token — and a strong bias towards not exposing the
credentials it handles. Changes that keep that property are welcome.

## Prerequisites

- Node.js **20 or newer** and npm 10 (the package declares `engines.node >=20`).
- A Salesforce Developer Edition org only if you want to run the end-to-end
  suite; the unit suite needs no org, no network, and no credentials.

## Set up

```bash
git clone https://github.com/clemb8/client-sf-oauth.git
cd client-sf-oauth
npm ci
```

`npm ci` (and any `npm install`) runs the `prepare` script, which builds
`dist/` with `tsc`. That is expected: `dist/` is gitignored and rebuilt on
every install, pack, and publish.

## Everyday commands

| Command | What it does |
|---|---|
| `npm run check` | The whole pre-merge checklist in one read-only command: `format:check`, `lint`, `tsc --noEmit`, `typecheck:test`, `typecheck:e2e`, then `npm test`. Stops at the first failure |
| `npm test` | Unit suite (Vitest) with v8 coverage. Offline, no credentials. Fails when line coverage of `src/` drops below the 80 % floor. Must stay green |
| `npm run lint` | ESLint over `src/` (flat config, typescript-eslint). Also runs as `prebuild` |
| `npx tsc --noEmit` | Type-check the library without emitting |
| `npm run typecheck:test` | Type-check the unit suite (`src/__tests__/tsconfig.json`, no emit) |
| `npm run typecheck:e2e` | Type-check the end-to-end suite (`e2e/tsconfig.json`) |
| `npm run format` | Rewrite `src/` with Prettier (`.prettierrc`). Run by hand only |
| `npm run format:check` | Check that `src/` is Prettier-formatted, without writing |
| `npm run build` | Compile `src/` to `dist/` (runs lint first) |
| `npm run test:e2e` | End-to-end suite against a real org — see below |

Before opening a pull request, `npm run check` passes.

Formatting and linting are explicit commands: no npm lifecycle script and no
git hook runs Prettier or `eslint --fix`, and
`src/__tests__/package-metadata.test.ts` fails if one does. The one-time
Prettier reformat of `src/` is listed in `.git-blame-ignore-revs`; GitHub's
blame view skips it automatically, and a local checkout does after
`git config blame.ignoreRevsFile .git-blame-ignore-revs`.

## Tests

- Unit tests live in `src/__tests__/` and are excluded from the build and the
  tarball. Every fix that touches credential handling should carry a test that
  fails against the previous behaviour.
- A redaction test builds its rejection with `axiosRejectionWithCredentials()`
  and renders the thrown value with `serializeEveryWay()`, both from
  `src/__tests__/fixtures.ts`, then asserts that no `CREDENTIAL_NEEDLES` value
  survives. Reuse them rather than copying them.
- Documentation samples are tested too: `src/__tests__/docs-samples.test.ts`
  type-checks every fenced `ts` block in `README.md`, `llms.txt`, and
  `AGENTS.md` against `src/index.ts`, and
  `src/__tests__/package-metadata.test.ts` checks the package metadata and the
  documentation files. Keep samples complete (imports included) and free of
  real hostnames other than Salesforce's login hosts.
- The projects under `examples/` are tested the same way:
  `src/__tests__/examples.test.ts` compiles them against `src/index.ts` and
  fails when one passes a token, a response or an error object to the console.
- The end-to-end suite talks to a real Salesforce org and needs the variables
  listed in `.env.example`. Setup for each flow, what each suite proves, and
  why the web server flow cannot be fully automated are all in
  [`e2e/README.md`](e2e/README.md). Suites whose variables are absent skip
  themselves by name; nothing fails because you have not configured a flow.

## Rules for credentials

- Never commit a key, a secret, or a `.env` file. `*.pem`, `*.key`, and
  `.env*` are ignored by git and by npm packing; treat that as a safety net,
  not a boundary.
- Never log a caught error object in library code, tests, examples, or docs.
  Log `error.message`.
- Any change to what a thrown error carries, what goes into a URL, or how
  input is validated is a security change: say so in the pull request.

## Releasing (maintainer)

1. **Before** bumping, prepare the release in one pull request, and run
   `npm run check` on it before merging:
   - `CHANGELOG.md`: add the entry for the new version, or replace its
     `### Unreleased` heading, as `### vX.Y.Z (YYYY/MM/DD)`. The tests read the
     version from that heading. Nothing regenerates the file.
   - `examples/`: raise the `client-sf-oauth` minimum in the three
     `package.json` files to that version, because the examples use what it adds.
   - `SECURITY.md`: for a new minor or major version, add its line to the
     supported versions.
   - `ROADMAP.md`: replace "the release after" the previous version with the
     new version.
2. Merge the pull request.
3. `npm version patch` (or `minor` / `major`). The project `.npmrc` makes the
   commit subject `chore: release <version>`, and the `postversion` script
   prints the push instructions.
4. `npm pack --dry-run` and confirm the file list is `dist/`, `README.md`,
   `CHANGELOG.md`, `License.txt`, `llms.txt`, `AGENTS.md`, `SECURITY.md`,
   `CONTRIBUTING.md`, and `package.json` — nothing from `src/`, `e2e/`,
   `examples/`, `ROADMAP.md`, or any `.env*`, `*.pem`, `*.key` file.
5. `git push && git push --tags`, then `npm publish`.
6. Once the version is on npm, run `npm install` in each example to refresh
   its lockfile, and merge that as a follow-up change.

Publishing is a deliberate, irreversible act: a published version cannot be
recalled, only deprecated.
