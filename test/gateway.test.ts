import test, { start, json, type TestContext, type ListedModels } from './helpers.ts';
import assert from 'node:assert/strict';
import { createGateway } from '../src/http/app.ts';
import { validateConfig } from '../src/contracts.ts';
import type { ProviderConfig, FetchLike, GatewayConfig } from '../src/contracts.ts';
const token = 'this-is-a-test-token-123456789';
const p = (id: string, free = true): ProviderConfig => ({
  id,
  type: 'openai',
  baseUrl: 'http://127.0.0.1:1234/v1',
  models: ['m'],
  free,
});
const completion = {
  id: 'chat-1',
  model: 'm',
  choices: [{ message: { role: 'assistant', content: 'Hello' }, finish_reason: 'stop' }],
  usage: { prompt_tokens: 3, completion_tokens: 2 },
};
const response = () => Response.json(completion);
async function setup(
  t: TestContext,
  providers: ProviderConfig[],
  fetcher: FetchLike,
  extra: Partial<GatewayConfig> = {},
) {
  const base = await start(t, createGateway({ token, providers, port: 0, ...extra }, { fetcher }));
  return {
    get: (path: string, auth = true) =>
      fetch(base + path, { headers: auth ? { authorization: 'Bearer ' + token } : {} }),
    post: (body: unknown, path = '/v1/chat/completions') =>
      fetch(base + path, {
        method: 'POST',
        headers: { authorization: 'Bearer ' + token, 'content-type': 'application/json' },
        body: JSON.stringify(body),
      }),
  };
}
const chat = { model: 'phaedra/free', messages: [{ role: 'user', content: 'Hello' }] };
test('auth, discovery and exact forwarding', async (t) => {
  let sent: Record<string, unknown> | undefined;
  const a = await setup(t, [p('local')], async (_u, o) => {
    sent = JSON.parse(String(o?.body));
    return response();
  });
  assert.equal((await a.get('/v1/models', false)).status, 401);
  assert.ok((await json<ListedModels>(await a.get('/v1/models'))).data.some((x) => x.id === 'local/m'));
  const r = await a.post({ ...chat, response_format: { type: 'text' } });
  assert.equal(r.status, 200);
  assert.equal(sent?.model, 'm');
  assert.deepEqual(sent?.response_format, { type: 'text' });
  assert.deepEqual(await r.json(), completion);
});
test('free fallback never uses paid provider', async (t) => {
  let n = 0;
  const a = await setup(t, [p('first'), p('paid', false), p('last')], async () =>
    ++n === 1 ? new Response('', { status: 429 }) : response(),
  );
  const r = await a.post(chat);
  assert.equal(r.headers.get('x-gateway-model'), 'last/m');
  assert.equal(n, 2);
});
test('403 is not bypassed', async (t) => {
  let n = 0;
  const a = await setup(t, [p('a'), p('b')], async () => {
    n++;
    return new Response('', { status: 403 });
  });
  assert.equal((await a.post(chat)).status, 403);
  assert.equal(n, 1);
});
test('daily limit and unsupported parameter', async (t) => {
  const a = await setup(t, [{ ...p('a'), dailyLimit: 1 }], async () => response());
  assert.equal((await a.post({ ...chat, unknown: true })).status, 400);
  assert.equal((await a.post(chat)).status, 200);
  assert.equal((await a.post(chat)).status, 429);
});
test('Anthropic text conversion', async (t) => {
  const a = await setup(t, [p('a')], async () => response());
  const r = await a.post({ ...chat, max_tokens: 100 }, '/v1/messages');
  assert.equal(r.status, 200);
  assert.equal((await json<{ content: Array<{ text: string }> }>(r)).content[0].text, 'Hello');
  assert.equal(
    (await a.post({ ...chat, max_tokens: 100, thinking: { type: 'enabled' } }, '/v1/messages')).status,
    400,
  );
});
test('SSE passthrough', async (t) => {
  const stream = 'data: {"choices":[]}\n\ndata: [DONE]\n\n';
  const a = await setup(
    t,
    [p('a')],
    async () => new Response(stream, { headers: { 'content-type': 'text/event-stream' } }),
  );
  const r = await a.post({ ...chat, stream: true });
  assert.equal(await r.text(), stream);
});
test('configuration denies unauthorized remote and restricted adapter', () => {
  assert.throws(() =>
    validateConfig({ token, providers: [{ ...p('x'), baseUrl: 'https://example.org/v1' }] }),
  );
  assert.throws(() => validateConfig({ token, providers: [{ ...p('x'), type: 'opencode' }] }));
});
test('wrapped OpenCode rate limit is surfaced and prevents repeat calls', async (t) => {
  const env = 'PHAEDRA_TEST_OPEN_CODE_PASSWORD';
  process.env[env] = 'fixture-password-not-real';
  t.after(() => delete process.env[env]);
  let calls = 0;
  let now = Date.UTC(2026, 11, 9);
  const provider: ProviderConfig = {
    id: 'oc',
    type: 'opencode',
    baseUrl: 'http://127.0.0.1:4096',
    authorized: true,
    localInference: false,
    tokenEnv: env,
    models: ['allowed/a', 'allowed/b'],
    free: true,
    approximate: true,
  };
  const base = await start(
    t,
    createGateway(
      { token, providers: [provider], allowCloudFallback: true },
      {
        clock: () => now,
        fetcher: async () => {
          calls++;
          return Response.json(
            {
              _tag: 'ProviderRequestError',
              reason: 'rate_limit',
              status: 429,
              retryAfterMs: 5413000,
              message: 'private upstream diagnostic',
            },
            { status: 502 },
          );
        },
      },
    ),
  );
  const post = (model: string) =>
    fetch(base + '/v1/chat/completions', {
      method: 'POST',
      headers: { authorization: 'Bearer ' + token, 'content-type': 'application/json' },
      body: JSON.stringify({ ...chat, model }),
    });
  const first = await post('oc/allowed/a');
  assert.equal(first.status, 429);
  assert.equal(first.headers.get('retry-after'), '5413');
  assert.ok(!(await first.text()).includes('private upstream'));
  const second = await post('oc/allowed/b');
  assert.equal(second.status, 429);
  assert.equal(calls, 1);
  const metrics = await json<{ providers: Array<{ lastStatus: number; cooldownUntil: number }> }>(
    await fetch(base + '/gateway/metrics', { headers: { authorization: 'Bearer ' + token } }),
  );
  assert.equal(metrics.providers[0].lastStatus, 429);
  assert.equal(metrics.providers[0].cooldownUntil, now + 5413000);
  now += 5413000;
  assert.equal((await post('oc/allowed/a')).status, 429);
  assert.equal(calls, 2);
});

test('length-limited completion retains finish reason, model and reported usage', async (t) => {
  const data = {
    model: 'fixture/resolved-model',
    choices: [{ message: { role: 'assistant', content: null }, finish_reason: 'length' }],
    usage: { prompt_tokens: 14, completion_tokens: 64 },
  };
  const a = await setup(t, [p('a')], async () => Response.json(data));
  const r = await a.post({ ...chat, max_tokens: 64 });
  assert.equal(r.status, 200);
  assert.deepEqual(await r.json(), data);
  const translated = await a.post({ ...chat, max_tokens: 64 }, '/v1/messages');
  assert.equal(translated.status, 200);
  const body = await json<{ content: unknown[]; stop_reason: string }>(translated);
  assert.deepEqual(body.content, []);
  assert.equal(body.stop_reason, 'max_tokens');
});
test('structured requests still reject incomplete non-JSON completions', async (t) => {
  const a = await setup(t, [p('a')], async () =>
    Response.json({
      choices: [{ message: { role: 'assistant', content: null }, finish_reason: 'length' }],
    }),
  );
  const r = await a.post({ ...chat, response_format: { type: 'json_object' } });
  assert.equal(r.status, 502);
});
