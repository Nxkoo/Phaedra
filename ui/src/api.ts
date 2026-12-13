import { z } from 'zod';
const n = z.number();
const provider = z.object({
  id: z.string(),
  free: z.boolean(),
  attempts: n,
  success: n,
  failures: n,
  daily: n,
  minuteCount: n.optional(),
  totalLatencyMs: n,
  measuredResponses: n.optional(),
  promptTokens: n,
  completionTokens: n,
  lastStatus: n.nullable(),
  cooldownUntil: n,
});
export const metricsSchema = z.object({
  scheduler: z.object({ active: n, queued: n, maxConcurrent: n, maxQueue: n }),
  providers: z.array(provider),
  metricsWriteFailed: z.boolean(),
});
export const catalogSchema = z.object({
  models: z.array(
    z.object({
      id: z.string(),
      provider: z.string(),
      free: z.boolean(),
      localInference: z.boolean(),
      type: z.string(),
      capabilities: z.record(z.string(), z.unknown()),
    }),
  ),
  routes: z.array(z.object({ id: z.string(), candidates: z.array(z.string()) })),
});
export const configViewSchema = z.record(z.string(), z.unknown());
export const validatedSchema = z.object({
  valid: z.literal(true),
  models: z.array(z.string()),
  config: configViewSchema,
});
export const resultSchema = z.object({
  model: z.string().optional(),
  usage: z.unknown().optional(),
  choices: z.array(
    z.object({
      finish_reason: z.string().nullable().optional(),
      message: z.object({ content: z.string().nullable().optional() }),
    }),
  ),
});
const errorSchema = z.object({ error: z.object({ message: z.string().optional() }) });
export type Metrics = z.infer<typeof metricsSchema>;
export type Catalog = z.infer<typeof catalogSchema>;
export type ConfigView = z.infer<typeof configViewSchema>;
export class ApiError extends Error {
  constructor(
    readonly status: number,
    message: string,
    readonly requestId?: string,
  ) {
    super(message);
  }
}

export async function api<T>(
  key: string,
  path: string,
  schema: z.ZodType<T>,
  body?: unknown,
  signal?: AbortSignal,
): Promise<{ data: T; headers: Headers; status: number }> {
  const options: RequestInit = {
    headers: { Authorization: 'Bearer ' + key },
    cache: 'no-store',
    redirect: 'error',
    signal,
  };
  if (body !== undefined) {
    options.method = 'POST';
    options.headers = { Authorization: 'Bearer ' + key, 'content-type': 'application/json' };
    options.body = JSON.stringify(body);
  }
  const r = await fetch(path, options);
  const requestId = r.headers.get('x-request-id') ?? undefined;
  let data: unknown;
  try {
    data = await r.json();
  } catch {
    throw new ApiError(r.status, 'HTTP ' + r.status, requestId);
  }
  if (!r.ok) {
    const e = errorSchema.safeParse(data);
    throw new ApiError(
      r.status,
      'HTTP ' +
        r.status +
        ': ' +
        (e.success ? (e.data.error.message ?? 'Request rejected') : 'Request rejected'),
      requestId,
    );
  }
  return { data: schema.parse(data), headers: r.headers, status: r.status };
}

const timestamp = z.number().int().nonnegative().max(8640000000000000);
const eventSchema = z.object({
  seq: z.number().int().nonnegative(),
  at: timestamp,
  dialect: z.enum(['openai', 'anthropic']),
  model: z.string().nullable(),
  status: z.number().int(),
  durationMs: n.nonnegative(),
  stream: z.boolean(),
});
export const workspaceSchema = z.object({
  version: z.string(),
  startedAt: timestamp,
  observedAt: timestamp,
  config: configViewSchema,
  catalog: catalogSchema,
  metrics: metricsSchema,
  activity: z
    .object({
      enabled: z.boolean(),
      capacity: z.number().int().positive().max(100),
      entries: z.array(eventSchema).max(100),
    })
    .refine((a) => a.entries.length <= a.capacity && (a.enabled || a.entries.length === 0)),
});
export type Workspace = z.infer<typeof workspaceSchema>;
export type Event = z.infer<typeof eventSchema>;
