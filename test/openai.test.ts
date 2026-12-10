import test from './helpers.ts';
import assert from 'node:assert/strict';
import { validateChat, validateCompletion, readJSON } from '../src/protocol/openai.ts';
const chat = { model: 'phaedra/free', messages: [{ role: 'user', content: 'Hello' }] };
test('OpenAI request validation preserves client structured prompts', () => {
  const request = {
    ...chat,
    response_format: {
      type: 'json_schema',
      json_schema: { name: 'client_response', schema: { type: 'object' } },
    },
  };
  assert.equal(validateChat(request), request);
});
test('reject unsupported tools, parameters and invalid values', () => {
  for (const extra of [
    { temperature: 3 },
    { tools: [{ type: 'web_search' }] },
    { stream_options: { include_usage: true } },
    { max_tokens: 4, max_completion_tokens: 5 },
    { messages: [{ role: 'user', content: 5 }] },
    { response_format: { type: 'json_schema' } },
  ])
    assert.throws(() => validateChat({ ...chat, ...extra }), { status: 400 });
});
test('tool results must match outstanding tool IDs', () => {
  const call = {
    role: 'assistant',
    content: null,
    tool_calls: [{ id: 'c1', type: 'function', function: { name: 'read_state', arguments: '{}' } }],
  };
  assert.throws(() => validateChat({ ...chat, messages: [...chat.messages, call] }), { status: 400 });
  assert.doesNotThrow(() =>
    validateChat({
      ...chat,
      messages: [...chat.messages, call, { role: 'tool', tool_call_id: 'c1', content: 'ok' }],
    }),
  );
});
test('upstream malformed response is rejected and bounded', async () => {
  assert.throws(() => validateCompletion({ choices: [{ message: { role: 'assistant', content: 5 } }] }), {
    status: 502,
  });
  await assert.rejects(readJSON(Response.json({ a: 'abcd' }), 5), { status: 502 });
  await assert.rejects(readJSON(new Response('bad')), { status: 502 });
});

test('preserve a completion truncated before visible text', () => {
  const data = {
    model: 'fixture/reasoning',
    choices: [
      {
        finish_reason: 'length',
        message: { role: 'assistant', content: null, tool_calls: null, reasoning: 'fixture' },
      },
    ],
    usage: { prompt_tokens: 14, completion_tokens: 64 },
  };
  assert.equal(validateCompletion(data), data);
  assert.throws(() => validateCompletion({ choices: [{ ...data.choices[0], finish_reason: 'stop' }] }), {
    status: 502,
    message: /choices\.0\.message\.content/,
  });
  assert.doesNotThrow(() =>
    validateCompletion({ choices: [{ ...data.choices[0], finish_reason: 'content_filter' }] }),
  );
});
test('reject embedded completion errors without leaking upstream error details', () => {
  const choice = { message: { role: 'assistant', content: 'partial' }, finish_reason: 'stop' };
  for (const data of [
    { error: { message: 'private fixture detail' }, choices: [choice] },
    { choices: [{ ...choice, error: { message: 'private fixture detail' } }] },
    { choices: [{ ...choice, finish_reason: 'error' }] },
  ]) {
    assert.throws(() => validateCompletion(data), {
      status: 502,
      message: 'Provider reported a completion error',
    });
  }
});
