import { z } from 'zod';

export class GatewayError extends Error {
  constructor(
    readonly status: number,
    message: string,
    readonly code = 'invalid_request_error',
  ) {
    super(message);
  }
}
export const fail = (status: number, message: string, code?: string) =>
  new GatewayError(status, message, code);
export const loopback = (url: string | URL) =>
  ['localhost', '127.0.0.1', '[::1]'].includes(new URL(url).hostname);
export const record = (value: unknown): value is Record<string, unknown> =>
  value !== null && typeof value === 'object' && !Array.isArray(value);
const int = (min: number, max: number) => z.number().int().min(min).max(max);
const name = z.string().regex(/^[A-Za-z0-9_-]{1,64}$/);
const modelId = z
  .string()
  .min(1)
  .max(512)
  .regex(/^[^\u0000-\u001f\u007f]+$/);
export const capabilitiesSchema = z
  .object({
    streaming: z.boolean().optional(),
    tools: z.boolean().optional(),
    jsonSchema: z.boolean().optional(),
    jsonObject: z.boolean().optional(),
    multimodal: z.boolean().optional(),
    maxOutputTokens: int(1, 131072).optional(),
  })
  .strict();
export const providerSchema = z
  .object({
    id: name,
    type: z.enum(['openai', 'opencode']),
    baseUrl: z.string().url(),
    models: z.array(modelId).min(1).max(256),
    free: z.boolean(),
    authorized: z.boolean().optional(),
    localInference: z.boolean().optional(),
    tokenEnv: z
      .string()
      .regex(/^[A-Z_][A-Z0-9_]{0,127}$/)
      .optional(),
    dailyLimit: int(1, 1000000).optional(),
    minuteLimit: int(1, 10000).optional(),
    capabilities: capabilitiesSchema.optional(),
    qualityRank: int(0, 1000).optional(),
    latencyRank: int(0, 1000).optional(),
    approximate: z.boolean().optional(),
  })
  .strict()
  .superRefine((p, ctx) => {
    const invalid = (message: string) => ctx.addIssue({ code: 'custom', message });
    let u: URL;
    try {
      u = new URL(p.baseUrl);
    } catch {
      invalid('Invalid provider URL');
      return;
    }
    const local = loopback(u);
    if (p.id === 'phaedra' || new Set(p.models).size !== p.models.length)
      invalid('Reserved provider ID or duplicate model');
    if (u.username || u.password || u.search || u.hash || !['http:', 'https:'].includes(u.protocol))
      invalid('Invalid provider URL');
    if (u.hostname === 'opencode.ai' || u.hostname.endsWith('.opencode.ai'))
      invalid('Hosted OpenCode is not a direct gateway endpoint');
    if (!local && u.protocol !== 'https:') invalid('Remote provider requires HTTPS');
    if ((!local || p.localInference === false) && p.authorized !== true)
      invalid('Cloud and relay providers require explicit authorization');
    if (p.localInference === true && !local) invalid('Local inference must be loopback');
    if (p.tokenEnv === 'PHAEDRA_TOKEN') invalid('Gateway token cannot be an upstream credential');
    if (p.type === 'opencode') {
      if (!local || u.pathname.replace(/\/+$/, '') !== '')
        invalid('OpenCode requires a local V2 server root');
      if (p.authorized !== true || p.localInference !== false || !p.tokenEnv)
        invalid('OpenCode requires authorization, server password and cloud classification');
      if (p.models.some((m) => !/^[-\w.]+\/[^\s/#]+(?:\/[^\s/#]+)*$/.test(m)))
        invalid('OpenCode models must be providerID/modelID');
    }
  });
const publicShape = {
  port: int(0, 65535).optional(),
  maxConcurrent: int(1, 32).optional(),
  maxQueue: int(0, 256).optional(),
  queueTimeoutMs: int(100, 300000).optional(),
  timeoutMs: int(100, 300000).optional(),
  totalTimeoutMs: int(100, 300000).optional(),
  maxAttempts: int(1, 16).optional(),
  allowCloudFallback: z.boolean().optional(),
  captureRequestMetadata: z
    .boolean()
    .optional()
    .describe('Opt in to a process-local window of inference response metadata. Off by default.'),
  providers: z.array(providerSchema).min(1).max(64),
  routes: z.record(z.string().regex(/^phaedra\/[a-z0-9_-]+$/), z.array(modelId).min(1).max(256)).optional(),
};
export const publicConfigSchema = z.object(publicShape).strict();
export const configSchema = z
  .object({
    ...publicShape,
    token: z.string().min(24).max(512),
    stateFile: z.string().min(1).optional(),
    legacyStateFile: z.string().min(1).optional(),
  })
  .strict();
export type ProviderConfig = z.infer<typeof providerSchema>;
export type PublicConfig = z.infer<typeof publicConfigSchema>;
export type GatewayConfig = z.infer<typeof configSchema>;
export function validateConfig(input: unknown): GatewayConfig {
  const c = configSchema.safeParse(input);
  if (!c.success)
    throw new Error(
      'Invalid gateway configuration: ' +
        c.error.issues.map((i) => i.path.join('.') + ': ' + i.message).join('; '),
    );
  const ids = c.data.providers.map((p) => p.id);
  if (new Set(ids).size !== ids.length) throw Error('Duplicate provider ID');
  return c.data;
}
export const contentPartSchema = z.discriminatedUnion('type', [
  z.object({ type: z.literal('text'), text: z.string() }).passthrough(),
  z
    .object({
      type: z.literal('image_url'),
      image_url: z.object({ url: z.string().min(1), detail: z.string().optional() }).passthrough(),
    })
    .passthrough(),
]);
export const toolCallSchema = z
  .object({
    id: z.string().min(1),
    type: z.literal('function'),
    function: z.object({ name, arguments: z.string() }).passthrough(),
  })
  .passthrough();
export const messageSchema = z
  .object({
    role: z.enum(['system', 'developer', 'user', 'assistant', 'tool']),
    content: z.union([z.string(), z.array(contentPartSchema).min(1), z.null()]).optional(),
    name: z.string().optional(),
    tool_calls: z.array(toolCallSchema).min(1).optional(),
    tool_call_id: z.string().min(1).optional(),
  })
  .strict();
export const formatSchema = z
  .object({
    type: z.enum(['text', 'json_object', 'json_schema']),
    json_schema: z
      .object({
        name,
        schema: z.record(z.string(), z.unknown()),
        strict: z.boolean().optional(),
        description: z.string().optional(),
      })
      .passthrough()
      .optional(),
  })
  .passthrough()
  .refine((v) => v.type !== 'json_schema' || !!v.json_schema);
export const toolSchema = z
  .object({
    type: z.literal('function'),
    function: z
      .object({
        name,
        parameters: z.record(z.string(), z.unknown()).optional(),
        description: z.string().optional(),
        strict: z.boolean().optional(),
      })
      .passthrough(),
  })
  .passthrough();
export const chatSchema = z
  .object({
    model: modelId,
    messages: z.array(messageSchema).min(1).max(1024),
    stream: z.boolean().optional(),
    max_tokens: int(1, 131072).optional(),
    max_completion_tokens: int(1, 131072).optional(),
    temperature: z.number().min(0).max(2).optional(),
    top_p: z.number().min(0).max(1).optional(),
    stop: z.union([z.string().min(1), z.array(z.string().min(1)).max(4)]).optional(),
    response_format: formatSchema.optional(),
    tools: z.array(toolSchema).max(128).optional(),
    tool_choice: z
      .union([
        z.enum(['auto', 'none', 'required']),
        z.object({ type: z.literal('function'), function: z.object({ name }).strict() }).strict(),
      ])
      .optional(),
    parallel_tool_calls: z.boolean().optional(),
    seed: z.number().int().optional(),
    frequency_penalty: z.number().min(-2).max(2).optional(),
    presence_penalty: z.number().min(-2).max(2).optional(),
    n: z.literal(1).optional(),
    stream_options: z.object({ include_usage: z.boolean() }).strict().optional(),
    reasoning_effort: z.enum(['none', 'minimal', 'low', 'medium', 'high', 'xhigh']).optional(),
  })
  .strict()
  .superRefine((b, ctx) => {
    const invalid = (message: string) => ctx.addIssue({ code: 'custom', message });
    if (b.max_tokens !== undefined && b.max_completion_tokens !== undefined)
      invalid('Specify only one output token limit');
    if (b.stream_options && b.stream !== true) invalid('stream_options requires streaming');
    if (new Set(b.tools?.map((t) => t.function.name)).size !== (b.tools?.length ?? 0))
      invalid('Duplicate tool name');
    const choice = b.tool_choice;
    if (typeof choice === 'object' && !b.tools?.some((t) => t.function.name === choice.function.name))
      invalid('Unknown chosen tool');
    const ids = new Set<string>(),
      pending = new Set<string>();
    for (const m of b.messages) {
      if (pending.size && m.role !== 'tool') invalid('Missing tool result');
      if (m.role === 'tool') {
        if (
          !m.tool_call_id ||
          !pending.delete(m.tool_call_id) ||
          typeof m.content !== 'string' ||
          m.tool_calls
        )
          invalid('Unexpected tool result');
        continue;
      }
      if (m.tool_call_id) invalid('Unexpected tool_call_id');
      if (
        typeof m.content !== 'string' &&
        !Array.isArray(m.content) &&
        !(m.role === 'assistant' && m.tool_calls?.length)
      )
        invalid('Invalid message content');
      if (Array.isArray(m.content) && m.content.some((p) => p.type === 'image_url') && m.role !== 'user')
        invalid('Images require a user message');
      if (m.tool_calls) {
        if (m.role !== 'assistant') invalid('Invalid tool call role');
        for (const t of m.tool_calls) {
          if (ids.has(t.id)) invalid('Duplicate tool call ID');
          ids.add(t.id);
          pending.add(t.id);
        }
      }
    }
    if (pending.size) invalid('Missing tool result');
  });
export type ChatRequest = z.infer<typeof chatSchema>;
export type Message = z.infer<typeof messageSchema>;
export type RoutingRequest = Pick<
  ChatRequest,
  'messages' | 'stream' | 'tools' | 'response_format' | 'max_tokens' | 'max_completion_tokens'
>;
export const usageSchema = z
  .object({
    prompt_tokens: z.number().int().nonnegative().optional(),
    completion_tokens: z.number().int().nonnegative().optional(),
  })
  .passthrough();
export type TokenUsage = z.infer<typeof usageSchema>;
export const completionSchema = z
  .object({
    id: z.string().optional(),
    model: z.string().optional(),
    choices: z
      .array(
        z
          .object({
            finish_reason: z.string().nullable().optional(),
            message: z
              .object({
                role: z.literal('assistant'),
                content: z.string().nullable().optional(),
                tool_calls: z.array(toolCallSchema).nullable().optional(),
              })
              .passthrough(),
          })
          .passthrough()
          .refine(
            ({ message, finish_reason }) =>
              typeof message.content === 'string' ||
              !!message.tool_calls?.length ||
              finish_reason === 'length' ||
              finish_reason === 'content_filter',
            { path: ['message', 'content'] },
          ),
      )
      .length(1),
    usage: usageSchema.nullable().optional(),
  })
  .passthrough();
export type ChatCompletion = z.infer<typeof completionSchema>;
export type FetchLike = (url: string, init?: RequestInit) => Promise<Response>;
