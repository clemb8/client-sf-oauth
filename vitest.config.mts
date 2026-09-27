import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    include: ['src/**/*.test.ts'],
    environment: 'node',
    // Coverage runs only with `--coverage`, which `npm test` passes, so a
    // partial run (`npx vitest run <file>`) is never judged against the
    // whole-suite floor. The denominator is the C6 test-harness contract:
    // every shipped module under src/, minus the tests and the type-only
    // interfaces. Reports go to .vitest/, which is gitignored and npm-ignored.
    // The line floor is a floor: never lowered, and never met by widening
    // `exclude` or by an ignore comment. Branch coverage is reported, not gated.
    coverage: {
      provider: 'v8',
      include: ['src/**/*.ts'],
      exclude: ['src/__tests__/**', 'src/interfaces/**'],
      reporter: ['text', 'json-summary'],
      reportsDirectory: '.vitest/coverage',
      thresholds: { lines: 80 },
    },
  },
});
