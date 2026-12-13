import { z } from 'zod';
import { chatSchema, completionSchema, publicConfigSchema } from '../contracts.ts';
import { anthropicRequestSchema } from '../protocol/anthropic.ts';
import { VERSION } from '../version.ts';
import { activitySchema } from './activity.ts';

type Schema = Record<string, unknown>;

/**
 * Request bodies are generated from the zod schemas the gateway actually validates
 * with, so the reference cannot drift from the code. Cross-field rules that live in
 * refinements (tool-call pairing, single output limit, provider policy) are not
 * expressible in JSON Schema and are described in prose instead.
 */
function fromZod(schema: z.ZodType, io: 'input' | 'output' = 'input'): Schema {
  const { $schema: _, ...rest } = z.toJSONSchema(schema, { io, unrepresentable: 'any' }) as Schema;
  return rest;
}

const ref = (name: string) => ({ $ref: '#/components/schemas/' + name });
const jsonBody = (schema: Schema, description?: string) => ({
  ...(description ? { description } : {}),
  content: { 'application/json': { schema } },
});

const openAIError = (description: string) => jsonBody(ref('OpenAIError'), description);
const anthropicError = (description: string) => jsonBody(ref('AnthropicError'), description);

const commonErrors = (error: (d: string) => unknown) => ({
  '400': error('Malformed JSON or a parameter the gateway does not support'),
  '401': error('Missing or invalid gateway token'),
  '403': error('Request Host is not a loopback address'),
});

const inferenceErrors = (error: (d: string) => unknown) => ({
  ...commonErrors(error),
  '404': error('Unknown model or route'),
  '413': error('Request body larger than 1 MiB'),
  '415': error('Content-Type is not application/json'),
  '422': error('No eligible model supports the requested capabilities'),
  '429': error('Provider quota, cooldown or rate limit reached; may carry `retry-after`'),
  '502': error('Upstream provider failed or returned an invalid response'),
  '503': error('No eligible provider is available (credentials missing, queue full)'),
  '504': error('Gateway deadline (`totalTimeoutMs`) exceeded'),
});

const gatewayModelHeader = {
  'x-gateway-model': {
    description: 'The `provider/model` that served the request',
    schema: { type: 'string' },
  },
  'x-gateway-compatibility': {
    description: 'Set to `text-approximate` when the provider is an OpenCode relay',
    schema: { type: 'string' },
  },
};

const sse = (description: string) => ({
  'text/event-stream': { schema: { type: 'string', description } },
});

const metrics = {
  get: {
    tags: ['Control plane'],
    summary: 'Scheduler state and per-provider usage',
    description: '`/gateway/metrics`, `/gateway/providers` and `/gateway/usage` return the same document.',
    responses: { '200': jsonBody(ref('Metrics')), ...commonErrors(openAIError) },
  },
};

export function openApiDocument() {
  return {
    openapi: '3.1.0',
    info: {
      title: 'Phaedra',
      version: VERSION,
      summary: 'Local-first AI inference gateway',
      description:
        'OpenAI- and Anthropic-compatible inference with model routing across local and authorized providers, ' +
        'plus a read-only control plane.\n\n' +
        'Every endpoint except `/`, `/health`, `/docs` and `/openapi.json` requires the gateway token, ' +
        'sent either as `Authorization: Bearer <token>` or as `x-api-key: <token>`. ' +
        'Print it with `phaedra token`.\n\n' +
        'Requests are only accepted on a loopback Host (`localhost`, `127.0.0.1`, `[::1]`).',
      license: { name: 'MIT', identifier: 'MIT' },
    },
    servers: [{ url: '/', description: 'This gateway' }],
    security: [{ bearerAuth: [] }, { apiKey: [] }],
    tags: [
      { name: 'OpenAI', description: 'OpenAI Chat Completions–compatible API' },
      { name: 'Anthropic', description: 'Anthropic Messages–compatible API' },
      { name: 'Control plane', description: 'Configuration, catalog and metrics used by the console' },
      { name: 'System', description: 'Liveness and API description' },
    ],
    paths: {
      '/health': {
        get: {
          tags: ['System'],
          summary: 'Liveness probe',
          security: [],
          responses: {
            '200': jsonBody({
              type: 'object',
              properties: { status: { const: 'ok' } },
              required: ['status'],
            }),
          },
        },
      },
      '/openapi.json': {
        get: {
          tags: ['System'],
          summary: 'This OpenAPI document',
          security: [],
          responses: { '200': jsonBody({ type: 'object' }) },
        },
      },
      '/v1/models': {
        get: {
          tags: ['OpenAI'],
          summary: 'List routable models',
          description:
            'Every configured `provider/model` plus the virtual `phaedra/*` routes that currently have candidates.',
          responses: { '200': jsonBody(ref('ModelList')), ...commonErrors(openAIError) },
        },
      },
      '/v1/chat/completions': {
        post: {
          tags: ['OpenAI'],
          summary: 'Create a chat completion',
          description:
            '`model` is either a concrete `provider/model` or a virtual route such as `phaedra/free`, ' +
            '`phaedra/local`, `phaedra/fast`, `phaedra/smart`, `phaedra/balanced` or `phaedra/structured`. ' +
            'Free providers fail over to the next candidate on 429/5xx, up to `maxAttempts`.\n\n' +
            'Also enforced: only one of `max_tokens`/`max_completion_tokens`; `stream_options` requires ' +
            '`stream: true`; every assistant `tool_calls` entry must be answered by a `tool` message.',
          requestBody: { required: true, ...jsonBody(ref('ChatCompletionRequest')) },
          responses: {
            '200': {
              description:
                'A completion, or an SSE stream of `chat.completion.chunk` frames when `stream: true`',
              headers: gatewayModelHeader,
              content: {
                'application/json': { schema: ref('ChatCompletion') },
                ...sse('`data: {chat.completion.chunk}` frames terminated by `data: [DONE]`'),
              },
            },
            ...inferenceErrors(openAIError),
          },
        },
      },
      '/v1/messages': {
        post: {
          tags: ['Anthropic'],
          summary: 'Create a message',
          description:
            'Translated to the same routing pipeline as `/v1/chat/completions`. ' +
            'When a provider reports no usage, `x-gateway-usage` is `unknown` (JSON) or ' +
            '`zero-if-unavailable` (stream).',
          requestBody: { required: true, ...jsonBody(ref('AnthropicMessageRequest')) },
          responses: {
            '200': {
              description: 'A message, or Anthropic-style SSE events when `stream: true`',
              headers: {
                ...gatewayModelHeader,
                'x-gateway-usage': { schema: { type: 'string', enum: ['unknown', 'zero-if-unavailable'] } },
              },
              content: {
                'application/json': { schema: ref('AnthropicMessage') },
                ...sse('`message_start`, `content_block_*`, `message_delta`, `message_stop` events'),
              },
            },
            ...inferenceErrors(anthropicError),
          },
        },
      },
      '/gateway/workspace': {
        get: {
          tags: ['Control plane'],
          summary: 'Read the console workspace in one gateway snapshot',
          description:
            'Timestamps are Unix milliseconds. Metrics include persistent usage totals. ' +
            'Activity is separate: set `captureRequestMetadata: true` in gateway.json and restart to keep ' +
            'the last 100 authenticated inference HTTP responses in gateway memory, newest first. ' +
            'Disabled by default. No prompts, completions, client request IDs or error messages are stored in this window. ' +
            'Streaming rows indicate HTTP acceptance only, not delivery of the full stream.',
          responses: {
            '200': jsonBody(ref('Workspace'), 'Current workspace, not cached'),
            ...commonErrors(openAIError),
            '413': openAIError(
              'Combined response exceeds 4 MiB. Read metrics, catalog and config separately.',
            ),
          },
        },
      },
      '/gateway/config': {
        get: {
          tags: ['Control plane'],
          summary: 'Active configuration (secrets removed)',
          responses: { '200': jsonBody(ref('GatewayConfig')), ...commonErrors(openAIError) },
        },
      },
      '/gateway/config/validate': {
        post: {
          tags: ['Control plane'],
          summary: 'Validate a configuration draft',
          description:
            'Checks a draft against schema and gateway policy without applying it. ' +
            'To apply, save it as `gateway.json` and restart.',
          requestBody: { required: true, ...jsonBody(ref('GatewayConfig')) },
          responses: {
            '200': jsonBody({
              type: 'object',
              properties: {
                valid: { const: true },
                models: { type: 'array', items: { type: 'string' } },
                config: ref('GatewayConfig'),
                apply: { type: 'string' },
              },
              required: ['valid', 'models', 'config', 'apply'],
            }),
            ...commonErrors(openAIError),
          },
        },
      },
      '/gateway/catalog': {
        get: {
          tags: ['Control plane'],
          summary: 'Models and virtual routes',
          responses: { '200': jsonBody(ref('Catalog')), ...commonErrors(openAIError) },
        },
      },
      '/gateway/shutdown': {
        post: {
          tags: ['Control plane'],
          summary: 'Stop the gateway gracefully',
          description:
            'Replies 202, then stops accepting connections, drains in-flight requests and exits. ' +
            'Used by `phaedra stop`. Only available when the gateway runs under the `phaedra` CLI.',
          responses: {
            '202': jsonBody({
              type: 'object',
              properties: { status: { const: 'stopping' } },
              required: ['status'],
            }),
            ...commonErrors(openAIError),
          },
        },
      },
      '/metrics': {
        get: {
          tags: ['System'],
          summary: 'Prometheus metrics',
          description:
            'Text exposition format: HTTP requests and latency by route, scheduler gauges, and per-provider ' +
            'attempts, failures, tokens and cooldowns from the usage ledger. Requires the gateway token; ' +
            'configure your scraper with `authorization: Bearer <token>`.',
          responses: {
            '200': {
              description: 'Prometheus text format 0.0.4',
              content: { 'text/plain': { schema: { type: 'string' } } },
            },
            ...commonErrors(openAIError),
          },
        },
      },
      '/gateway/metrics': metrics,
      '/gateway/providers': metrics,
      '/gateway/usage': metrics,
    },
    components: {
      securitySchemes: {
        bearerAuth: { type: 'http', scheme: 'bearer', description: 'Gateway token (OpenAI clients)' },
        apiKey: {
          type: 'apiKey',
          in: 'header',
          name: 'x-api-key',
          description: 'Gateway token (Anthropic clients)',
        },
      },
      schemas: {
        ChatCompletionRequest: fromZod(chatSchema),
        ChatCompletion: fromZod(completionSchema, 'output'),
        AnthropicMessageRequest: fromZod(anthropicRequestSchema),
        GatewayConfig: fromZod(publicConfigSchema),
        Workspace: {
          type: 'object',
          properties: {
            version: { type: 'string' },
            startedAt: { type: 'integer', description: 'Gateway instance start (Unix milliseconds)' },
            observedAt: { type: 'integer', description: 'Snapshot time (Unix milliseconds)' },
            metrics: ref('Metrics'),
            catalog: ref('Catalog'),
            config: ref('GatewayConfig'),
            activity: fromZod(activitySchema, 'output'),
          },
          required: ['version', 'startedAt', 'observedAt', 'metrics', 'catalog', 'config', 'activity'],
          additionalProperties: false,
        },
        AnthropicMessage: {
          type: 'object',
          properties: {
            id: { type: 'string' },
            type: { const: 'message' },
            role: { const: 'assistant' },
            model: { type: 'string' },
            content: {
              type: 'array',
              items: {
                oneOf: [
                  {
                    type: 'object',
                    properties: { type: { const: 'text' }, text: { type: 'string' } },
                    required: ['type', 'text'],
                  },
                  {
                    type: 'object',
                    properties: {
                      type: { const: 'tool_use' },
                      id: { type: 'string' },
                      name: { type: 'string' },
                      input: { type: 'object' },
                    },
                    required: ['type', 'id', 'name', 'input'],
                  },
                ],
              },
            },
            stop_reason: { type: ['string', 'null'] },
            stop_sequence: { type: 'null' },
            usage: {
              type: 'object',
              properties: { input_tokens: { type: 'integer' }, output_tokens: { type: 'integer' } },
            },
          },
          required: ['id', 'type', 'role', 'model', 'content', 'stop_reason', 'usage'],
        },
        ModelList: {
          type: 'object',
          properties: {
            object: { const: 'list' },
            data: {
              type: 'array',
              items: {
                type: 'object',
                properties: {
                  id: { type: 'string', examples: ['ollama/llama3.2', 'phaedra/free'] },
                  object: { const: 'model' },
                  created: { type: 'integer' },
                  owned_by: { const: 'phaedra' },
                },
                required: ['id', 'object', 'created', 'owned_by'],
              },
            },
          },
          required: ['object', 'data'],
        },
        Catalog: {
          type: 'object',
          properties: {
            models: {
              type: 'array',
              items: {
                type: 'object',
                properties: {
                  id: { type: 'string' },
                  provider: { type: 'string' },
                  free: { type: 'boolean' },
                  localInference: { type: 'boolean' },
                  type: { type: 'string', enum: ['openai', 'opencode'] },
                  capabilities: { type: 'object' },
                },
              },
            },
            routes: {
              type: 'array',
              items: {
                type: 'object',
                properties: {
                  id: { type: 'string' },
                  candidates: { type: 'array', items: { type: 'string' } },
                },
              },
            },
          },
        },
        Metrics: {
          type: 'object',
          properties: {
            active: { type: 'integer' },
            scheduler: {
              type: 'object',
              properties: {
                active: { type: 'integer' },
                queued: { type: 'integer' },
                maxConcurrent: { type: 'integer' },
                maxQueue: { type: 'integer' },
              },
            },
            metricsWriteFailed: { type: 'boolean' },
            providers: { type: 'array', items: { type: 'object' } },
          },
        },
        OpenAIError: {
          type: 'object',
          properties: {
            error: {
              type: 'object',
              properties: {
                message: { type: 'string' },
                type: { type: 'string' },
                code: { type: 'string' },
              },
              required: ['message', 'type', 'code'],
            },
          },
          required: ['error'],
        },
        AnthropicError: {
          type: 'object',
          properties: {
            type: { const: 'error' },
            error: {
              type: 'object',
              properties: {
                type: {
                  type: 'string',
                  enum: ['invalid_request_error', 'authentication_error', 'rate_limit_error', 'api_error'],
                },
                message: { type: 'string' },
              },
              required: ['type', 'message'],
            },
          },
          required: ['type', 'error'],
        },
      },
    },
  };
}
