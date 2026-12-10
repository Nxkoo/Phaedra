import { z } from 'zod';
import {
  chatSchema,
  completionSchema,
  fail,
  record,
  usageSchema,
  type ChatRequest,
  type ChatCompletion,
  type TokenUsage,
} from '../contracts.ts';

export const integer = (v: unknown, min: number, max: number): v is number =>
  typeof v === 'number' && Number.isInteger(v) && v >= min && v <= max;
export function validateChat(input: unknown): ChatRequest {
  const r = chatSchema.safeParse(input);
  if (!r.success)
    throw fail(
      400,
      'Invalid chat request: ' + r.error.issues.map((i) => i.path.join('.') + ': ' + i.message).join('; '),
    );
  return input as ChatRequest;
}
export function validateCompletion(input: unknown): ChatCompletion {
  if (record(input)) {
    const choice = Array.isArray(input.choices) ? input.choices[0] : null;
    if (
      input.error != null ||
      (record(choice) && (choice.error != null || choice.finish_reason === 'error'))
    ) {
      throw fail(502, 'Provider reported a completion error', 'upstream_error');
    }
  }
  const r = completionSchema.safeParse(input);
  if (!r.success) {
    const field = r.error.issues[0]?.path.join('.') || 'body';
    throw fail(502, 'Invalid upstream completion: ' + field, 'upstream_error');
  }
  return input as ChatCompletion;
}
export async function readBounded(
  body: ReadableStream<Uint8Array> | null,
  maxBytes: number,
  status = 502,
): Promise<string> {
  if (!body) throw fail(status, 'Missing request or provider body', 'upstream_error');
  const reader = body.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;
  try {
    while (true) {
      const next = await reader.read();
      if (next.done) break;
      total += next.value.byteLength;
      if (total > maxBytes) {
        await reader.cancel();
        throw fail(status === 400 ? 413 : 502, 'Body exceeds limit', 'upstream_error');
      }
      chunks.push(next.value);
    }
    return new TextDecoder('utf-8', { fatal: true }).decode(Buffer.concat(chunks));
  } finally {
    reader.releaseLock();
  }
}
export async function readJSON(response: Response, maxBytes = 4 * 1024 * 1024): Promise<unknown> {
  const text = await readBounded(response.body, maxBytes);
  try {
    return JSON.parse(text);
  } catch {
    throw fail(502, 'Invalid provider JSON', 'upstream_error');
  }
}
export async function readRequest(request: Request): Promise<unknown> {
  if (!request.headers.get('content-type')?.startsWith('application/json'))
    throw fail(415, 'Expected application/json');
  const text = await readBounded(request.body, 1024 * 1024, 400);
  try {
    return JSON.parse(text);
  } catch {
    throw fail(400, 'Invalid JSON');
  }
}
const errorShape = z.object({
  error: z.object({ code: z.string().optional(), message: z.string().optional() }),
});
export async function readProviderError(response: Response, chat: ChatRequest) {
  if (!chat.response_format || ![400, 422].includes(response.status)) {
    await response.body?.cancel();
    return null;
  }
  try {
    const result = errorShape.safeParse(await readJSON(response, 65536));
    if (!result.success) return null;
    const combined = (result.data.error.code ?? '') + ' ' + (result.data.error.message ?? '');
    if (
      /response_format|json_schema|json schema/i.test(combined) &&
      /not support|unsupported|unrecognized|unknown parameter|unknown field/i.test(combined)
    )
      return { code: 'response_format_unsupported', message: 'response_format unsupported by provider' };
    if (
      /json_schema|json schema|schema|\$defs/i.test(combined) &&
      /invalid|failed to parse|not of type|unsupported keyword|unknown/i.test(combined)
    )
      return { code: 'invalid_json_schema', message: 'Provider rejected invalid JSON schema' };
  } catch {}
  return null;
}
export type Emit<T> = (value: T) => unknown | Promise<unknown>;
export const frameSchema = z
  .object({
    error: z.unknown().optional(),
    usage: usageSchema.nullable().optional(),
    choices: z
      .array(
        z
          .object({
            index: z.number().int().optional(),
            finish_reason: z.string().nullable().optional(),
            delta: z
              .object({
                content: z.string().nullable().optional(),
                tool_calls: z
                  .array(
                    z
                      .object({
                        index: z.number().int(),
                        id: z.string().optional(),
                        function: z
                          .object({ name: z.string().optional(), arguments: z.string().optional() })
                          .passthrough()
                          .optional(),
                      })
                      .passthrough(),
                  )
                  .optional(),
              })
              .passthrough()
              .optional(),
          })
          .passthrough(),
      )
      .optional(),
  })
  .passthrough();
export type StreamFrame = z.infer<typeof frameSchema>;
export function parseFrame(raw: string): StreamFrame {
  try {
    const frame = frameSchema.parse(JSON.parse(raw));
    if (frame.error) throw Error('Provider error');
    return frame;
  } catch {
    throw fail(502, 'Malformed or failed provider SSE', 'upstream_error');
  }
}
export async function* sseData(
  body: ReadableStream<Uint8Array> | null,
  maxBytes = 16 * 1024 * 1024,
): AsyncGenerator<string> {
  if (!body) throw fail(502, 'Missing provider stream', 'upstream_error');
  const reader = body.getReader();
  const decoder = new TextDecoder('utf-8', { fatal: true });
  let buf = '',
    data: string[] = [],
    bytes = 0;
  const lineValue = (line: string) => {
    if (line.startsWith('data:')) data.push(line.slice(5).replace(/^ /, ''));
    else if (line === '') {
      const value = data.length ? data.join('\n') : null;
      data = [];
      return value;
    }
    return null;
  };
  let completed = false;
  try {
    while (true) {
      const next = await reader.read();
      if (next.done) {
        completed = true;
        break;
      }
      bytes += next.value.byteLength;
      if (bytes > maxBytes) throw fail(502, 'Provider stream exceeds limit', 'upstream_error');
      buf += decoder.decode(next.value, { stream: true });
      let nl: number;
      while ((nl = buf.indexOf('\n')) >= 0) {
        const value = lineValue(buf.slice(0, nl).replace(/\r$/, ''));
        buf = buf.slice(nl + 1);
        if (value !== null) yield value;
      }
    }
    buf += decoder.decode();
    if (buf) {
      const value = lineValue(buf.replace(/\r$/, ''));
      if (value !== null) yield value;
    }
    if (data.length) yield data.join('\n');
  } finally {
    if (!completed)
      try {
        await reader.cancel();
      } catch {}
    reader.releaseLock();
  }
}
export async function relayOpenAI(
  body: ReadableStream<Uint8Array> | null,
  emit: Emit<Uint8Array>,
  maxBytes = 16 * 1024 * 1024,
): Promise<TokenUsage | undefined> {
  if (!body) throw fail(502, 'Missing provider stream', 'upstream_error');
  const reader = body.getReader();
  const decoder = new TextDecoder('utf-8', { fatal: true });
  let bytes = 0,
    buffer = '',
    done = false,
    usage: TokenUsage | undefined,
    completed = false;
  const line = (raw: string) => {
    const s = raw.replace(/\r$/, '');
    if (!s.startsWith('data:')) return;
    const value = s.slice(5).trim();
    if (value === '[DONE]') {
      done = true;
      return;
    }
    if (!value) return;
    if (done) throw fail(502, 'Provider data after completion', 'upstream_error');
    const frame = parseFrame(value);
    if (frame.usage) usage = frame.usage;
  };
  try {
    while (true) {
      const next = await reader.read();
      if (next.done) {
        completed = true;
        break;
      }
      const chunk = next.value;
      bytes += chunk.byteLength;
      if (bytes > maxBytes) throw fail(502, 'Provider stream exceeds limit', 'upstream_error');
      buffer += decoder.decode(chunk, { stream: true });
      let nl: number;
      while ((nl = buffer.indexOf('\n')) >= 0) {
        line(buffer.slice(0, nl));
        buffer = buffer.slice(nl + 1);
      }
      await emit(chunk);
    }
    buffer += decoder.decode();
    if (buffer) line(buffer);
    if (!done) throw fail(502, 'Incomplete provider stream', 'upstream_error');
    return usage;
  } finally {
    if (!completed)
      try {
        await reader.cancel();
      } catch {}
    reader.releaseLock();
  }
}
