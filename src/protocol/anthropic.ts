import { z } from 'zod';
import { randomUUID } from 'node:crypto';
import {
  fail,
  record,
  type ChatRequest,
  type Message,
  type ChatCompletion,
  type TokenUsage,
} from '../contracts.ts';
import { validateChat, integer, sseData, parseFrame, type Emit } from './openai.ts';
export { sseData } from './openai.ts';
const bad = (message: string) => fail(400, message);
const upstream = (message: string) => fail(502, message, 'upstream_error');
const textBlock = z.object({ type: z.literal('text'), text: z.string() }).strict();
const textOnly = z.union([z.string(), z.array(textBlock)]);
const image = z
  .object({
    type: z.literal('image'),
    source: z.discriminatedUnion('type', [
      z
        .object({
          type: z.literal('base64'),
          media_type: z.enum(['image/jpeg', 'image/png', 'image/gif', 'image/webp']),
          data: z.string(),
        })
        .strict(),
      z.object({ type: z.literal('url'), url: z.string().regex(/^https:\/\//) }).strict(),
    ]),
  })
  .strict();
const toolUse = z
  .object({
    type: z.literal('tool_use'),
    id: z.string(),
    name: z.string(),
    input: z.record(z.string(), z.unknown()),
  })
  .strict();
const toolResult = z
  .object({
    type: z.literal('tool_result'),
    tool_use_id: z.string(),
    content: textOnly.optional(),
    is_error: z.boolean().optional(),
  })
  .strict();
const block = z.discriminatedUnion('type', [textBlock, image, toolUse, toolResult]);
export const anthropicRequestSchema = z
  .object({
    model: z.string(),
    messages: z
      .array(
        z
          .object({
            role: z.enum(['user', 'assistant']),
            content: z.union([z.string(), z.array(block).min(1)]),
          })
          .strict(),
      )
      .min(1),
    system: textOnly.optional(),
    max_tokens: z.number().int().min(1).max(131072),
    temperature: z.number().optional(),
    top_p: z.number().optional(),
    stop_sequences: z.array(z.string()).optional(),
    stream: z.boolean().optional(),
    tools: z
      .array(
        z
          .object({
            name: z.string(),
            description: z.string().optional(),
            input_schema: z.record(z.string(), z.unknown()),
            strict: z.boolean().optional(),
          })
          .strict(),
      )
      .optional(),
    tool_choice: z
      .object({
        type: z.enum(['tool', 'auto', 'any', 'none']),
        name: z.string().optional(),
        disable_parallel_tool_use: z.boolean().optional(),
      })
      .strict()
      .optional(),
  })
  .strict();
const toText = (content: z.infer<typeof textOnly>) =>
  typeof content === 'string' ? content : content.map((x) => x.text).join('\n');
export function anthropicIn(input: unknown): ChatRequest {
  const parsed = anthropicRequestSchema.safeParse(input);
  if (!parsed.success) throw bad('Unsupported Anthropic parameter or invalid request');
  const b = parsed.data,
    messages: Message[] = [];
  if (b.system !== undefined) messages.push({ role: 'system', content: toText(b.system) });
  for (const m of b.messages) {
    if (typeof m.content === 'string') {
      messages.push({ role: m.role, content: m.content });
      continue;
    }
    if (m.role === 'assistant') {
      const text: string[] = [],
        calls: NonNullable<Message['tool_calls']> = [];
      let seenTool = false;
      for (const x of m.content) {
        if (x.type === 'text' && !seenTool) text.push(x.text);
        else if (x.type === 'tool_use') {
          seenTool = true;
          calls.push({
            id: x.id,
            type: 'function',
            function: { name: x.name, arguments: JSON.stringify(x.input) },
          });
        } else throw bad('Unsupported assistant block or block ordering');
      }
      messages.push({
        role: 'assistant',
        content: text.length ? text.join('\n') : null,
        ...(calls.length ? { tool_calls: calls } : {}),
      });
    } else {
      const parts: Exclude<Message['content'], string | null | undefined> = [];
      let seenUser = false;
      for (const x of m.content) {
        if (x.type === 'tool_result' && !seenUser) {
          const content = x.content === undefined ? '' : toText(x.content);
          messages.push({
            role: 'tool',
            tool_call_id: x.tool_use_id,
            content: x.is_error ? 'Tool reported an error:\n' + content : content,
          });
        } else if (x.type === 'text') {
          seenUser = true;
          parts.push(x);
        } else if (x.type === 'image') {
          seenUser = true;
          const s = x.source;
          parts.push({
            type: 'image_url',
            image_url: { url: s.type === 'base64' ? 'data:' + s.media_type + ';base64,' + s.data : s.url },
          });
        } else throw bad('Unsupported user block or block ordering');
      }
      if (parts.length)
        messages.push({
          role: 'user',
          content: parts.every((p) => p.type === 'text')
            ? parts.map((p) => (p.type === 'text' ? p.text : '')).join('\n')
            : parts,
        });
    }
  }
  const chat: ChatRequest = { model: b.model, messages, max_tokens: b.max_tokens };
  if (b.temperature !== undefined) chat.temperature = b.temperature;
  if (b.top_p !== undefined) chat.top_p = b.top_p;
  if (b.stream !== undefined) chat.stream = b.stream;
  if (b.stop_sequences !== undefined) chat.stop = b.stop_sequences;
  if (b.tools !== undefined)
    chat.tools = b.tools.map((t) => ({
      type: 'function',
      function: { name: t.name, parameters: t.input_schema, description: t.description, strict: t.strict },
    }));
  if (b.tool_choice) {
    const c = b.tool_choice;
    if (c.type === 'tool') {
      if (!c.name) throw bad('Tool name required');
      chat.tool_choice = { type: 'function', function: { name: c.name } };
    } else chat.tool_choice = c.type === 'any' ? 'required' : c.type;
    if (c.disable_parallel_tool_use !== undefined) chat.parallel_tool_calls = !c.disable_parallel_tool_use;
  }
  return validateChat(chat);
}
const count = (v: unknown) => (typeof v === 'number' && Number.isSafeInteger(v) && v >= 0 ? v : 0);
export function stopReason(finish: string | null | undefined, calls = false) {
  if (finish === 'length') return 'max_tokens';
  if (finish === 'tool_calls' || calls) return 'tool_use';
  if (finish === 'stop') return 'end_turn';
  if (finish === 'content_filter') return 'refusal';
  throw upstream('Unsupported upstream stop reason');
}
function parseInput(input: string): Record<string, unknown> {
  try {
    const v: unknown = JSON.parse(input);
    if (!record(v)) throw Error('not object');
    return v;
  } catch {
    throw upstream('Invalid tool JSON');
  }
}
type OutputBlock =
  | { type: 'text'; text: string }
  | { type: 'tool_use'; id: string; name: string; input: Record<string, unknown> };
export function anthropicOut(data: ChatCompletion, model: string) {
  const x = data.choices[0],
    m = x.message,
    content: OutputBlock[] = [];
  if (typeof m.content === 'string' && m.content.length) content.push({ type: 'text', text: m.content });
  for (const t of m.tool_calls ?? [])
    content.push({
      type: 'tool_use',
      id: t.id,
      name: t.function.name,
      input: parseInput(t.function.arguments),
    });
  if (!content.length && typeof m.content === 'string') content.push({ type: 'text', text: m.content });
  return {
    id: 'msg_' + randomUUID(),
    type: 'message',
    role: 'assistant',
    model,
    content,
    stop_reason: stopReason(x.finish_reason, !!m.tool_calls?.length),
    stop_sequence: null,
    usage: {
      input_tokens: count(data.usage?.prompt_tokens),
      output_tokens: count(data.usage?.completion_tokens),
    },
  };
}
export const event = (type: string, body: Record<string, unknown> = {}) =>
  'event: ' + type + '\ndata: ' + JSON.stringify({ type, ...body }) + '\n\n';
export async function bridgeAnthropic(
  body: ReadableStream<Uint8Array> | null,
  model: string,
  emit: Emit<string>,
): Promise<TokenUsage | undefined> {
  let opened = false,
    textIndex = -1,
    index = 0,
    finish: string | null = null,
    usage: TokenUsage | undefined,
    done = false;
  const calls = new Map<number, { id: string; name: string; input: string }>();
  const start = async () => {
    if (opened) return;
    opened = true;
    await emit(
      event('message_start', {
        message: {
          id: 'msg_' + randomUUID(),
          type: 'message',
          role: 'assistant',
          model,
          content: [],
          stop_reason: null,
          stop_sequence: null,
          usage: { input_tokens: 0, output_tokens: 0 },
        },
      }),
    );
  };
  for await (const value of sseData(body)) {
    if (value === '[DONE]') {
      done = true;
      break;
    }
    const frame = parseFrame(value);
    if (frame.usage) usage = frame.usage;
    const choice = frame.choices?.[0];
    if (!choice) continue;
    if (choice.index !== undefined && choice.index !== 0) throw upstream('Unexpected choice index');
    if (finish) throw upstream('Delta after finish reason');
    const d = choice.delta ?? {};
    if (typeof d.content === 'string' && d.content.length) {
      await start();
      if (textIndex < 0) {
        textIndex = index++;
        await emit(
          event('content_block_start', { index: textIndex, content_block: { type: 'text', text: '' } }),
        );
      }
      await emit(
        event('content_block_delta', { index: textIndex, delta: { type: 'text_delta', text: d.content } }),
      );
    }
    for (const t of d.tool_calls ?? []) {
      if (!integer(t.index, 0, 127)) throw upstream('Invalid tool index');
      const c = calls.get(t.index) ?? { id: '', name: '', input: '' };
      if (t.id) {
        if (c.id && c.id !== t.id) throw upstream('Changing tool ID');
        c.id = t.id;
      }
      if (t.function?.name) c.name += t.function.name;
      if (t.function?.arguments) c.input += t.function.arguments;
      calls.set(t.index, c);
    }
    if (choice.finish_reason) finish = choice.finish_reason;
  }
  if (!done || !finish) throw upstream('Incomplete provider stream');
  await start();
  if (textIndex >= 0) await emit(event('content_block_stop', { index: textIndex }));
  for (const c of [...calls.entries()].sort((a, b) => a[0] - b[0]).map(([, v]) => v)) {
    if (!c.id || !/^[A-Za-z0-9_-]{1,64}$/.test(c.name)) throw upstream('Invalid streamed tool');
    parseInput(c.input);
    const i = index++;
    await emit(
      event('content_block_start', {
        index: i,
        content_block: { type: 'tool_use', id: c.id, name: c.name, input: {} },
      }),
    );
    await emit(
      event('content_block_delta', { index: i, delta: { type: 'input_json_delta', partial_json: c.input } }),
    );
    await emit(event('content_block_stop', { index: i }));
  }
  await emit(
    event('message_delta', {
      delta: { stop_reason: stopReason(finish, calls.size > 0), stop_sequence: null },
      usage: { input_tokens: count(usage?.prompt_tokens), output_tokens: count(usage?.completion_tokens) },
    }),
  );
  await emit(event('message_stop'));
  return usage;
}
