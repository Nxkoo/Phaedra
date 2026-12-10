import test from './helpers.ts';
import assert from 'node:assert/strict';
import { setting } from '../src/environment.ts';
import { validateConfig } from '../src/contracts.ts';

test('settings resolve only the configured environment', () => {
  assert.equal(setting('TOKEN', { PHAEDRA_TOKEN: 'fixture' }), 'fixture');
  assert.equal(setting('CONFIG', { PHAEDRA_CONFIG: 'custom.json' }), 'custom.json');
  assert.equal(setting('STATE', {}), undefined);
});

test('routing namespace and gateway authentication token are reserved', () => {
  const provider = {
    id: 'local',
    type: 'openai',
    baseUrl: 'http://127.0.0.1:1234/v1',
    models: ['m'],
    free: true,
  };
  const token = 'a'.repeat(32);
  assert.throws(() => validateConfig({ token, providers: [{ ...provider, id: 'phaedra' }] }));
  assert.throws(() => validateConfig({ token, providers: [{ ...provider, tokenEnv: 'PHAEDRA_TOKEN' }] }));
});
