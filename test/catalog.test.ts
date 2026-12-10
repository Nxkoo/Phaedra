import test from './helpers.ts';
import assert from 'node:assert/strict';
import { preset, inspectProvider, presets } from '../src/catalog.ts';
import { registry } from '../src/runtime.ts';
test('provider presets are safe drafts, never assume free billing or authorization', () => {
  for (const name of Object.keys(presets)) {
    const p = preset(name, 'exact/model');
    assert.equal(p.free, false);
    assert.notEqual(p.authorized, true);
  }
  assert.throws(() => preset('unknown', 'm'));
});
test('doctor checks discovered models and redacts credentials', async () => {
  const p = { ...preset('openrouter', 'exact/model'), authorized: true };
  const r = await inspectProvider(p, {
    env: { OPENROUTER_API_KEY: 'secret' },
    fetcher: async (url, init) => {
      assert.equal(url, 'https://openrouter.ai/api/v1/models');
      assert.equal(new Headers(init?.headers).get('authorization'), 'Bearer secret');
      return Response.json({ data: [{ id: 'exact/model' }] });
    },
  });
  assert.equal(r.status, 'reachable');
  assert.deepEqual(r.missingModels, []);
  assert.ok(!JSON.stringify(r).includes('secret'));
});
test('doctor refuses missing credentials and unauthorized cloud', async () => {
  const p = preset('gemini', 'm');
  const bad = () => {
    throw Error('must not call');
  };
  assert.equal((await inspectProvider(p, { env: {}, fetcher: bad })).status, 'missing-credential');
  assert.equal(
    (await inspectProvider(p, { env: { GEMINI_API_KEY: 'k' }, fetcher: bad })).status,
    'unauthorized',
  );
});
test('cloud fallback requires explicit opt-in, but exact model remains selectable', () => {
  const cloud = { ...preset('openrouter', 'm'), free: true, authorized: true };
  const local = { ...preset('lmstudio', 'm'), free: true };
  const r = registry({ providers: [local, cloud] });
  assert.deepEqual(
    r.aliases.get('phaedra/free')?.map((x) => x.p.id),
    ['lmstudio'],
  );
  assert.ok(r.ids.includes('openrouter/m'));
  assert.throws(() => registry({ providers: [cloud], routes: { 'phaedra/custom': ['openrouter/m'] } }));
});
