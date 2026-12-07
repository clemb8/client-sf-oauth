/**
 * Source guards for the single network path (BR1.1, BR1.5, BR6.6).
 *
 * They read the runtime modules as text: `src/*.ts`, which leaves out
 * `src/__tests__/**`, `src/interfaces/**` (type-only) and any `.d.ts`. A guard
 * that fails here names a structural regression the behavioural tests cannot
 * see, such as a second place that talks to axios or a second redaction point.
 */
import { readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('axios', () => ({ default: { post: vi.fn(), get: vi.fn() } }));

const SRC = path.resolve(__dirname, '..');
const TRANSPORT = 'transport.ts';
const MAX_FLOW_LINES = 200;

interface RuntimeModule {
  name: string;
  source: string;
}

function runtimeModules(): RuntimeModule[] {
  return readdirSync(SRC, { withFileTypes: true })
    .filter(
      (entry) => entry.isFile() && entry.name.endsWith('.ts') && !entry.name.endsWith('.d.ts')
    )
    .map((entry) => ({
      name: entry.name,
      source: readFileSync(path.join(SRC, entry.name), 'utf8'),
    }));
}

/** The text of every `try { … }` block, found by matching braces from each `try {`. */
function tryBlocks(source: string): string[] {
  const blocks: string[] = [];
  for (const match of source.matchAll(/\btry\s*\{/g)) {
    const open = (match.index ?? 0) + match[0].length - 1;
    let depth = 0;
    for (let index = open; index < source.length; index += 1) {
      depth += source[index] === '{' ? 1 : source[index] === '}' ? -1 : 0;
      if (depth === 0) {
        blocks.push(source.slice(open, index + 1));
        break;
      }
    }
  }
  return blocks;
}

/** A `try` block counts as a network block when it awaits axios or a Transport call. */
const NETWORK_AWAIT = /await\s+(?:axios\s*\.|postForm\s*\(|get\s*\(|request\s*\()/;

/** A value import from axios; `import type { … } from 'axios'` is allowed anywhere. */
const AXIOS_VALUE_IMPORT = /^\s*import\s+(?!type\b)[^;]*?from\s+['"]axios['"]/m;

describe('transport source guards', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('finds the runtime modules it guards', () => {
    const names = runtimeModules().map((module) => module.name);
    expect(names).toEqual(expect.arrayContaining(['JWT.ts', 'WebApp.ts', 'errors.ts', TRANSPORT]));
    expect(names).not.toContain('index.d.ts');
  });

  // BR1.1, NFR2.4 — one redaction call site
  it('BR1.1: calls redactTransportError only from transport.ts, once', () => {
    const callers = runtimeModules()
      .filter((module) => module.source.includes('redactTransportError('))
      .map((module) => module.name)
      .sort();
    expect(callers).toEqual(['errors.ts', TRANSPORT]);

    const transport = runtimeModules().find((module) => module.name === TRANSPORT);
    expect(transport?.source.match(/redactTransportError\(/g)).toHaveLength(1);
  });

  // NFR6.2, BR1.1 — one module talks to axios
  it('BR1.1: imports a value from axios only in transport.ts', () => {
    const importers = runtimeModules()
      .filter((module) => AXIOS_VALUE_IMPORT.test(module.source))
      .map((module) => module.name);
    expect(importers).toEqual([TRANSPORT]);
  });

  // NFR2.4, FD R-04 — the only network try/catch is Transport's
  it('NFR2.4: keeps the only network try block in transport.ts', () => {
    for (const module of runtimeModules()) {
      const network = tryBlocks(module.source).filter((block) => NETWORK_AWAIT.test(block));
      expect(network, `${module.name} network try blocks`).toHaveLength(
        module.name === TRANSPORT ? 1 : 0
      );
    }
  });

  // BR1.5, NFR2.2, NFR9.1 — no shared axios state, no logging
  it('NFR2.2: has no axios.create(, no axios.defaults and no console. in src/', () => {
    for (const module of runtimeModules()) {
      expect(module.source, module.name).not.toMatch(/axios\s*\.\s*create\s*\(/);
      expect(module.source, module.name).not.toMatch(/axios\s*\.\s*defaults\b/);
      expect(module.source, module.name).not.toMatch(/\bconsole\s*\./);
    }
  });

  // NFR7.1, BR6.6 — flow files stay small
  it(`NFR7.1: keeps every flow file at most ${MAX_FLOW_LINES} lines`, () => {
    const flows = runtimeModules().filter((module) =>
      /^export default class\b/m.test(module.source)
    );
    expect(flows.length).toBeGreaterThanOrEqual(3);
    for (const flow of flows) {
      expect(flow.source.split('\n').length, flow.name).toBeLessThanOrEqual(MAX_FLOW_LINES);
    }
  });
});
