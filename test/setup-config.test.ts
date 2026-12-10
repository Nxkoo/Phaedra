import test from './helpers.ts';
import assert from 'node:assert/strict';
import { initialConfig } from '../src/cli/setup-config.ts';

const token = 'fixture-token-not-a-real-secret';

test('generic local setup does not require OpenCode or enable cloud fallback', () => {
  const config = initialConfig(
    { provider: 'ollama', model: 'model:tag', authorized: true, free: true },
    token,
  );
  assert.equal(config.providers[0].type, 'openai');
  assert.equal(config.providers[0].localInference, true);
  assert.equal(config.providers[0].tokenEnv, undefined);
  assert.equal(config.allowCloudFallback, false);
  assert.ok(!('token' in config));
});

test('authorized remote setup keeps paid status and credentials external', () => {
  const config = initialConfig(
    { provider: 'openrouter', model: 'vendor/model', authorized: true, free: false },
    token,
  );
  assert.equal(config.providers[0].free, false);
  assert.equal(config.providers[0].localInference, false);
  assert.equal(config.providers[0].tokenEnv, 'OPENROUTER_API_KEY');
  assert.throws(() =>
    initialConfig({ provider: 'openrouter', model: 'vendor/model', authorized: false, free: true }, token),
  );
});

test('custom compatible endpoint supports explicit local or relay classification', () => {
  const selection = {
    provider: 'custom',
    model: 'model',
    baseUrl: 'http://127.0.0.1:9000/v1',
    tokenEnv: 'CUSTOM_API_KEY',
    localInference: true,
    authorized: true,
    free: false,
  };
  assert.equal(initialConfig(selection, token).providers[0].localInference, true);
  assert.equal(
    initialConfig({ ...selection, localInference: false }, token).providers[0].localInference,
    false,
  );
  assert.throws(() =>
    initialConfig({ ...selection, baseUrl: 'https://opencode.ai/zen/v1', localInference: false }, token),
  );
});

test('OpenCode is optional and retains explicit approximation and capability limits', () => {
  const config = initialConfig(
    { provider: 'opencode', model: 'provider/model', authorized: true, free: true },
    token,
  );
  assert.equal(config.providers[0].approximate, true);
  assert.equal(config.providers[0].capabilities?.streaming, false);
  assert.equal(config.providers[0].localInference, false);
});
