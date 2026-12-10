import test, { type TestContext } from './helpers.ts';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync, writeFileSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { UsageStore, Scheduler, registry, eligible } from '../src/runtime.ts';
import type { ProviderConfig } from '../src/contracts.ts';
const p = (id: string, extra: Partial<ProviderConfig> = {}): ProviderConfig => ({
  id,
  type: 'openai',
  free: true,
  baseUrl: 'http://127.0.0.1:1234/v1',
  models: ['m'],
  ...extra,
});
function directory(t: TestContext) {
  const d = mkdtempSync(join(tmpdir(), 'phaedra-'));
  t.after(() => rmSync(d, { recursive: true, force: true }));
  return d;
}
test('quota survives restart and resets only on UTC day change', (t) => {
  const path = join(directory(t), 'usage.sqlite');
  let now = Date.UTC(2026, 11, 9);
  const clock = () => now;
  const provider = p('x', { dailyLimit: 1 });
  let s = new UsageStore(['x'], { path, clock });
  try {
    assert.equal(s.reserve(provider), true);
    s.finish('x', 200, 42, { prompt_tokens: 5, completion_tokens: 2 });
  } finally {
    s.close();
  }
  s = new UsageStore(['x'], { path, clock });
  try {
    assert.equal(s.reserve(provider), false);
    assert.equal(s.snapshot()[0].promptTokens, 5);
    now += 86400000;
    assert.equal(s.reserve(provider), true);
    assert.equal(s.snapshot()[0].daily, 1);
  } finally {
    s.close();
  }
  writeFileSync(path, 'broken');
  assert.throws(() => new UsageStore(['x'], { path, clock }), /unreadable/);
});
test('quota keeps deleted provider counters', (t) => {
  const path = join(directory(t), 'usage.sqlite');
  let s = new UsageStore(['a'], { path });
  try {
    s.reserve(p('a'));
  } finally {
    s.close();
  }
  s = new UsageStore(['b'], { path });
  try {
    s.reserve(p('b'));
  } finally {
    s.close();
  }
  s = new UsageStore(['a'], { path });
  try {
    assert.equal(s.snapshot()[0].attempts, 1);
  } finally {
    s.close();
  }
});
test('retry-after creates a cooldown', (t) => {
  let now = 0;
  const s = new UsageStore(['x'], { clock: () => now });
  t.after(() => s.close());
  s.reserve(p('x'));
  s.finish('x', 429, 3, null, '2');
  assert.equal(s.available(p('x')), false);
  now = 2000;
  assert.equal(s.available(p('x')), true);
});
test('FIFO queue and bounded admission', async () => {
  const q = new Scheduler({ maxConcurrent: 1, maxQueue: 1 });
  const a = await q.acquire();
  const b = q.acquire();
  await assert.rejects(q.acquire(), { status: 429 });
  assert.equal(q.snapshot().queued, 1);
  a();
  const r = await b;
  assert.equal(q.active, 1);
  r();
  r();
  assert.equal(q.active, 0);
});
test('cancel queued request without leaking lease', async () => {
  const q = new Scheduler({ maxConcurrent: 1 });
  const a = await q.acquire();
  const c = new AbortController();
  const b = q.acquire(c.signal);
  c.abort();
  await assert.rejects(b, { status: 499 });
  a();
  assert.equal(q.snapshot().queued, 0);
  assert.equal(q.active, 0);
});
test('protected routes exclude paid and remote relay', () => {
  const r = registry({
    allowCloudFallback: true,
    providers: [p('local'), p('relay', { localInference: false }), p('paid', { free: false })],
  });
  assert.deepEqual(
    r.aliases.get('phaedra/local')?.map((x) => x.p.id),
    ['local'],
  );
  assert.deepEqual(
    r.aliases.get('phaedra/free')?.map((x) => x.p.id),
    ['local', 'relay'],
  );
  assert.throws(() =>
    registry({ providers: [p('paid', { free: false })], routes: { 'phaedra/test': ['paid/m'] } }),
  );
  assert.throws(() => registry({ providers: [p('local')], routes: { 'phaedra/free': ['local/m'] } }));
});
test('capability filter avoids unsupported model', () => {
  const r = registry({
    providers: [
      p('bad', { capabilities: { jsonSchema: false } }),
      p('good', { capabilities: { jsonSchema: true } }),
    ],
  });
  assert.deepEqual(
    eligible(
      { messages: [], response_format: { type: 'json_schema' } },
      r.aliases.get('phaedra/free') ?? [],
    ).map((x) => x.p.id),
    ['good'],
  );
});
test('minute quotas persist across restart and roll into next minute', (t) => {
  const path = join(directory(t), 'usage.sqlite');
  let now = Date.UTC(2026, 11, 9);
  const clock = () => now;
  const provider = p('x', { minuteLimit: 1 });
  let s = new UsageStore(['x'], { path, clock });
  try {
    assert.equal(s.reserve(provider), true);
  } finally {
    s.close();
  }
  s = new UsageStore(['x'], { path, clock });
  try {
    assert.equal(s.reserve(provider), false);
    now += 60000;
    assert.equal(s.reserve(provider), true);
  } finally {
    s.close();
  }
});
test('unknown rank is not faster than measured rank', () => {
  const r = registry({ providers: [p('unknown'), p('known', { latencyRank: 5 })] });
  assert.equal(r.aliases.get('phaedra/fast')?.[0].p.id, 'known');
});
test('legacy JSON migrates once without altering the source or losing retired rows', (t) => {
  const d = directory(t),
    legacyPath = join(d, 'usage.json'),
    path = join(d, 'usage.sqlite'),
    now = Date.UTC(2026, 11, 9);
  const row = {
    attempts: 7,
    success: 3,
    failures: 4,
    day: '2026-12-09',
    daily: 7,
    totalLatencyMs: 99,
    promptTokens: 10,
    completionTokens: 8,
    measuredResponses: 1,
    lastStatus: 429,
    cooldownUntil: now + 2000,
    minute: Math.floor(now / 60000),
    minuteCount: 3,
  };
  const original = JSON.stringify({ version: 1, providers: { x: row, retired: row } });
  writeFileSync(legacyPath, original);
  let s = new UsageStore(['x'], { path, legacyPath, clock: () => now });
  try {
    assert.equal(s.snapshot()[0].attempts, 7);
    assert.equal(s.available(p('x')), false);
  } finally {
    s.close();
  }
  s = new UsageStore(['retired'], { path, legacyPath, clock: () => now });
  try {
    assert.equal(s.snapshot()[0].attempts, 7);
  } finally {
    s.close();
  }
  assert.equal(readFileSync(legacyPath, 'utf8'), original);
});
test('corrupt legacy JSON never silently resets quota', (t) => {
  const d = directory(t),
    legacyPath = join(d, 'usage.json'),
    path = join(d, 'usage.sqlite');
  writeFileSync(legacyPath, 'broken');
  assert.throws(() => new UsageStore(['x'], { path, legacyPath }));
});

test('virtual models respect declared capabilities and custom routing', () => {
  const r = registry({
    providers: [p('a', { capabilities: { jsonSchema: true } }), p('b')],
    routes: { 'phaedra/custom': ['b/m'], 'phaedra/fast': ['a/m'] },
  });
  assert.deepEqual(
    r.aliases.get('phaedra/structured')?.map((x) => x.id),
    ['a/m'],
  );
  assert.deepEqual(
    r.aliases.get('phaedra/custom')?.map((x) => x.id),
    ['b/m'],
  );
  assert.deepEqual(
    r.aliases.get('phaedra/fast')?.map((x) => x.id),
    ['a/m'],
  );
  assert.ok(r.ids.includes('phaedra/free'));
  assert.throws(() => registry({ providers: [p('a')], routes: { 'phaedra/local': ['a/m'] } }));
});
