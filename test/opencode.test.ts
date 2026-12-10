import test from './helpers.ts';
import assert from 'node:assert/strict';
import { validateConfig } from '../src/contracts.ts';
import { supports, requestProvider } from '../src/providers.ts';
import type { ProviderConfig, ChatRequest } from '../src/contracts.ts';
const p: ProviderConfig = {
  id: 'oc',
  type: 'opencode',
  baseUrl: 'http://127.0.0.1:4096',
  authorized: true,
  localInference: false,
  tokenEnv: 'OPENCODE_PASSWORD',
  models: ['thirdparty/model'],
  free: true,
  approximate: true,
};
const chat: ChatRequest = {
  model: 'oc/thirdparty/model',
  messages: [
    { role: 'system', content: 'Only answer the question' },
    { role: 'user', content: 'Hello' },
  ],
};
test('OpenCode configuration requires explicit authorization and loopback', () => {
  const c = { token: 'a'.repeat(32), providers: [p] };
  assert.doesNotThrow(() => validateConfig(c));
  for (const x of [
    { authorized: false },
    { localInference: true },
    { baseUrl: 'https://example.com' },
    { tokenEnv: undefined },
    { models: ['model'] },
  ])
    assert.throws(() => validateConfig({ ...c, providers: [{ ...p, ...x }] }));
});
test('official stateless generation and Basic server auth', async () => {
  const r = await requestProvider({
    p,
    model: p.models[0],
    chat: { ...chat, max_tokens: 30 },
    secret: 'local-server-secret',
    fetcher: async (url, init) => {
      assert.equal(url, 'http://127.0.0.1:4096/api/experimental/generate/text');
      assert.equal(
        new Headers(init?.headers).get('authorization'),
        'Basic ' + Buffer.from('opencode:local-server-secret').toString('base64'),
      );
      const b = JSON.parse(String(init?.body));
      assert.deepEqual(b.model, { providerID: 'thirdparty', id: 'model' });
      assert.match(b.prompt, /advisory/);
      assert.match(b.prompt, /Only answer the question/);
      return Response.json({ data: { text: 'Hello' } });
    },
  });
  const b = (await r.json()) as { choices: Array<{ message: { content: string } }>; usage?: unknown };
  assert.equal(b.choices[0].message.content, 'Hello');
  assert.equal(b.usage, undefined);
});
test('unsupported capabilities and upstream denials are not disguised', async () => {
  assert.equal(supports(p, { ...chat, stream: true }), false);
  assert.equal(supports(p, { ...chat, temperature: 0.5 }), true);
  assert.equal(supports({ ...p, approximate: false }, { ...chat, temperature: 0.5 }), false);
  assert.equal(supports(p, { ...chat, response_format: { type: 'json_schema' } }), false);
  const r = await requestProvider({
    p,
    chat,
    model: p.models[0],
    secret: 'x',
    fetcher: async () => new Response('', { status: 403 }),
  });
  assert.equal(r.status, 403);
});
test('JSON object approximation rejects invalid output', async () => {
  await assert.rejects(
    requestProvider({
      p,
      model: p.models[0],
      chat: { ...chat, response_format: { type: 'json_object' } },
      secret: 'x',
      fetcher: async () => Response.json({ data: { text: 'bad' } }),
    }),
    { status: 502 },
  );
});
