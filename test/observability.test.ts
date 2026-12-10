import test, { type TestContext } from './helpers.ts';
import assert from 'node:assert/strict';
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createGateway } from '../src/http/app.ts';
import { createLogger } from '../src/logger.ts';
import { StateLockedError, acquireStateLock } from '../src/lock.ts';

const token = 'observability-test-token-not-a-secret';

function temp(t: TestContext) {
  const dir = mkdtempSync(join(tmpdir(), 'phaedra-obs-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  return dir;
}

function gateway(t: TestContext, options: Parameters<typeof createGateway>[1] = {}) {
  const dir = temp(t);
  const gw = createGateway(
    {
      token,
      stateFile: join(dir, 'usage.sqlite'),
      providers: [
        { id: 'local', type: 'openai', baseUrl: 'http://127.0.0.1:9/v1', models: ['m'], free: true },
      ],
    },
    { dashboardRoot: dir, ...options },
  );
  t.after(() => gw.close());
  return gw.app;
}

const auth = { authorization: 'Bearer ' + token };

test('logger filters by level and writes clean JSON lines', () => {
  const lines: string[] = [];
  const log = createLogger({ level: 'info', format: 'json', write: (l) => lines.push(l) });
  log.debug('hidden');
  log.info('shown', { a: 1, skipped: undefined });
  log.error('bad', { msg2: 'x' });
  assert.equal(lines.length, 2);
  const first = JSON.parse(lines[0]);
  assert.equal(first.level, 'info');
  assert.equal(first.msg, 'shown');
  assert.equal(first.a, 1);
  assert.ok(!('skipped' in first));
  assert.ok(!Number.isNaN(Date.parse(first.time)));
});

test('log file rotates and keeps a bounded number of files', (t) => {
  const dir = temp(t);
  const file = join(dir, 'logs', 'phaedra.log');
  const log = createLogger({ level: 'info', format: 'json', file, maxBytes: 200, keep: 2, write: () => {} });
  for (let i = 0; i < 20; i++) log.info('line ' + i, { padding: 'x'.repeat(40) });
  log.close();
  assert.ok(existsSync(file));
  assert.ok(existsSync(file + '.1'));
  assert.ok(existsSync(file + '.2'));
  assert.ok(!existsSync(file + '.3'));
  assert.match(readFileSync(file, 'utf8'), /line 19/);
});

test('access log records metadata per request, never the body', async (t) => {
  const lines: string[] = [];
  const logger = createLogger({ level: 'debug', format: 'json', write: (l) => lines.push(l) });
  const app = gateway(t, { logger });
  await app.request('http://localhost/v1/chat/completions', {
    method: 'POST',
    headers: { ...auth, 'content-type': 'application/json', 'x-request-id': 'req-123' },
    body: JSON.stringify({ model: 'nope/x', messages: [{ role: 'user', content: 'SECRET PROMPT' }] }),
  });
  const entry = lines.map((l) => JSON.parse(l)).find((e) => e.msg === 'POST /v1/chat/completions');
  assert.ok(entry, 'request was logged');
  assert.equal(entry.level, 'info');
  assert.equal(entry.id, 'req-123');
  assert.equal(entry.status, 404);
  assert.equal(typeof entry.ms, 'number');
  assert.ok(!lines.join('').includes('SECRET PROMPT'));
  assert.ok(!lines.join('').includes(token));
});

test('metrics are protected and expose request, scheduler and provider series', async (t) => {
  const app = gateway(t);
  assert.equal((await app.request('http://localhost/metrics')).status, 401);
  await app.request('http://localhost/v1/models', { headers: auth });
  await app.request('http://localhost/assets/x.js');
  const r = await app.request('http://localhost/metrics', { headers: auth });
  assert.equal(r.status, 200);
  assert.match(r.headers.get('content-type') ?? '', /^text\/plain/);
  const text = await r.text();
  assert.match(text, /phaedra_http_requests_total\{route="\/v1\/models",method="GET",status="200"\} 1/);
  assert.match(text, /phaedra_http_requests_total\{route="console",method="GET",status="503"\} 1/);
  assert.match(text, /phaedra_http_request_duration_seconds_bucket\{route="\/v1\/models",le="\+Inf"\} 1/);
  assert.match(text, /phaedra_scheduler_active 0/);
  assert.match(text, /phaedra_provider_attempts_total\{provider="local"\} 0/);
  assert.match(text, /phaedra_build_info\{version="[^"]+"\} 1/);
});

test('shutdown endpoint exists only when the process opts in, and requires the token', async (t) => {
  assert.equal(
    (await gateway(t).request('http://localhost/gateway/shutdown', { method: 'POST', headers: auth })).status,
    404,
  );
  let called = 0;
  const app = gateway(t, { onShutdown: () => called++ });
  assert.equal((await app.request('http://localhost/gateway/shutdown', { method: 'POST' })).status, 401);
  const r = await app.request('http://localhost/gateway/shutdown', { method: 'POST', headers: auth });
  assert.equal(r.status, 202);
  await Bun.sleep(10);
  assert.equal(called, 1);
});

test('a lock left by a dead process is reported as stale, not deleted', (t) => {
  const dir = temp(t);
  const path = join(dir, 'usage.sqlite');
  writeFileSync(path + '.lock', '2147483646\n');
  const error = (() => {
    try {
      acquireStateLock(path);
    } catch (e) {
      return e;
    }
  })();
  assert.ok(error instanceof StateLockedError);
  assert.equal(error.alive, false);
  assert.match(error.message, /stale/);
  assert.ok(existsSync(path + '.lock'));
});
