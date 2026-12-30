/**
 * Package metadata and documentation guards for the 0.7.1 discoverability
 * release. Every test reads a real repository file; nothing is mocked and no
 * network is used. Requirement IDs refer to the npm-metadata-audit
 * requirements document, except in the "test foundation" block, whose IDs are
 * the oauth-foundation stories (US12.1, US11.3).
 */

import { spawnSync } from 'node:child_process';
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import ts from 'typescript';
import { describe, expect, it } from 'vitest';

const ROOT = path.resolve(__dirname, '../..');

/** The names `src/index.ts` exports, types included. */
const ENTRY_POINT_EXPORTS = [
  'SF_JWTConnect',
  'SF_PassConnect',
  'SF_WebAppConnect',
  'SF_RefreshTokenConnect',
  'SF_ClientCredentialsConnect',
  'JWTParameters',
  'PassParameters',
  'WebAppParameters',
  'WebAuthCodeParameters',
  'RefreshTokenParameters',
  'ClientCredentialsParameters',
  'parseTokenResponse',
  'TokenResponse',
  'TokenResponseError',
  'OAuthError',
  'OAuthRequestError',
  'OAuthErrorCode',
  'InvalidParameterError',
];

/** FR1.2 / NFR5: the mechanisms every description surface must name. */
const DESCRIPTION_TERMS = ['Salesforce', 'OAuth', 'JWT', 'PKCE', 'TypeScript'];

/** FR1.3: the minimum keyword set. */
const REQUIRED_KEYWORDS = [
  'salesforce',
  'salesforce-api',
  'oauth',
  'oauth2',
  'jwt',
  'jwt-bearer',
  'pkce',
  'authorization-code',
  'connected-app',
  'access-token',
  'sfdc',
  'typescript',
  'nodejs',
];

const REPOSITORY_URL = 'https://github.com/clemb8/client-sf-oauth';

function read(relativePath: string): string {
  return readFileSync(path.join(ROOT, relativePath), 'utf8');
}

interface PackageManifest {
  name?: string;
  version?: string;
  description?: string;
  keywords?: string[];
  homepage?: string;
  bugs?: { url?: string };
  repository?: { type?: string; url?: string };
  license?: string;
  main?: string;
  types?: string;
  sideEffects?: boolean;
  engines?: { node?: string };
  exports?: unknown;
  module?: unknown;
  type?: unknown;
  files?: unknown;
  scripts?: Record<string, string>;
  dependencies?: Record<string, string>;
  devDependencies?: Record<string, string>;
  husky?: unknown;
  'lint-staged'?: unknown;
  'simple-git-hooks'?: unknown;
}

function readManifest(): PackageManifest {
  return JSON.parse(read('package.json')) as PackageManifest;
}

/** GitHub's heading-anchor rule: lower-case, drop punctuation, spaces to hyphens. */
function anchorFor(heading: string): string {
  return heading
    .toLowerCase()
    .replace(/[^\w\- ]/g, '')
    .replace(/ /g, '-');
}

/** One `### vX.Y.Z` entry of `CHANGELOG.md`: its version and its text up to the next entry. */
interface ReleaseEntry {
  version: string;
  major: number;
  minor: number;
  text: string;
}

/** A release heading, `### v0.7.1 (2026/09/11)`; the date and anything after it are ignored. */
const RELEASE_HEADING = /^### v(\d+)\.(\d+)\.(\d+)\b/gm;

/** The suite-size sentence a release entry may carry, in the form the 0.7.1 entry set. */
const SUITE_SIZE_SENTENCE = /grows from \d+ to (\d+) tests/;

/** Every release entry of `CHANGELOG.md`, in file order (newest first). */
function releaseEntries(): ReleaseEntry[] {
  const changelog = read('CHANGELOG.md');
  const headings = [...changelog.matchAll(RELEASE_HEADING)];
  return headings.map((heading, position) => ({
    version: `${heading[1]}.${heading[2]}.${heading[3]}`,
    major: Number(heading[1]),
    minor: Number(heading[2]),
    text: changelog.slice(heading.index, headings[position + 1]?.index ?? changelog.length),
  }));
}

/**
 * The topmost release entry of `CHANGELOG.md`. A guard that describes "the
 * current release" reads this entry instead of pinning a version literal or a
 * live repository count, so every future release is checked against its own
 * entry (project.md § Forbidden; US12.1 AC12.1.1).
 */
function topReleaseEntry(): ReleaseEntry {
  const [top] = releaseEntries();
  if (top === undefined) {
    throw new Error('CHANGELOG.md must carry at least one "### vX.Y.Z" release entry');
  }
  return top;
}

/** The release entry for one past version, for guards that pin that release's own text. */
function releaseEntry(version: string): ReleaseEntry | undefined {
  return releaseEntries().find((entry) => entry.version === version);
}

/** The numeric `[major, minor, patch]` of a version; a pre-release tag is ignored. */
function versionParts(version: string): number[] {
  const match = /^(\d+)\.(\d+)\.(\d+)/.exec(version);
  if (match === null) {
    throw new Error(`"${version}" is not a major.minor.patch version`);
  }
  return match.slice(1).map(Number);
}

/** Compare two versions: negative when `left` is older, zero when equal, positive when newer. */
function compareVersions(left: string, right: string): number {
  const [a, b] = [versionParts(left), versionParts(right)];
  return a[0] - b[0] || a[1] - b[1] || a[2] - b[2];
}

/** Count `it(` cases the way the requirement specifies: `^\s*it(` per line. */
function countUnitTests(): number {
  const testsDir = path.join(ROOT, 'src/__tests__');
  return readdirSync(testsDir)
    .filter((name) => name.endsWith('.ts'))
    .map((name) => readFileSync(path.join(testsDir, name), 'utf8'))
    .reduce((total, source) => total + (source.match(/^\s*it\(/gm) ?? []).length, 0);
}

describe('package.json metadata (FR1)', () => {
  it('FR1.1–FR1.8: declares license, description, keywords, links, types, engines, sideEffects, repository', () => {
    const pkg = readManifest();

    expect(pkg.license).toBe('MIT');
    for (const term of DESCRIPTION_TERMS) {
      expect(pkg.description, `description must name ${term}`).toContain(term);
    }

    expect(pkg.keywords).toBeDefined();
    for (const keyword of REQUIRED_KEYWORDS) {
      expect(pkg.keywords, `keywords must include ${keyword}`).toContain(keyword);
    }
    for (const keyword of pkg.keywords ?? []) {
      expect(keyword, 'keywords must be lower-case').toBe(keyword.toLowerCase());
    }

    expect(pkg.homepage).toBe(`${REPOSITORY_URL}#readme`);
    expect(pkg.bugs?.url).toBe(`${REPOSITORY_URL}/issues`);
    expect(pkg.types).toBe('./dist/index.d.ts');
    expect(pkg.engines?.node).toBe('>=20');
    expect(pkg.sideEffects).toBe(false);
    expect(pkg.repository?.url).toBe(`git+${REPOSITORY_URL}.git`);
    expect(pkg.main).toBe('dist/index.js');
  });

  it('FR1.9: adds no exports, module, type, or files field', () => {
    const pkg = readManifest();
    for (const field of ['exports', 'module', 'type', 'files'] as const) {
      expect(pkg[field], `${field} must stay absent`).toBeUndefined();
    }
  });
});

/** The names a module exports, as the type checker resolves them. */
function exportedNames(file: string): string[] {
  const program = ts.createProgram([file], { noEmit: true, skipLibCheck: true, types: [] });
  const checker = program.getTypeChecker();
  const source = program.getSourceFile(file);
  const symbol = source && checker.getSymbolAtLocation(source);
  return symbol ? checker.getExportsOfModule(symbol).map((exported) => exported.name) : [];
}

describe('entry point (US11.1)', () => {
  // FR11.1, BR5.2 — AC11.1.2
  it('AC11.1.2: src/index.ts exports exactly the documented names', () => {
    expect(exportedNames(path.join(ROOT, 'src/index.ts')).sort()).toEqual(
      [...ENTRY_POINT_EXPORTS].sort()
    );
  });

  // NFR6.2 — AC11.1.5
  it('AC11.1.5: the runtime dependencies are exactly axios and jsonwebtoken', () => {
    expect(Object.keys(readManifest().dependencies ?? {}).sort()).toEqual([
      'axios',
      'jsonwebtoken',
    ]);
  });
});

describe('license file (FR2)', () => {
  it('FR2.1: License.txt carries the MIT text with the corrected copyright line', () => {
    const license = read('License.txt');

    expect(license.startsWith('MIT License')).toBe(true);
    expect(license.match(/Copyright \(c\) 2022-2026 clemb8/g)).toHaveLength(1);
    expect(license).not.toContain('Mohith');
    // The permission notice must be the unmodified MIT text.
    expect(license).toContain(
      'Permission is hereby granted, free of charge, to any person obtaining a copy'
    );
    expect(license).toContain('THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND');
  });
});

describe('README (FR3)', () => {
  it('FR3.1 / FR3.9: opens without the stale wording, renders registry badges, and every ToC anchor resolves', () => {
    const readme = read('README.md');

    for (const stale of ['sample client', 'Project is: _Done_', '17.0.1', '#acknowledgements']) {
      expect(readme, `stale text "${stale}" must be gone`).not.toContain(stale);
    }

    const badges = readme.match(/img\.shields\.io\/[^)\s]*client-sf-oauth/g) ?? [];
    expect(badges.length).toBeGreaterThanOrEqual(3);

    const headings = new Set(
      readme
        .split('\n')
        .filter((line) => /^#{1,6} /.test(line))
        .map((line) => anchorFor(line.replace(/^#+ /, '')))
    );
    const anchors = [...readme.matchAll(/\]\(#([^)]+)\)/g)].map((match) => match[1]);
    expect(anchors.length).toBeGreaterThan(0);
    for (const anchor of anchors) {
      expect(headings.has(anchor), `anchor #${anchor} must match a heading`).toBe(true);
    }
  });

  it('FR3.2 / FR3.4 / FR3.5 / FR3.6: documents install, both web-server methods, every export, the token fields, and the error prefix', () => {
    const readme = read('README.md');

    expect(readme.match(/npm install client-sf-oauth/g)?.length ?? 0).toBeGreaterThanOrEqual(1);
    expect(readme).toContain('requestAuthCode');
    expect(readme).toContain('requestAccessTokenWithCode');
    for (const name of ENTRY_POINT_EXPORTS) {
      expect(readme, `API reference must list ${name}`).toContain(name);
    }
    for (const field of ['access_token', 'instance_url', 'token_type', 'issued_at']) {
      expect(readme).toContain(field);
    }
    expect(readme).toContain('`client-sf-oauth:`');
  });

  it('FR3.7 / FR3.8: links to existing example directories and community files, and states the MIT license', () => {
    const readme = read('README.md');

    for (const example of ['examples/JWTandPass', 'examples/WebApp', 'examples/js/pass']) {
      expect(readme).toContain(`${REPOSITORY_URL}/tree/main/${example}`);
      expect(existsSync(path.join(ROOT, example)), `${example} must exist`).toBe(true);
    }
    for (const file of ['SECURITY.md', 'CONTRIBUTING.md', 'CHANGELOG.md', 'License.txt']) {
      expect(readme).toContain(`${REPOSITORY_URL}/blob/main/${file}`);
      expect(existsSync(path.join(ROOT, file)), `${file} must exist`).toBe(true);
    }

    const licenseSection = readme.slice(readme.lastIndexOf('## License'));
    expect(licenseSection).toContain('MIT');
  });
});

describe('llms.txt (FR4)', () => {
  it('FR4.1: follows the llmstxt.org shape and names every export', () => {
    const lines = read('llms.txt').split('\n');
    const nonBlank = lines.filter((line) => line.trim().length > 0);

    expect(lines[0]).toBe('# client-sf-oauth');
    expect(nonBlank[1].startsWith('> ')).toBe(true);
    expect(nonBlank.filter((line) => line.startsWith('## ')).length).toBeGreaterThanOrEqual(4);
    for (const name of ENTRY_POINT_EXPORTS) {
      expect(nonBlank.join('\n'), `llms.txt must name ${name}`).toContain(name);
    }
  });

  it('FR4.3: contains no credential-shaped content or non-Salesforce hostnames', () => {
    const llms = read('llms.txt');

    expect(llms).not.toMatch(/secret=|password=|BEGIN (RSA )?PRIVATE KEY/i);
    const hosts = [...llms.matchAll(/https?:\/\/([a-z0-9.-]+)/gi)].map((match) => match[1]);
    const allowed =
      /(^|\.)salesforce\.com$|^raw\.githubusercontent\.com$|^github\.com$|^www\.npmjs\.com$/;
    for (const host of hosts) {
      expect(host, `unexpected hostname ${host}`).toMatch(allowed);
    }
  });
});

describe('AGENTS.md (FR5)', () => {
  it('FR5.1: covers the PKCE/state wiring, credential rules, and deprecation', () => {
    const agents = read('AGENTS.md');

    for (const marker of ['codeVerifier', 'state', 'https:', 'deprecated', 'response.data']) {
      expect(agents, `AGENTS.md must mention ${marker}`).toContain(marker);
    }
    expect(agents).toMatch(/single-use/);
    expect(agents).toMatch(/[Nn]ever log the caught error object/);
    expect(agents).toMatch(/requestAccessTokenWithCode\(code, codeVerifier\)/);
  });
});

describe('examples (FR6)', () => {
  it("FR6.1–FR6.3: depend on the topmost release entry's minor line, keep the PKCE/state handling, and each carries a README that points home", () => {
    // Examples move with the release that documents them (US12.1 AC12.1.1).
    const { major, minor } = topReleaseEntry();
    const releaseLine = new RegExp(`^\\^${major}\\.${minor}\\.\\d+$`);

    for (const example of ['examples/JWTandPass', 'examples/WebApp', 'examples/js/pass']) {
      const manifest = JSON.parse(read(`${example}/package.json`)) as {
        dependencies?: Record<string, string>;
      };
      expect(
        manifest.dependencies?.['client-sf-oauth'],
        `${example} dependency must be ^${major}.${minor}.x`
      ).toMatch(releaseLine);

      const readme = read(`${example}/README.md`);
      expect(readme, `${example}/README.md must link the root README`).toContain('../../README.md');
      expect(readme).toMatch(/SF_(JWT|Pass|WebApp)Connect/);
    }

    const webApp = read('examples/WebApp/index.ts');
    expect(webApp).toContain('codeVerifier');
    expect(webApp).toContain('state');
    expect(read('examples/WebApp/index.html').trim().length).toBeGreaterThan(0);
    expect(read('examples/WebApp/index.html')).toContain('/oauth');
  });
});

describe('stale text (FR7)', () => {
  it('FR7.1: the e2e diagnostics and README no longer describe a PKCE-less flow', () => {
    const e2eTest = read('e2e/webapp.e2e.test.ts');
    const e2eReadme = read('e2e/README.md');

    expect(e2eTest).not.toContain('never sends a code_verifier');
    expect(e2eTest).not.toContain('without a verifier');
    expect(e2eTest).toContain('code_challenge_method');
    expect(e2eReadme).not.toMatch(
      /authorize\?client_id=<SF_WEB_CLIENT_ID>&redirect_uri=<SF_WEB_REDIRECT_URI>&response_type=code\s*$/m
    );
    expect(e2eReadme).toContain('SF_WEB_CODE_VERIFIER');
  });

  it('FR7.2: a release entry states the unit-test count that is true at its release', () => {
    const changelog = read('CHANGELOG.md');

    // Historical facts, pinned as the text of the entries they belong to.
    expect(releaseEntry('0.7.1')?.text, 'the v0.7.1 entry must keep its suite size').toContain(
      'grows from 19 to 41 tests'
    );
    // The historical 0.7.0 line was wrong (13); it had 19.
    expect(changelog).toContain('Vitest, 19 tests');
    expect(changelog).not.toContain('Vitest, 13 tests');

    // The live count is compared only while the topmost entry is newer than
    // package.json, the window between writing a release's entry and running
    // `npm version` (project.md § Mandated). Once released, an entry's count
    // is history and the suite keeps growing (US12.1 AC12.1.1).
    const top = topReleaseEntry();
    const unreleased = compareVersions(top.version, readManifest().version ?? '0.0.0') > 0;
    const stated = unreleased ? SUITE_SIZE_SENTENCE.exec(top.text) : null;
    if (stated !== null) {
      expect(Number(stated[1]), `the v${top.version} entry must state the live suite size`).toBe(
        countUnitTests()
      );
    }
  });
});

describe('community files (FR8)', () => {
  it('FR8.1: SECURITY.md has a reporting section, supported versions, and the guarantees', () => {
    const security = read('SECURITY.md');

    expect(security).toMatch(/^## Reporting/m);
    // The supported row names the topmost release entry's minor line (US12.1 AC12.1.1).
    const { major, minor } = topReleaseEntry();
    expect(security, `SECURITY.md must list ${major}.${minor}.x as supported`).toMatch(
      new RegExp(`^\\| ${major}\\.${minor}\\.x \\| Yes\\b`, 'm')
    );
    expect(security).toContain('security/advisories/new');
    expect(security).toMatch(/https:/);
    expect(security).toMatch(/[Rr]edacted/);
  });

  it('FR8.2: CONTRIBUTING.md names every script and the release rule', () => {
    const contributing = read('CONTRIBUTING.md');

    for (const script of [
      'npm ci',
      'npm test',
      'npm run lint',
      'npm run typecheck:e2e',
      'e2e/README.md',
      'npm version',
      'prepare',
    ]) {
      expect(contributing, `CONTRIBUTING.md must mention ${script}`).toContain(script);
    }
    expect(contributing).toMatch(/20 or newer|>=20/);
  });
});

/** The documents a consumer, or its coding assistant, reads. */
const CONSUMER_DOCUMENTS = ['README.md', 'AGENTS.md', 'llms.txt'];

/** Statements that were true before the typed surface shipped. */
const STALE_STATEMENTS = [
  /not exported from the entry point/i,
  /seven (exports|names)/i,
  /typed `any`/i,
  /secrets? travels? only in (the )?request bod(y|ies)/i,
];

/** A document on one line and without Markdown emphasis, so a wrapped sentence still matches. */
function prose(relativePath: string): string {
  return read(relativePath).replace(/\*\*/g, '').replace(/\s+/g, ' ');
}

describe('typed errors and responses in the documents (US2.3, US11.1)', () => {
  // FR2.6, BR6.1 — AC1.2.4, AC2.3.3, AC11.1.7
  it('AC2.3.3: each document checks instanceof first and keeps the prefix as the fallback', () => {
    for (const file of CONSUMER_DOCUMENTS) {
      const text = prose(file);
      for (const name of ['OAuthError', 'InvalidParameterError', 'TokenResponseError']) {
        expect(text, `${file} must show instanceof ${name}`).toContain(`instanceof ${name}`);
      }
      const fallback = text.indexOf("message.startsWith('client-sf-oauth:')");
      expect(fallback, `${file} must keep the prefix fallback`).toBeGreaterThan(
        text.indexOf('instanceof OAuthError')
      );
    }
  });

  // BR6.1 — AC2.3.2, AC11.1.6
  it('AC2.3.2: no document carries a statement the typed surface made false', () => {
    for (const file of [...CONSUMER_DOCUMENTS, 'SECURITY.md', 'package.json']) {
      for (const stale of STALE_STATEMENTS) {
        expect(prose(file), file).not.toMatch(stale);
      }
    }
  });

  // NFR2.5
  it('NFR2.5: each document shows the parser and says never to log a TokenResponse', () => {
    for (const file of CONSUMER_DOCUMENTS) {
      expect(prose(file), file).toMatch(/parseTokenResponse\(\{ input: /);
      expect(prose(file), file).toMatch(/never log a `TokenResponse`/i);
    }
  });

  // BR6.2 — AC2.3.4
  it('AC2.3.4: the README takes the error classes from CommonJS and from native ESM', () => {
    const readme = read('README.md');
    expect(readme).toMatch(/\bOAuthError\b[^}]*\} = require\('client-sf-oauth'\)/);
    expect(readme).toMatch(/\bOAuthError\b[^}]*\} = pkg;/);
  });
});

/** Statements that were true before the library had a refresh grant. */
const NO_REFRESH_STATEMENTS = [
  /does not[^.]*\brefresh tokens/i,
  /library does not refresh/i,
  /vulnerability: token refresh/i,
];

describe('refresh and client credentials in the documents (US7.1, US8.1)', () => {
  // FR7.3 — AC7.1.5
  it('AC7.1.5: each document says a refresh response has no expires_in and where to read the lifetime', () => {
    for (const file of CONSUMER_DOCUMENTS) {
      expect(prose(file), file).toMatch(/no `expires_in`/);
      expect(prose(file), file).toContain('/services/oauth2/introspect');
    }
  });

  it('AC7.1.5: no document still says the library cannot refresh a token', () => {
    for (const file of [...CONSUMER_DOCUMENTS, 'SECURITY.md', 'package.json']) {
      for (const stale of NO_REFRESH_STATEMENTS) {
        expect(prose(file), file).not.toMatch(stale);
      }
    }
  });

  // FR8.2 — AC8.1.6
  it('AC8.1.6: each document names the "run as" user the client-credentials flow needs', () => {
    for (const file of CONSUMER_DOCUMENTS) {
      expect(prose(file), file).toMatch(/"run as" (integration )?user/i);
    }
  });
});

describe('consistency across surfaces (NFR5)', () => {
  it('names the same mechanisms in package.json, the README opening, and the llms.txt summary', () => {
    const description = readManifest().description ?? '';
    const readmeOpening =
      read('README.md')
        .split('\n')
        .find((line) => line.startsWith('Get a Salesforce')) ?? '';
    const llmsSummary =
      read('llms.txt')
        .split('\n')
        .find((line) => line.startsWith('> ')) ?? '';

    for (const term of DESCRIPTION_TERMS) {
      expect(description, `package.json description must name ${term}`).toContain(term);
      expect(readmeOpening, `README opening must name ${term}`).toContain(term);
      expect(llmsSummary, `llms.txt summary must name ${term}`).toContain(term);
    }
  });
});

describe('native ESM import guidance (Build and Test loop-back 1, A4)', () => {
  const distIndex = path.join(ROOT, 'dist/index.js');
  const distExists = existsSync(distIndex);
  /** Spawning two Node processes is quick locally but leave room for slow CI. */
  const SPAWN_TIMEOUT_MS = 30_000;

  function runEsm(script: string) {
    return spawnSync(process.execPath, ['--input-type=module', '-e', script], {
      cwd: ROOT,
      encoding: 'utf8',
      timeout: SPAWN_TIMEOUT_MS,
    });
  }

  // The documented shape must work; the shape the docs warn against must fail.
  // A future ESM build or `exports` map flips the second half, which is the
  // signal to rewrite the Install section — not to weaken this test.
  it(
    'dist/index.js loads from native ESM via default import + destructure, and not via a named import [skipped until `npm run build` creates dist/]',
    { skip: !distExists, timeout: SPAWN_TIMEOUT_MS },
    () => {
      const specifier = JSON.stringify(pathToFileURL(distIndex).href);

      const documented = runEsm(
        `import pkg from ${specifier}; const { SF_JWTConnect } = pkg; if (typeof SF_JWTConnect !== 'function') process.exit(1);`
      );
      expect(documented.status, documented.stderr).toBe(0);

      const named = runEsm(
        `import { SF_JWTConnect } from ${specifier}; console.log(typeof SF_JWTConnect);`
      );
      expect(named.status, 'a named ESM import must fail in 0.7.x, as the README states').not.toBe(
        0
      );
      expect(named.stderr).toContain("Named export 'SF_JWTConnect' not found");
    }
  );

  // BR6.2 — AC2.3.4. Reads dist/ as built: after a change to src/, run `npm run build`.
  it(
    'AC2.3.4: instanceof holds on the dist/ error classes from native ESM and CommonJS [skipped until `npm run build` creates dist/]',
    { skip: !distExists, timeout: SPAWN_TIMEOUT_MS },
    () => {
      const checks = `
        const { SF_JWTConnect, OAuthError, OAuthRequestError, InvalidParameterError, TokenResponseError, parseTokenResponse } = pkg;
        const caught = (action) => { try { action(); } catch (error) { return error; } };
        const ok = caught(() => new SF_JWTConnect({})) instanceof InvalidParameterError
          && caught(() => parseTokenResponse()) instanceof TokenResponseError
          && new OAuthError('x') instanceof OAuthRequestError;
        if (!ok) process.exit(1);`;

      const esm = runEsm(
        `import pkg from ${JSON.stringify(pathToFileURL(distIndex).href)}; ${checks}`
      );
      expect(esm.status, esm.stderr).toBe(0);

      const commonJs = spawnSync(
        process.execPath,
        ['-e', `const pkg = require(${JSON.stringify(distIndex)}); ${checks}`],
        { cwd: ROOT, encoding: 'utf8', timeout: SPAWN_TIMEOUT_MS }
      );
      expect(commonJs.status, commonJs.stderr).toBe(0);
    }
  );

  it('README and llms.txt document the default-import shape and no longer claim named-export detection', () => {
    for (const file of ['README.md', 'llms.txt']) {
      const text = read(file);
      expect(text, `${file} must not claim named-export detection`).not.toContain(
        'detects the CommonJS named exports'
      );
      expect(text, `${file} must show the native-ESM default import`).toContain(
        "import pkg from 'client-sf-oauth'"
      );
      expect(text, `${file} must say named ESM imports are unavailable`).toContain(
        "Named export 'SF_JWTConnect' not found"
      );
    }
  });
});

/** npm lifecycle events npm runs on its own: install, pack, publish, and version. */
const LIFECYCLE_EVENTS = [
  'preinstall',
  'install',
  'postinstall',
  'prepare',
  'prepack',
  'postpack',
  'prepublish',
  'prepublishOnly',
  'publish',
  'postpublish',
  'preversion',
  'version',
  'postversion',
];

/** What the tarball ships, and what it must never ship (project.md § Mandated). */
const SHIPPED_FILES = [
  'dist/',
  'README.md',
  'CHANGELOG.md',
  'License.txt',
  'llms.txt',
  'AGENTS.md',
  'SECURITY.md',
  'CONTRIBUTING.md',
  'package.json',
];
const NEVER_SHIPPED = ['src/', 'e2e/', 'examples/', 'ROADMAP.md', '.env*', '*.pem', '*.key'];

/**
 * Every exclusion the tarball boundary relies on, each a whole line of
 * `.npmignore`. `.npmignore` replaces `.gitignore` for packing, so a line
 * merged into its neighbour silently ships the file (project.md § Corrections).
 */
const NPMIGNORE_EXCLUSIONS = [
  'src',
  'tsconfig.json',
  'eslint.config.mjs',
  'vitest.config.mts',
  '.vitest/',
  'docs/',
  'examples/',
  '.claude/',
  'aidlc/',
  'e2e/',
  'vitest.e2e.config.mts',
  '.env',
  '.env.*',
  '*.pem',
  '*.key',
  '.prettierrc',
  'ROADMAP.md',
  'coverage/',
  '.git-blame-ignore-revs',
];

/**
 * The scripts npm runs without being asked: the lifecycle events, plus the
 * `pre<name>` / `post<name>` hooks of every other script.
 */
function lifecycleScripts(scripts: Record<string, string>): string[] {
  return Object.keys(scripts).filter((name) => {
    const hook = /^(?:pre|post)(.+)$/.exec(name);
    return LIFECYCLE_EVENTS.includes(name) || (hook !== null && hook[1] in scripts);
  });
}

/**
 * A script's command with every `npm run <name>` / `npm test` it calls expanded,
 * including those scripts' own pre/post hooks, so indirection cannot hide a
 * source-rewriting step.
 */
function expandScript(
  scripts: Record<string, string>,
  name: string,
  seen = new Set<string>()
): string {
  if (seen.has(name) || !(name in scripts)) {
    return '';
  }
  seen.add(name);
  const command = scripts[name];
  const called = [...command.matchAll(/\bnpm\s+(?:run(?:-script)?\s+([\w:.-]+)|(test|t)\b)/g)].map(
    (match) => match[1] ?? 'test'
  );
  const reached = called.flatMap((script) => [`pre${script}`, script, `post${script}`]);
  return [command, ...reached.map((script) => expandScript(scripts, script, seen))].join('\n');
}

/** The backtick-quoted spans of a Markdown fragment. */
function backticked(markdown: string): string[] {
  return [...markdown.matchAll(/`([^`]+)`/g)].map((match) => match[1]);
}

describe('test foundation (US12.1, US11.3)', () => {
  // US12.1 AC12.1.4, NFR1.3 — project.md § Forbidden: no lifecycle step rewrites source.
  it('US12.1 AC12.1.4: no npm lifecycle script or git-hook manager runs Prettier or eslint --fix', () => {
    const pkg = readManifest();
    const scripts = pkg.scripts ?? {};

    expect(lifecycleScripts(scripts).length).toBeGreaterThan(0);
    for (const name of lifecycleScripts(scripts)) {
      expect(expandScript(scripts, name), `lifecycle script "${name}"`).not.toMatch(
        /prettier|--fix|--write/
      );
    }

    // Formatting is explicit: one write command run by hand, one read-only check.
    expect(existsSync(path.join(ROOT, '.prettierrc')), '.prettierrc must exist').toBe(true);
    expect(scripts.format).toBe('prettier --write src');
    expect(scripts['format:check']).toBe('prettier --check src');

    // No git-hook manager that could run a formatter on commit.
    for (const manager of ['husky', 'lint-staged', 'simple-git-hooks'] as const) {
      expect(pkg[manager], `package.json must carry no ${manager} config`).toBeUndefined();
      expect(pkg.devDependencies?.[manager], `${manager} must not be installed`).toBeUndefined();
    }
    const hookConfigs = readdirSync(ROOT).filter((name) =>
      /^\.?(husky|lint-?staged|simple-git-hooks)/i.test(name)
    );
    expect(hookConfigs, 'no hook-manager directory or config file').toEqual([]);
  });

  // US12.1 AC12.1.5, NFR2.6, NFR8.1 — npm version writes `chore: release <version>`.
  it('US12.1 AC12.1.5: .npmrc sets a Conventional Commits version message and carries nothing else', () => {
    const npmrcPath = path.join(ROOT, '.npmrc');
    expect(existsSync(npmrcPath), '.npmrc must exist').toBe(true);

    const lines = readFileSync(npmrcPath, 'utf8')
      .split(/\r?\n/)
      .filter((line) => line.trim().length > 0);
    expect(lines.join('\n'), '.npmrc must hold no credential or registry').not.toMatch(
      /_auth|registry/i
    );
    expect(lines).toEqual(['message=chore: release %s']);
  });

  // US11.3 AC11.3.1 / AC11.3.3, NFR2.3–NFR2.5 — the tarball boundary and its documentation.
  it('US11.3 AC11.3.1 / AC11.3.3: .npmignore excludes ROADMAP.md and CONTRIBUTING.md states the expected tarball', () => {
    const npmignore = read('.npmignore')
      .split(/\r?\n/)
      .map((line) => line.trim());
    for (const exclusion of NPMIGNORE_EXCLUSIONS) {
      expect(npmignore, `.npmignore must list ${exclusion} on its own line`).toContain(exclusion);
    }

    const listing = /confirm the file list is([\s\S]*?)—([\s\S]*?\bfile)\./.exec(
      read('CONTRIBUTING.md')
    );
    expect(listing, 'CONTRIBUTING.md must state the expected tarball file list').not.toBeNull();
    expect(backticked(listing?.[1] ?? '').sort(), 'files the tarball ships').toEqual(
      [...SHIPPED_FILES].sort()
    );
    expect(backticked(listing?.[2] ?? '').sort(), 'files the tarball never ships').toEqual(
      [...NEVER_SHIPPED].sort()
    );
  });

  // US12.1 AC12.1.2 / AC12.1.7, NFR3.2–NFR3.4 — C6: the coverage floor is a floor.
  it('US12.1 AC12.1.2 / AC12.1.7: npm test enforces the C6 line floor on the C6 denominator', async () => {
    const configPath = path.join(ROOT, 'vitest.config.mts');
    const { default: config } = (await import(configPath)) as {
      default: { test?: { coverage?: Record<string, unknown> } };
    };
    const coverage = config.test?.coverage ?? {};

    expect(coverage.provider).toBe('v8');
    expect(coverage.include).toEqual(['src/**/*.ts']);
    expect(coverage.exclude).toEqual(['src/__tests__/**', 'src/interfaces/**']);
    expect(coverage.thresholds, 'the only threshold is lines: 80').toEqual({ lines: 80 });
    // Thresholds are inert under plain `vitest run`.
    expect(readManifest().scripts?.test).toMatch(/\bvitest run\b.*--coverage\b/);

    // No runtime module opts itself out of measurement.
    const runtimeModules = readdirSync(path.join(ROOT, 'src'), {
      recursive: true,
      encoding: 'utf8',
    }).filter((file) => file.endsWith('.ts') && !file.startsWith('__tests__'));
    expect(runtimeModules.length).toBeGreaterThan(0);
    for (const file of runtimeModules) {
      expect(read(path.join('src', file)), `src/${file}`).not.toMatch(
        /\b(?:v8|c8|istanbul)\s+ignore\b/
      );
    }
  });
});
