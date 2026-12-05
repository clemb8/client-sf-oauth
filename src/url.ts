/**
 * URL assembly helpers.
 *
 * The library used to build endpoints by raw concatenation, which made a
 * trailing slash on `host` an undocumented part of the contract: supplying one
 * form worked and the other produced a malformed URL. Joining is explicit here
 * so both forms resolve to the same endpoint.
 */

/** Character code of `/`. */
const SLASH = 0x2f;

/**
 * Remove every trailing `/` from `value`.
 *
 * Written as a backward scan rather than `replace(/\/+$/, '')`: that regex is
 * retried from every position of a long run of slashes that is not at the
 * end, so a caller-supplied URL such as `https://a.com/////…x` costs quadratic
 * time (CodeQL js/polynomial-redos). This loop is linear.
 *
 * @param value  any string; it is not mutated
 */
export function trimTrailingSlashes(value: string): string {
  let end = value.length;
  while (end > 0 && value.charCodeAt(end - 1) === SLASH) {
    end -= 1;
  }
  return value.slice(0, end);
}

/**
 * Join a base URL and a path segment with exactly one separating slash.
 *
 * Neither argument is mutated; a new string is returned.
 *
 * @param base  an absolute URL, with or without a trailing slash
 * @param path  a path segment, with or without a leading slash
 */
export function joinUrl(base: string, path: string): string {
  const trimmedBase = trimTrailingSlashes(base);
  const trimmedPath = path.replace(/^\/+/, '');
  return `${trimmedBase}/${trimmedPath}`;
}
