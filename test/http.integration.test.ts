import test, { start, json, type ListedModels, type TestCompletion } from './helpers.ts';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { createGateway } from '../src/http/app.ts';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
const token = 'fixture-gateway-token-not-a-real-secret';
const key = 'fixture-server-password-not-a-real-secret';
const response = {
  v: 'agent-response/1',
  request_id: '00000000-0000-4000-8000-000000000001',
  mode: 'communicate_result',
  message_code: 'task.succeeded',
  fact_refs: ['f1'],
  style: 'warm',
};
const schema = {
  type: 'object',
  properties: {
    v: { const: 'agent-response/1' },
    request_id: { type: 'string' },
    mode: { const: 'communicate_result' },
    message_code: { enum: ['task.succeeded', 'task.failed'] },
    fact_refs: { type: 'array', items: { type: 'string' } },
    style: { enum: ['neutral', 'warm', 'terse'] },
  },
  required: ['v', 'request_id', 'mode', 'message_code', 'fact_refs', 'style'],
  additionalProperties: false,
};
const request = {
  model: 'local/mock',
  messages: [
    { role: 'system', content: 'Return only the JSON contract. Never invent observations.' },
    {
      role: 'user',
      content: JSON.stringify({
        request_id: response.request_id,
        observations: [{ id: 'f1', fact: 'task complete' }],
      }),
    },
  ],
  max_tokens: 384,
  temperature: 0,
  stream: false,
  response_format: {
    type: 'json_schema',
    json_schema: { name: 'agent_task_result', strict: true, schema },
  },
};
async function body(req: import('node:http').IncomingMessage): Promise<Record<string, unknown>> {
  let input = '';
  for await (const chunk of req) input += chunk;
  return JSON.parse(input);
}
function send(res: import('node:http').ServerResponse, status: number, data: unknown) {
  res.writeHead(status, { 'content-type': 'application/json' });
  res.end(JSON.stringify(data));
}
function completion(content = JSON.stringify(response)) {
  return {
    id: 'chat-fixture',
    object: 'chat.completion',
    created: 0,
    model: 'mock',
    choices: [{ index: 0, message: { role: 'assistant', content }, finish_reason: 'stop' }],
    usage: { prompt_tokens: 30, completion_tokens: 20, total_tokens: 50 },
  };
}
const post = (url: string, data: unknown, path = '/v1/chat/completions') =>
  fetch(url + path, {
    method: 'POST',
    headers: { authorization: 'Bearer ' + token, 'content-type': 'application/json' },
    body: JSON.stringify(data),
  });
test('Structured client request survives real loopback HTTP without losing schema or context', async (t) => {
  let received: Record<string, unknown> | undefined;
  const up = await start(
    t,
    createServer(async (req, res) => {
      if (req.url === '/v1/models') return send(res, 200, { data: [{ id: 'mock' }] });
      received = await body(req);
      return send(res, 200, completion());
    }),
  );
  const d = mkdtempSync(join(tmpdir(), 'phaedra-e2e-'));
  t.after(() => rmSync(d, { recursive: true, force: true }));
  const gw = await start(
    t,
    createGateway({
      token,
      stateFile: join(d, 'usage.json'),
      providers: [
        {
          id: 'local',
          type: 'openai',
          baseUrl: up + '/v1',
          models: ['mock'],
          free: true,
          localInference: true,
          capabilities: { jsonSchema: true },
        },
      ],
    }),
  );
  const list = await fetch(gw + '/v1/models', { headers: { authorization: 'Bearer ' + token } });
  assert.equal(list.status, 200);
  assert.ok((await json<ListedModels>(list)).data.some((m) => m.id === 'local/mock'));
  const result = await post(gw, request);
  assert.equal(result.status, 200);
  assert.deepEqual(received, { ...request, model: 'mock' });
  assert.deepEqual(JSON.parse((await json<TestCompletion>(result)).choices[0].message.content), response);
  const usage = await fetch(gw + '/gateway/usage', { headers: { authorization: 'Bearer ' + token } });
  assert.equal(
    (await json<{ providers: Array<{ completionTokens: number }> }>(usage)).providers[0].completionTokens,
    20,
  );
});
test('Client handles schema rejection; OpenCode text fallback retains context and never invokes tools', async (t) => {
  const env = 'PHAEDRA_TEST_OPENCODE_PASSWORD';
  process.env[env] = key;
  t.after(() => delete process.env[env]);
  let calls = 0;
  let captured: Record<string, unknown> | undefined;
  const up = await start(
    t,
    createServer(async (req, res) => {
      calls++;
      assert.equal(req.url, '/api/experimental/generate/text');
      assert.equal(req.headers.authorization, 'Basic ' + Buffer.from('opencode:' + key).toString('base64'));
      captured = await body(req);
      return send(res, 200, { data: { text: JSON.stringify(response) } });
    }),
  );
  const gw = await start(
    t,
    createGateway({
      token,
      allowCloudFallback: true,
      providers: [
        {
          id: 'oc',
          type: 'opencode',
          baseUrl: up,
          authorized: true,
          localInference: false,
          free: true,
          approximate: true,
          tokenEnv: env,
          models: ['authorized/mock'],
        },
      ],
    }),
  );
  const exact = { ...request, model: 'oc/authorized/mock' };
  const refused = await post(gw, exact);
  assert.equal(refused.status, 422);
  assert.equal((await json<{ error: { code: string } }>(refused)).error.code, 'response_format_unsupported');
  assert.equal(calls, 0);
  const { response_format, ...fallback } = exact;
  const result = await post(gw, fallback);
  assert.equal(result.status, 200);
  assert.equal(result.headers.get('x-gateway-compatibility'), 'text-approximate');
  assert.deepEqual(JSON.parse((await json<TestCompletion>(result)).choices[0].message.content), response);
  assert.equal(calls, 1);
  assert.deepEqual(captured?.model, { providerID: 'authorized', id: 'mock' });
  assert.match(String(captured?.prompt), /Requested sampling temperature 0/);
  assert.match(String(captured?.prompt), /request_id/);
});
test('provider authorization denial stops fallback; invalid structured data is never delivered', async (t) => {
  let calls = 0;
  const denied = await start(
    t,
    createServer((req, res) => {
      req.resume();
      send(res, 403, { error: 'denied' });
    }),
  );
  const good = await start(
    t,
    createServer((req, res) => {
      req.resume();
      calls++;
      send(res, 200, completion());
    }),
  );
  const p = (id: string, baseUrl: string) => ({
    id,
    type: 'openai',
    baseUrl: baseUrl + '/v1',
    models: ['mock'],
    free: true,
    localInference: true,
  });
  const gw = await start(t, createGateway({ token, providers: [p('denied', denied), p('good', good)] }));
  assert.equal((await post(gw, { ...request, model: 'phaedra/free' })).status, 403);
  assert.equal(calls, 0);
  const invalid = await start(
    t,
    createServer((req, res) => {
      req.resume();
      send(res, 200, completion('not json'));
    }),
  );
  const gw2 = await start(t, createGateway({ token, providers: [p('bad', invalid)] }));
  assert.equal((await post(gw2, { ...request, model: 'bad/mock' })).status, 502);
});
test('Anthropic HTTP streaming bridges real upstream events without changing the endpoint', async (t) => {
  const up = await start(
    t,
    createServer(async (req, res) => {
      const b = await body(req);
      assert.equal(b.stream, true);
      res.writeHead(200, { 'content-type': 'text/event-stream' });
      res.write('data: {"choices":[{"index":0,"delta":{"content":"Hello"}}]}\n\n');
      res.end('data: {"choices":[{"index":0,"delta":{},"finish_reason":"stop"}]}\n\ndata: [DONE]\n\n');
    }),
  );
  const gw = await start(
    t,
    createGateway({
      token,
      providers: [{ id: 'local', type: 'openai', baseUrl: up + '/v1', models: ['mock'], free: true }],
    }),
  );
  const r = await post(
    gw,
    { model: 'local/mock', messages: [{ role: 'user', content: 'Hi' }], max_tokens: 12, stream: true },
    '/v1/messages',
  );
  assert.equal(r.status, 200);
  const stream = await r.text();
  assert.match(stream, /event: message_start/);
  assert.match(stream, /Hello/);
  assert.match(stream, /event: message_stop/);
});
test('dashboard is same-origin read-only and protects diagnostic endpoints', async (t) => {
  const gw = await start(
    t,
    createGateway({
      token,
      providers: [
        { id: 'local', type: 'openai', baseUrl: 'http://127.0.0.1:1234/v1', models: ['mock'], free: true },
      ],
    }),
  );
  const page = await fetch(gw + '/');
  assert.equal(page.status, 200);
  assert.match(page.headers.get('content-security-policy') ?? '', /frame-ancestors 'none'/);
  assert.match(await page.text(), /Phaedra/);
  assert.equal((await fetch(gw + '/gateway/metrics')).status, 401);
  assert.equal(
    (await fetch(gw + '/gateway/metrics', { headers: { authorization: 'Bearer ' + token } })).status,
    200,
  );
});

test('authenticated configuration draft endpoints do not modify the running gateway', async (t) => {
  const p = {
    id: 'local',
    type: 'openai',
    baseUrl: 'http://127.0.0.1:1234/v1',
    models: ['mock'],
    free: true,
  };
  const gw = await start(t, createGateway({ token, providers: [p] }));
  const headers = { authorization: 'Bearer ' + token };
  const cfg = await fetch(gw + '/gateway/config', { headers });
  assert.equal(cfg.status, 200);
  const draft = await json<Record<string, unknown>>(cfg);
  assert.equal(draft.token, undefined);
  assert.equal((await fetch(gw + '/gateway/config')).status, 401);
  const valid = await post(
    gw,
    { ...draft, providers: [{ ...p, models: ['new'] }] },
    '/gateway/config/validate',
  );
  assert.equal(valid.status, 200);
  assert.ok((await json<{ models: string[] }>(valid)).models.includes('local/new'));
  const live = await fetch(gw + '/v1/models', { headers });
  assert.ok((await json<ListedModels>(live)).data.some((m) => m.id === 'local/mock'));
  const catalog = await fetch(gw + '/gateway/catalog', { headers });
  assert.equal((await json<{ models: Array<{ id: string }> }>(catalog)).models[0].id, 'local/mock');
});

test('upstream schema rejection is classified without leaking its raw message', async (t) => {
  const up = await start(
    t,
    createServer((req, res) => {
      req.resume();
      send(res, 400, {
        error: { code: 'invalid_json_schema', message: 'Invalid JSON schema; private-secret-marker' },
      });
    }),
  );
  const gw = await start(
    t,
    createGateway({
      token,
      providers: [{ id: 'local', type: 'openai', baseUrl: up + '/v1', models: ['mock'], free: true }],
    }),
  );
  const r = await post(gw, request);
  assert.equal(r.status, 400);
  const data = await json<{ error: { code: string } }>(r);
  assert.equal(data.error.code, 'invalid_json_schema');
  assert.ok(!JSON.stringify(data).includes('private-secret-marker'));
});
