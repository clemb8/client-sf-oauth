/**
 * NFR2.3 — token POSTs never follow a redirect, proven against a real socket.
 *
 * The only unit test file that does NOT mock axios: whether a 307 re-sends the
 * body (and the Authorization header) to its `Location` is a property of the
 * real HTTP client, which a mock cannot show. Everything runs on 127.0.0.1 with
 * placeholder credentials, so `npm test` stays offline and credential-free.
 * Vitest isolates modules per file, so the axios mock in the other files does
 * not reach this one.
 */
import { createServer, IncomingMessage, Server, ServerResponse } from 'node:http';
import { AddressInfo } from 'node:net';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { OAuthRequestError } from '../errors';
import { postForm } from '../transport';
import { CREDENTIAL_NEEDLES, VALID_WEBAPP_PARAMETERS, serializeEveryWay } from './fixtures';

/** A proxy would take the request off loopback; clear them for the test's duration. */
const PROXY_VARIABLES = [
  'HTTP_PROXY',
  'HTTPS_PROXY',
  'NO_PROXY',
  'http_proxy',
  'https_proxy',
  'no_proxy',
];

interface Loopback {
  server: Server;
  base: string;
  /** Every request that reached `/sink`, whatever its method. */
  sinkHits: string[];
}

/** `/token/<status>` answers that redirect status to `/sink`; `/sink` records the hit. */
function handle(sinkHits: string[]) {
  return (request: IncomingMessage, response: ServerResponse): void => {
    request.resume();
    const url = request.url ?? '';
    if (url.startsWith('/sink')) {
      sinkHits.push(`${request.method} ${url}`);
      response.writeHead(200, { 'Content-Type': 'application/json' });
      response.end('{"access_token":"test-access-token"}');
      return;
    }
    const status = Number(url.split('/')[2]);
    response.writeHead(status, { Location: '/sink' });
    response.end();
  };
}

async function startLoopback(): Promise<Loopback> {
  const sinkHits: string[] = [];
  const server = createServer(handle(sinkHits));
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  const { port } = server.address() as AddressInfo;
  return { server, base: `http://127.0.0.1:${port}`, sinkHits };
}

describe('transport redirect policy (real loopback)', () => {
  let loopback: Loopback;
  let savedProxy: ReadonlyArray<readonly [string, string | undefined]>;

  beforeEach(async () => {
    savedProxy = PROXY_VARIABLES.map((name) => [name, process.env[name]] as const);
    for (const name of PROXY_VARIABLES) {
      delete process.env[name];
    }
    loopback = await startLoopback();
  });

  afterEach(async () => {
    await new Promise<void>((resolve) => loopback.server.close(() => resolve()));
    for (const [name, value] of savedProxy) {
      if (value === undefined) {
        delete process.env[name];
      } else {
        process.env[name] = value;
      }
    }
  });

  it.each([
    ['post', 307],
    ['basic', 307],
    ['post', 302],
    ['basic', 302],
  ] as const)(
    "NFR2.3: clientAuth '%s' does not follow a %i and never reaches /sink",
    async (clientAuth, status) => {
      let thrown: unknown;
      try {
        await postForm({
          host: loopback.base,
          path: `token/${status}`,
          operation: 'redirect probe',
          body: { grant_type: 'authorization_code', code: 'test-auth-code' },
          credential: {
            clientId: VALID_WEBAPP_PARAMETERS.clientId,
            clientSecret: VALID_WEBAPP_PARAMETERS.clientSecret,
            clientAuth,
          },
          credentialAfter: 'code',
        });
      } catch (error) {
        thrown = error;
      }

      expect(thrown).toBeInstanceOf(OAuthRequestError);
      expect((thrown as OAuthRequestError).status).toBe(status);
      expect(loopback.sinkHits).toEqual([]);
      const rendered = serializeEveryWay(thrown);
      for (const needle of CREDENTIAL_NEEDLES) {
        expect(rendered).not.toContain(needle);
      }
    }
  );
});
