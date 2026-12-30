/**
 * The part of Express that `examples/WebApp` uses. `examples.test.ts` maps
 * `express` here, so the example compiles without a new dependency.
 */
interface Request {
  query: Record<string, unknown>;
}

interface Response {
  status(code: number): Response;
  send(body: string): Response;
  redirect(url: string): void;
}

interface Application {
  get(path: string, handler: (req: Request, res: Response) => unknown): void;
  listen(port: number, onListening: () => void): void;
}

export default function express(): Application;
