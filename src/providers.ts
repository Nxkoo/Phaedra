import { randomUUID } from 'node:crypto';
import { z } from 'zod';
import { fail, type ProviderConfig, type ChatRequest, type FetchLike } from './contracts.ts';
import { readJSON } from './protocol/openai.ts';

export function supports(p: ProviderConfig, chat: ChatRequest) {
  if (p.type !== 'opencode') return true;
  if (
    chat.stream ||
    chat.messages.some((m) => typeof m.content !== 'string' || m.tool_calls || m.role === 'tool') ||
    chat.tools?.length ||
    (chat.tool_choice && chat.tool_choice !== 'none')
  )
    return false;
  const unsupported = [
    'top_p',
    'stop',
    'seed',
    'frequency_penalty',
    'presence_penalty',
    'parallel_tool_calls',
    'stream_options',
    'reasoning_effort',
  ] as const;
  if (unsupported.some((k) => chat[k] !== undefined)) return false;
  if (chat.response_format?.type === 'json_schema') return false;
  if (
    !p.approximate &&
    (['max_tokens', 'max_completion_tokens', 'temperature', 'response_format'] as const).some(
      (k) => chat[k] !== undefined,
    )
  )
    return false;
  return !chat.response_format || ['text', 'json_object'].includes(chat.response_format.type);
}
const wrapper = z.object({
  _tag: z.literal('ProviderRequestError'),
  reason: z.string().optional(),
  status: z.number().int(),
  retryAfterMs: z.number().nonnegative().finite().optional(),
});
export async function normalizeOpenCodeError(response: Response): Promise<Response> {
  if (response.status !== 502) return response;
  let parsed: unknown;
  try {
    parsed = await readJSON(response, 65536);
  } catch {
    return new Response(null, { status: 502 });
  }
  const r = wrapper.safeParse(parsed);
  if (!r.success) return new Response(null, { status: 502 });
  const e = r.data;
  if (e.status === 429 && e.reason === 'rate_limit') {
    const seconds = Math.ceil(Math.min(e.retryAfterMs ?? 5000, 86400000) / 1000);
    return Response.json(
      { error: { code: 'rate_limit_error', message: 'OpenCode provider rate limit reached' } },
      { status: 429, headers: { 'retry-after': String(seconds) } },
    );
  }
  if ([400, 401, 403, 404, 422].includes(e.status))
    return Response.json(
      { error: { code: 'upstream_error', message: 'OpenCode provider rejected request' } },
      { status: e.status },
    );
  return new Response(null, { status: 502 });
}
interface ProviderRequest {
  p: ProviderConfig;
  model: string;
  chat: ChatRequest;
  secret?: string;
  signal?: AbortSignal;
  fetcher: FetchLike;
}
const generated = z.object({ data: z.object({ text: z.string() }) });
export async function requestProvider({
  p,
  model,
  chat,
  secret,
  signal,
  fetcher,
}: ProviderRequest): Promise<Response> {
  const root = p.baseUrl.replace(/\/+$/, '');
  const headers: Record<string, string> = { 'content-type': 'application/json' };
  if (p.type === 'openai') {
    if (secret) headers.authorization = 'Bearer ' + secret;
    return fetcher(root + '/chat/completions', {
      method: 'POST',
      headers,
      body: JSON.stringify({ ...chat, model }),
      signal,
      redirect: 'error',
    });
  }
  if (!supports(p, chat)) throw fail(422, 'OpenCode does not support this request');
  if (!secret) throw fail(503, 'Provider credential missing', 'upstream_error');
  const split = model.indexOf('/'),
    providerID = model.slice(0, split),
    id = model.slice(split + 1);
  const max = chat.max_tokens ?? chat.max_completion_tokens;
  const prompt =
    'Complete the supplied conversation as the assistant. Respect the system/developer instructions in the conversation. Return only the assistant response, without role labels.' +
    (max ? ' Aim for no more than ' + max + ' output tokens (advisory).' : '') +
    (chat.temperature !== undefined
      ? ' Requested sampling temperature ' + chat.temperature + ' is advisory only.'
      : '') +
    (chat.response_format?.type === 'json_object'
      ? ' Return exactly one valid JSON object without Markdown.'
      : '') +
    '\nConversation JSON:\n' +
    JSON.stringify(chat.messages.map(({ role, content }) => ({ role, content })));
  headers.authorization = 'Basic ' + Buffer.from('opencode:' + secret).toString('base64');
  const res = await fetcher(root + '/api/experimental/generate/text', {
    method: 'POST',
    headers,
    body: JSON.stringify({ prompt, model: { providerID, id } }),
    signal,
    redirect: 'error',
  });
  if (!res.ok) return normalizeOpenCodeError(res);
  const data = generated.safeParse(await readJSON(res));
  if (!data.success) throw fail(502, 'Invalid OpenCode V2 response', 'upstream_error');
  const content = data.data.data.text;
  if (chat.response_format?.type === 'json_object') {
    try {
      const v = JSON.parse(content);
      if (!v || typeof v !== 'object' || Array.isArray(v)) throw Error('not object');
    } catch {
      throw fail(502, 'OpenCode returned invalid JSON object', 'upstream_error');
    }
  }
  return Response.json({
    id: 'chatcmpl-' + randomUUID(),
    object: 'chat.completion',
    created: Math.floor(Date.now() / 1000),
    model,
    choices: [{ index: 0, message: { role: 'assistant', content }, finish_reason: 'stop' }],
  });
}
