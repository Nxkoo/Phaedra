import { createMiddleware } from 'hono/factory';
import { z } from 'zod';
import type { AppEnv } from './context.ts';
import type { Dialect } from './respond.ts';

const CAPACITY = 100;
const entrySchema = z
  .object({
    seq: z.number().int().positive().describe('Response order within this gateway instance.'),
    at: z.number().int().describe('Gateway response time in Unix milliseconds.'),
    dialect: z.enum(['openai', 'anthropic']),
    model: z.string().nullable().describe('Resolved catalog ID; null if none was returned.'),
    status: z.number().int().min(100).max(599),
    durationMs: z.number().int().nonnegative().describe('Time to HTTP response, not SSE completion.'),
    stream: z.boolean().describe('An SSE response was opened. This does not imply stream success.'),
  })
  .strict();
export const activitySchema = z
  .object({
    enabled: z.boolean(),
    capacity: z.literal(CAPACITY),
    entries: z.array(entrySchema).max(CAPACITY),
  })
  .strict();

type Entry = z.infer<typeof entrySchema>;

/**
 * An opt-in ring per gateway. Only attached to authenticated inference routes.
 * Never retain Request, Response, client IDs or error text. Sequence, not wall
 * time, defines ordering when requests overlap or the local clock moves back.
 */
export class RequestActivity {
  private readonly modelIds?: Set<string>;
  private readonly entries: Entry[] = [];
  private sequence = 0;

  constructor(
    private readonly enabled: boolean,
    models: readonly { id: string }[],
    private readonly clock: () => number,
  ) {
    if (enabled) this.modelIds = new Set(models.map((model) => model.id));
  }

  capture(dialect: Dialect) {
    return createMiddleware<AppEnv>(async (ctx, next) => {
      if (!this.enabled) return next();
      const started = performance.now();
      await next();
      const response = ctx.res;
      const model = response.headers.get('x-gateway-model');
      const seq = ++this.sequence;
      this.entries[(seq - 1) % CAPACITY] = {
        seq,
        at: this.clock(),
        dialect,
        model: model && this.modelIds?.has(model) ? model : null,
        status: response.status,
        durationMs: Math.round(performance.now() - started),
        stream: response.headers.get('content-type')?.startsWith('text/event-stream') === true,
      };
    });
  }

  snapshot(): z.infer<typeof activitySchema> {
    return {
      enabled: this.enabled,
      capacity: CAPACITY,
      entries: Array.from(
        { length: this.entries.length },
        (_, i) => this.entries[(this.sequence - 1 - i) % CAPACITY],
      ),
    };
  }
}
