import { test as bunTest } from 'bun:test';
import type { Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import type { createGateway } from '../src/http/app.ts';
export interface TestContext {
  after(cleanup: () => unknown | Promise<unknown>): void;
}
export default function test(name: string, fn: (t: TestContext) => unknown | Promise<unknown>) {
  bunTest(
    name,
    async () => {
      const cleanups: Array<() => unknown | Promise<unknown>> = [];
      try {
        await fn({ after: (cleanup) => cleanups.push(cleanup) });
      } finally {
        const failures: unknown[] = [];
        for (const cleanup of cleanups.reverse())
          try {
            await cleanup();
          } catch (e) {
            failures.push(e);
          }
        if (failures.length) throw new AggregateError(failures, 'Test cleanup failed');
      }
    },
    15000,
  );
}
export async function start(t: TestContext, s: Server | ReturnType<typeof createGateway>): Promise<string> {
  if ('app' in s) {
    const server = Bun.serve({ hostname: '127.0.0.1', port: 0, idleTimeout: 0, fetch: s.app.fetch });
    t.after(async () => {
      await server.stop(true);
      s.close();
    });
    return 'http://127.0.0.1:' + server.port;
  }
  await new Promise<void>((resolve, reject) => {
    s.once('error', reject);
    s.listen(0, '127.0.0.1', resolve);
  });
  t.after(async () => {
    s.closeAllConnections();
    await new Promise<void>((resolve) => s.close(() => resolve()));
  });
  return 'http://127.0.0.1:' + (s.address() as AddressInfo).port;
}
export async function json<T>(response: Response): Promise<T> {
  return (await response.json()) as T;
}
export type ListedModels = { data: Array<{ id: string }> };
export type TestCompletion = {
  choices: Array<{ message: { content: string } }>;
  usage?: { prompt_tokens: number; completion_tokens: number };
};
