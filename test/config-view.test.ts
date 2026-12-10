import test from './helpers.ts';
import assert from 'node:assert/strict';
import { configView, validateDraft } from '../src/config-view.ts';
import { validateConfig } from '../src/contracts.ts';
const token = 'fixture-token-12345678901234567890';
const provider = {
  id: 'local',
  type: 'openai',
  baseUrl: 'http://127.0.0.1:1234/v1',
  models: ['m'],
  free: true,
  localInference: true,
};
test('safe view excludes secrets and runtime paths', () => {
  const c = configView({
    token,
    stateFile: '/private/path',
    providers: [{ ...provider, secret: 'do-not-copy', tokenEnv: 'MODEL_TOKEN' }],
  });
  assert.equal(c.token, undefined);
  assert.equal(c.stateFile, undefined);
  const providers = c.providers as Array<Record<string, unknown>>;
  assert.equal(providers[0].secret, undefined);
  assert.equal(providers[0].tokenEnv, 'MODEL_TOKEN');
});
test('draft validation rejects credentials, unauthorized cloud and invalid limits', () => {
  for (const draft of [
    { token, providers: [provider] },
    { providers: [{ ...provider, baseUrl: 'https://example.com/v1', localInference: false }] },
    { providers: [provider], maxAttempts: 0 },
    { providers: [{ ...provider, password: 'secret' }] },
  ])
    assert.throws(() => validateDraft(draft, validateConfig, token), { status: 400 });
});
test('valid draft returns model IDs without changing source', () => {
  const d = { providers: [provider], allowCloudFallback: false };
  const result = validateDraft(d, validateConfig, token);
  assert.equal(result.valid, true);
  assert.ok(result.models.includes('local/m'));
  assert.ok(!('token' in d));
});
