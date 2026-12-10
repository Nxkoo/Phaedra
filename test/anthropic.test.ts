import test from './helpers.ts';
import assert from 'node:assert/strict';
import { anthropicIn, anthropicOut, bridgeAnthropic, sseData } from '../src/protocol/anthropic.ts';
const request = { model: 'p/m', max_tokens: 100, messages: [{ role: 'user', content: 'Hello' }] };
test('Anthropic text and tool roundtrip', () => {
  const chat = anthropicIn({
    ...request,
    system: [{ type: 'text', text: 'Rules' }],
    tools: [{ name: 'observe', input_schema: { type: 'object' } }],
    tool_choice: { type: 'any' },
    messages: [
      ...request.messages,
      { role: 'assistant', content: [{ type: 'tool_use', id: 'c1', name: 'observe', input: { a: 1 } }] },
      {
        role: 'user',
        content: [
          { type: 'tool_result', tool_use_id: 'c1', content: 'ok' },
          { type: 'text', text: 'Continue' },
        ],
      },
    ],
  });
  assert.equal(chat.tool_choice, 'required');
  assert.equal(chat.messages[2].tool_calls?.[0]?.id, 'c1');
  assert.equal(chat.messages[3].role, 'tool');
  const m = anthropicOut(
    {
      choices: [
        {
          finish_reason: 'tool_calls',
          message: {
            role: 'assistant',
            content: null,
            tool_calls: [{ id: 'c1', type: 'function', function: { name: 'observe', arguments: '{"a":1}' } }],
          },
        },
      ],
      usage: { prompt_tokens: 5, completion_tokens: 2 },
    },
    request.model,
  );
  assert.equal(m.stop_reason, 'tool_use');
  const block = m.content[0];
  assert.equal(block.type, 'tool_use');
  if (block.type === 'tool_use') assert.deepEqual(block.input, { a: 1 });
  assert.equal(m.usage.output_tokens, 2);
});
test('reject unsupported thinking and server tools', () => {
  assert.throws(() => anthropicIn({ ...request, thinking: { type: 'adaptive' } }), { status: 400 });
  assert.throws(() => anthropicIn({ ...request, tools: [{ type: 'web_search', name: 'web_search' }] }), {
    status: 400,
  });
});
const sse = (frames: unknown[]) =>
  new Response(
    frames.map((f) => 'data: ' + (typeof f === 'string' ? f : JSON.stringify(f)) + '\n\n').join(''),
  ).body;
test('translate incremental text, tool arguments, final usage and stop', async () => {
  const body = sse([
    { choices: [{ index: 0, delta: { content: 'Olá' } }] },
    {
      choices: [
        {
          delta: {
            tool_calls: [{ index: 0, id: 'call1', function: { name: 'observe', arguments: '{"x":' } }],
          },
        },
      ],
    },
    {
      choices: [
        { delta: { tool_calls: [{ index: 0, function: { arguments: '1}' } }] }, finish_reason: 'tool_calls' },
      ],
    },
    { choices: [], usage: { prompt_tokens: 4, completion_tokens: 3 } },
    '[DONE]',
  ]);
  const events: string[] = [];
  const usage = await bridgeAnthropic(body, 'p/m', async (x) => events.push(x));
  assert.match(events[0], /message_start/);
  assert.ok(events.some((x) => x.includes('Olá')));
  assert.ok(events.some((x) => x.includes('input_json_delta')));
  assert.match(events.at(-2) ?? '', /tool_use/);
  assert.match(events.at(-1) ?? '', /message_stop/);
  assert.equal(usage?.prompt_tokens, 4);
});
test('truncated streams never emit message_stop', async () => {
  const events: string[] = [];
  await assert.rejects(
    bridgeAnthropic(sse([{ choices: [{ delta: { content: 'partial' } }] }]), 'p/m', async (x) =>
      events.push(x),
    ),
    { status: 502 },
  );
  assert.ok(!events.some((x) => x.includes('message_stop')));
});
test('SSE parser accepts CRLF and split UTF-8', async () => {
  const bytes = new TextEncoder().encode('data: {"text":"Olá"}\r\n\r\ndata: [DONE]\r\n\r\n');
  const body = new ReadableStream({
    start(c) {
      for (const x of bytes) c.enqueue(Uint8Array.of(x));
      c.close();
    },
  });
  const result: string[] = [];
  for await (const x of sseData(body)) result.push(x);
  assert.deepEqual(result, ['{"text":"Olá"}', '[DONE]']);
});
