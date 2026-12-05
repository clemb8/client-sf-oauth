import { describe, expect, it } from 'vitest';
// Internal helpers with no public export of their own; tested directly, like utils.test.ts.
import { joinUrl, trimTrailingSlashes } from '../url';

// A run of slashes long enough that a quadratic scan takes over a second,
// while a linear one finishes in a few milliseconds (CodeQL js/polynomial-redos).
const SLASH_RUN = '/'.repeat(50_000);
const LINEAR_BUDGET_MS = 200;

function elapsedMs(run: () => void): number {
  const start = performance.now();
  run();
  return performance.now() - start;
}

describe('trimTrailingSlashes', () => {
  it('removes every trailing slash and nothing else', () => {
    expect(trimTrailingSlashes('https://a.invalid///')).toBe('https://a.invalid');
    expect(trimTrailingSlashes('https://a.invalid/portal/')).toBe('https://a.invalid/portal');
    expect(trimTrailingSlashes('https://a.invalid')).toBe('https://a.invalid');
    expect(trimTrailingSlashes('///')).toBe('');
  });

  it('runs in linear time on a long run of slashes not at the end', () => {
    const hostile = `https://a.invalid${SLASH_RUN}x`;
    expect(elapsedMs(() => trimTrailingSlashes(hostile))).toBeLessThan(LINEAR_BUDGET_MS);
  });
});

describe('joinUrl', () => {
  it('joins with exactly one slash whatever the base and path carry', () => {
    expect(joinUrl('https://a.invalid', 'services/oauth2/token')).toBe(
      'https://a.invalid/services/oauth2/token'
    );
    expect(joinUrl('https://a.invalid//', '//services/oauth2/token')).toBe(
      'https://a.invalid/services/oauth2/token'
    );
  });

  it('runs in linear time on a long run of slashes inside the base', () => {
    const hostile = `https://a.invalid${SLASH_RUN}x`;
    expect(elapsedMs(() => joinUrl(hostile, 'services/oauth2/token'))).toBeLessThan(
      LINEAR_BUDGET_MS
    );
  });
});
