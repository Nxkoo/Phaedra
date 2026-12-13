import test, { json, start, type TestContext } from './helpers.ts';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { GatewayConfig, ProviderConfig } from '../src/contracts.ts';
import { createGateway, type GatewayOptions } from '../src/http/app.ts';
import { activitySchema } from '../src/http/activity.ts';
import { openApiDocument } from '../src/http/openapi.ts';
import { VERSION } from '../src/version.ts';

const token = 'workspace-token-fixture-private-only';
const auth = { authorization: 'Bearer ' + token };
const provider: ProviderConfig = {
  id: 'local',
  type: 'openai',
  baseUrl: 'http://127.0.0.1:9/v1',
  models: ['m'],
  free: true,
};
const config = { token, providers: [provider] };
const chat = { model: 'phaedra/free', messages: [{ role: 'user', content: 'private-prompt' }] };
const completion = () =>
  Response.json({
    id: 'private-id',
    model: 'private-upstream-model',
    choices: [{ message: { role: 'assistant', content: 'private-answer' }, finish_reason: 'stop' }],
    usage: { prompt_tokens: 1, completion_tokens: 1 },
  });
const workspaceUrl = 'http://localhost/gateway/workspace';
const chatPath = '/v1/chat/completions';

function gateway(t: TestContext, extra: Partial<GatewayConfig> = {}, options: GatewayOptions = {}) {
  const gw = createGateway({ ...config, ...extra }, { fetcher: async () => completion(), ...options });
  t.after(() => gw.close());
  return gw.app;
}

type App = ReturnType<typeof gateway>;
async function workspace(app: App) {
  const response = await app.request(workspaceUrl, { headers: auth });
  assert.equal(response.status, 200);
  assert.equal(response.headers.get('cache-control'), 'no-store');
  const data = await json<{
    version: string;
    startedAt: number;
    observedAt: number;
    metrics: { active: number; providers: { attempts: number }[] };
    config: Record<string, unknown>;
    catalog: unknown;
    activity: unknown;
  }>(response);
  return { ...data, activity: activitySchema.parse(data.activity) };
}

function post(app: App, body: unknown, path = chatPath) {
  return app.request('http://localhost' + path, {
    method: 'POST',
    headers: { ...auth, 'content-type': 'application/json', 'x-request-id': 'private-client-id' },
    body: JSON.stringify(body),
  });
}

test('workspace is authenticated, loopback-only and matches the existing redacted projections', async (t) => {
  const startedAt = Date.UTC(2026, 1, 2);
  let now = startedAt;
  const app = gateway(t, { captureRequestMetadata: true }, { clock: () => now });
  now += 13000;
  assert.equal((await app.request(workspaceUrl)).status, 401);
  assert.equal((await app.request(workspaceUrl, { headers: { 'x-api-key': 'invalid' } })).status, 401);
  assert.equal((await app.request(workspaceUrl, { headers: { 'x-api-key': token } })).status, 200);
  assert.equal((await app.request(workspaceUrl, { headers: { ...auth, host: 'not.local' } })).status, 403);
  assert.equal((await app.request(workspaceUrl, { method: 'POST', headers: auth })).status, 404);
  const data = await workspace(app);
  assert.equal(data.version, VERSION);
  assert.equal(data.startedAt, startedAt);
  assert.equal(data.observedAt, now);
  assert.equal(data.config.captureRequestMetadata, true);
  assert.deepEqual(data.activity, { enabled: true, capacity: 100, entries: [] });
  for (const key of ['catalog', 'metrics', 'config'] as const) {
    const r = await app.request('http://localhost/gateway/' + key, { headers: auth });
    assert.deepEqual(data[key], await r.json());
  }
  assert.ok(!JSON.stringify(data).includes(token));
  assert.ok(openApiDocument().paths['/gateway/workspace'].get.responses[200]);
});

test('metadata is off by default; validating a draft cannot start capture', async (t) => {
  const app = gateway(t);
  const draft = { providers: [provider], captureRequestMetadata: true };
  const validation = await post(app, draft, '/gateway/config/validate');
  assert.equal(validation.status, 200);
  assert.deepEqual((await json<{ config: unknown }>(validation)).config, draft);
  for (const invalid of ['true', 1, null]) {
    assert.equal(
      (await post(app, { ...draft, captureRequestMetadata: invalid }, '/gateway/config/validate')).status,
      400,
    );
    assert.throws(() => createGateway({ ...config, captureRequestMetadata: invalid }));
  }
  assert.equal((await post(app, chat)).status, 200);
  const data = await workspace(app);
  assert.deepEqual(data.activity, { enabled: false, capacity: 100, entries: [] });
  assert.equal(data.metrics.providers[0].attempts, 1);
});

test('only authenticated POSTs on the two inference routes are observed', async (t) => {
  const app = gateway(t, { captureRequestMetadata: true });
  const url = 'http://localhost' + chatPath;
  assert.equal((await app.request(url, { method: 'POST' })).status, 401);
  assert.equal(
    (await app.request(url, { method: 'POST', headers: { ...auth, host: 'not.local' } })).status,
    403,
  );
  assert.equal((await app.request(url, { headers: auth })).status, 404);
  assert.equal((await app.request('http://localhost/v1/models', { headers: auth })).status, 200);
  assert.equal((await post(app, chat, chatPath + '/other')).status, 404);
  await post(app, {}, '/gateway/config/validate');
  assert.deepEqual((await workspace(app)).activity.entries, []);
  assert.equal((await post(app, { ...chat, model: 'private-unknown-model' })).status, 404);
  assert.equal((await post(app, { ...chat, max_tokens: 10 }, '/v1/messages')).status, 200);
  const { activity } = await workspace(app);
  assert.deepEqual(
    activity.entries.map(({ seq, dialect, status, model, stream }) => [seq, dialect, status, model, stream]),
    [
      [2, 'anthropic', 200, 'local/m', false],
      [1, 'openai', 404, null, false],
    ],
  );
});

test('loopback HTTP workspace never returns credentials, client metadata, bodies, private paths or upstream errors', async (t) => {
  const dir = mkdtempSync(join(tmpdir(), 'phaedra-workspace-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const tokenEnv = 'TEST_WORKSPACE_' + crypto.randomUUID().replaceAll('-', '').toUpperCase();
  process.env[tokenEnv] = 'private-provider-secret';
  t.after(() => delete process.env[tokenEnv]);
  const stateFile = join(dir, 'private-state.sqlite');
  const legacyStateFile = join(dir, 'private-legacy.json');
  let calls = 0;
  const base = await start(
    t,
    createGateway(
      {
        ...config,
        providers: [{ ...provider, tokenEnv }],
        captureRequestMetadata: true,
        stateFile,
        legacyStateFile,
      },
      {
        fetcher: async () =>
          ++calls === 1
            ? completion()
            : Response.json(
                { error: { message: 'private-error' } },
                { status: 403, headers: { 'x-gateway-model': 'private-spoof' } },
              ),
      },
    ),
  );
  const headers = {
    ...auth,
    'content-type': 'application/json',
    'x-request-id': 'private-client-id',
    'x-forwarded-for': '203.0.113.46',
    'user-agent': 'private-agent',
    'x-gateway-model': 'private-spoof',
  };
  for (const status of [200, 403]) {
    const r = await fetch(base + chatPath + '?q=private-query', {
      method: 'POST',
      headers,
      body: JSON.stringify(chat),
    });
    assert.equal(r.status, status);
    assert.equal(r.headers.get('x-request-id'), 'private-client-id');
    await r.text();
  }
  const data = await (await fetch(base + '/gateway/workspace', { headers: auth })).text();
  assert.doesNotMatch(data, /private-|203\.0\.113\.46/);
  assert.ok(!data.includes(token));
  const transcript = activitySchema.parse(JSON.parse(data).activity).entries;
  assert.deepEqual(
    transcript.map((row) => [row.status, row.model]),
    [
      [403, null],
      [200, 'local/m'],
    ],
  );
});

test('ring keeps exactly the latest 100 responses by sequence across wraps and is instance-local', async (t) => {
  let now = Date.UTC(2026, 1, 2);
  const app = gateway(t, { captureRequestMetadata: true }, { clock: () => now });
  for (let i = 0; i < 205; i++) {
    now--;
    const result = await post(app, { ...chat, model: 'private-model-' + i });
    assert.equal(result.status, 404);
  }
  const { activity } = await workspace(app);
  assert.deepEqual(
    activity.entries.map((e) => e.seq),
    Array.from({ length: 100 }, (_, i) => 205 - i),
  );
  assert.equal(activity.entries[0].at, now);
  assert.equal(activity.entries[99].at, now + 99);
  assert.doesNotMatch(JSON.stringify(activity), /private-/);
  const other = gateway(t, { captureRequestMetadata: true });
  assert.deepEqual((await workspace(other)).activity.entries, []);
});

test('a fallback returns one row for the resolved provider, not one row per attempt', async (t) => {
  let calls = 0;
  const app = gateway(
    t,
    { captureRequestMetadata: true, providers: [provider, { ...provider, id: 'second' }] },
    { fetcher: async () => (++calls === 1 ? new Response(null, { status: 429 }) : completion()) },
  );
  assert.equal((await post(app, chat)).status, 200);
  const { activity, metrics } = await workspace(app);
  assert.deepEqual(
    activity.entries.map((e) => e.model),
    ['second/m'],
  );
  assert.deepEqual(
    metrics.providers.map((p) => p.attempts),
    [1, 1],
  );
});

test('a stream is recorded once at the HTTP response before delivery finishes', async (t) => {
  let end!: () => void;
  const stream = new ReadableStream<Uint8Array>({
    start(controller) {
      end = () => {
        controller.enqueue(new TextEncoder().encode('data: [DONE]\n\n'));
        controller.close();
      };
    },
  });
  const app = gateway(
    t,
    { captureRequestMetadata: true },
    {
      fetcher: async () => new Response(stream, { headers: { 'content-type': 'text/event-stream' } }),
    },
  );
  const r = await post(app, { ...chat, stream: true });
  assert.equal(r.status, 200);
  const before = await workspace(app);
  end();
  assert.equal(await r.text(), 'data: [DONE]\n\n');
  assert.equal(before.metrics.active, 1);
  assert.deepEqual(
    before.activity.entries.map((e) => [e.status, e.stream, e.seq]),
    [[200, true, 1]],
  );
  assert.deepEqual((await workspace(app)).activity, before.activity);
});

test('oversized workspace fails closed without breaking the older control-plane endpoints', async (t) => {
  const models = Array.from({ length: 256 }, (_, i) => 'm'.repeat(500) + i);
  const providers = Array.from({ length: 6 }, (_, i) => ({ ...provider, id: 'provider' + i, models }));
  const app = gateway(t, { providers });
  const r = await app.request(workspaceUrl, { headers: auth });
  assert.equal(r.status, 413);
  assert.equal(r.headers.get('cache-control'), 'no-store');
  assert.equal((await json<{ error: { code: string } }>(r)).error.code, 'workspace_too_large');
  assert.equal((await app.request('http://localhost/gateway/metrics', { headers: auth })).status, 200);
});

test('reopening the same ledger preserves usage, not the metadata window', async (t) => {
  const dir = mkdtempSync(join(tmpdir(), 'phaedra-restart-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const opts = { captureRequestMetadata: true, stateFile: join(dir, 'usage.sqlite') };
  const first = createGateway({ ...config, ...opts }, { fetcher: async () => completion() });
  try {
    assert.equal((await post(first.app, chat)).status, 200);
    assert.equal((await workspace(first.app)).activity.entries.length, 1);
  } finally {
    first.close();
  }
  const second = await workspace(gateway(t, opts));
  assert.equal(second.metrics.providers[0].attempts, 1);
  assert.deepEqual(second.activity.entries, []);
});

test('concurrent requests enter activity in response order; pending work is visible only in metrics', async (t) => {
  let begin!: () => void, finish!: () => void;
  const started = new Promise<void>((resolve) => {
    begin = resolve;
  });
  const blocked = new Promise<void>((resolve) => {
    finish = resolve;
  });
  let calls = 0;
  const app = gateway(
    t,
    { captureRequestMetadata: true },
    {
      fetcher: async () => {
        if (++calls === 1) {
          begin();
          await blocked;
        }
        return completion();
      },
    },
  );
  const pending = post(app, chat);
  await started;
  try {
    const second = await post(app, { ...chat, max_tokens: 2 }, '/v1/messages');
    assert.equal(second.status, 200);
    const midway = await workspace(app);
    assert.equal(midway.metrics.active, 1);
    assert.deepEqual(
      midway.activity.entries.map((e) => [e.seq, e.dialect]),
      [[1, 'anthropic']],
    );
  } finally {
    finish();
  }
  assert.equal((await pending).status, 200);
  const final = await workspace(app);
  assert.equal(final.metrics.active, 0);
  assert.deepEqual(
    final.activity.entries.map((e) => [e.seq, e.dialect]),
    [
      [2, 'openai'],
      [1, 'anthropic'],
    ],
  );
});
