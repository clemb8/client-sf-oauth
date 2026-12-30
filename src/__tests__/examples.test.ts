/**
 * The projects under `examples/` (US11.2): they compile against `src/index.ts`,
 * use the parser and the error classes, and print no token. They are read from
 * disk; nothing is installed, run or written.
 */
import { readFileSync } from 'node:fs';
import path from 'node:path';
import ts from 'typescript';
import { describe, expect, it } from 'vitest';

const ROOT = path.resolve(__dirname, '../..');

/** Compiling lib.d.ts plus @types/node takes about a second; allow slow machines. */
const COMPILE_TIMEOUT_MS = 30_000;

/** Every example source, without installed packages or what a local `tsc` run emitted. */
const EXAMPLES = ts.sys
  .readDirectory(
    path.join(ROOT, 'examples'),
    ['.ts', '.js'],
    ['**/node_modules', '**/dist', '**/*.d.ts']
  )
  .filter((file) => !(file.endsWith('.js') && ts.sys.fileExists(file.replace(/\.js$/, '.ts'))));

const COMPILER_OPTIONS: ts.CompilerOptions = {
  baseUrl: ROOT,
  paths: {
    'client-sf-oauth': ['src/index.ts'],
    express: ['src/__tests__/express-stub.d.ts'],
  },
  module: ts.ModuleKind.CommonJS,
  target: ts.ScriptTarget.ES2022,
  strict: true,
  esModuleInterop: true,
  skipLibCheck: true,
  noEmit: true,
};

/** What may be printed from a caught error. The error object itself may not. */
const PRINTABLE_ERROR_FIELDS = [
  'message',
  'field',
  'status',
  'code',
  'error',
  'errorDescription',
  'error_description',
];

/** Whether `node` is the variable of a `catch` clause around it. */
function isCaughtError(node: ts.Expression): boolean {
  if (!ts.isIdentifier(node)) {
    return false;
  }
  const clause = ts.findAncestor(
    node,
    (ancestor) =>
      ts.isCatchClause(ancestor) && ancestor.variableDeclaration?.name.getText() === node.text
  );
  return clause !== undefined;
}

function isPrintable(node: ts.Expression): boolean {
  if (ts.isStringLiteralLike(node)) {
    return true;
  }
  if (ts.isTemplateExpression(node)) {
    return node.templateSpans.every((span) => isPrintable(span.expression));
  }
  if (ts.isIdentifier(node)) {
    return node.text === 'port';
  }
  return (
    ts.isPropertyAccessExpression(node) &&
    (node.name.text === 'instance_url' ||
      (PRINTABLE_ERROR_FIELDS.includes(node.name.text) && isCaughtError(node.expression)))
  );
}

/**
 * Every use of `console` that could print a credential: an argument that is not
 * on the allowlist, or a use other than a direct `console.<method>(...)` call.
 */
function unsafeConsoleUses(source: string): string[] {
  const file = ts.createSourceFile('example.ts', source, ts.ScriptTarget.ES2022, true);
  const unsafe: string[] = [];

  function visit(node: ts.Node): void {
    if (ts.isIdentifier(node) && node.text === 'console') {
      const call = node.parent.parent;
      const isDirectCall =
        ts.isPropertyAccessExpression(node.parent) &&
        ts.isCallExpression(call) &&
        call.expression === node.parent;
      if (!isDirectCall || !call.arguments.every(isPrintable)) {
        unsafe.push(call.getText());
      }
    }
    ts.forEachChild(node, visit);
  }

  visit(file);
  return unsafe;
}

describe('examples (US11.2)', () => {
  it('finds the examples it checks', () => {
    const names = EXAMPLES.map((file) => path.relative(path.join(ROOT, 'examples'), file));
    expect(names).toEqual(
      expect.arrayContaining([
        path.join('JWTandPass', 'exampleJWT.ts'),
        path.join('JWTandPass', 'examplePass.ts'),
        path.join('JWTandPass', 'exampleClientCredentials.ts'),
        path.join('JWTandPass', 'exampleRefresh.ts'),
        path.join('WebApp', 'index.ts'),
        path.join('js', 'pass', 'index.js'),
      ])
    );
  });

  // NFR5.2, BR6.3 — AC11.2.1
  it(
    'AC11.2.1: every TypeScript example compiles against src/index.ts',
    () => {
      const files = EXAMPLES.filter((file) => file.endsWith('.ts'));
      const program = ts.createProgram(files, COMPILER_OPTIONS);
      const failures = ts
        .getPreEmitDiagnostics(program)
        .map(
          ({ file, messageText }) =>
            `${file?.fileName ?? ''}: ${ts.flattenDiagnosticMessageText(messageText, '\n')}`
        );
      expect(failures).toEqual([]);
    },
    COMPILE_TIMEOUT_MS
  );

  // BR6.3 — AC11.2.4. Text only, so that the JavaScript example is held to it too.
  it('AC11.2.4: every example reads the token with the parser and errors with instanceof', () => {
    for (const file of EXAMPLES) {
      const source = readFileSync(file, 'utf8');
      expect(source, file).toContain('parseTokenResponse({ input: ');
      for (const name of ['OAuthError', 'InvalidParameterError', 'TokenResponseError']) {
        expect(source, file).toContain(`instanceof ${name}`);
      }
      expect(source, file).not.toMatch(/\.data\b/);
      // A rethrow ends the script with a stack trace and the whole error object.
      expect(source, file).not.toMatch(/\bthrow\b/);
    }
  });

  // NFR2.6, NFR9 — AC11.2.2
  it('AC11.2.2: no example passes a token, a response or an error object to the console', () => {
    for (const file of EXAMPLES) {
      expect(unsafeConsoleUses(readFileSync(file, 'utf8')), file).toEqual([]);
    }
  });

  // NFR2.6 — AC11.2.5: the guard must bite.
  it.each([
    'console.log(result);',
    'console.log(result.data);',
    'console.log(token);',
    'console.log(`token: ${token.access_token}`);',
    'try { f(); } catch (error) { console.error("failed", error); }',
    'console.log(token.message);',
    'const print = console.log;',
  ])('AC11.2.5: refuses %s', (sample) => {
    expect(unsafeConsoleUses(sample)).toHaveLength(1);
  });

  it('AC11.2.5: accepts what an example may print', () => {
    const sample = [
      'console.log(`listening on ${port}`);',
      'console.log("Token received for", token.instance_url);',
      'try { f(); } catch (error) { console.error("failed", error.message); }',
    ].join('\n');
    expect(unsafeConsoleUses(sample)).toEqual([]);
  });
});
