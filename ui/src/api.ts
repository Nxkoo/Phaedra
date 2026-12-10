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
  const options: RequestInit = { headers: { Authorization: 'Bearer ' + key }, cache: 'no-store', signal };
  if (body !== undefined) {
    options.method = 'POST';
    options.headers = { Authorization: 'Bearer ' + key, 'content-type': 'application/json' };
    options.body = JSON.stringify(body);
  }
  const r = await fetch(path, options);
  let data: unknown;
  try {
    data = await r.json();
  } catch {
    throw new ApiError(r.status, 'HTTP ' + r.status);
  }
  if (!r.ok) {
    const e = errorSchema.safeParse(data);
    throw new ApiError(
      r.status,
      'HTTP ' +
        r.status +
        ': ' +
        (e.success ? (e.data.error.message ?? 'Request rejected') : 'Request rejected'),
    );
  }
  return { data: schema.parse(data), headers: r.headers, status: r.status };
}
