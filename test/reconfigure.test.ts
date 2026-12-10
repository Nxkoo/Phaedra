import test from './helpers.ts';
import assert from 'node:assert/strict';
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { initialConfig, reconfiguredConfig, replaceConfiguration } from '../src/cli/setup-config.ts';
import { validateConfig } from '../src/contracts.ts';
import { ensureLocalCredentials, credentialPath } from '../src/local-credentials.ts';
import { acquireStateLock } from '../src/lock.ts';

const token = 'fixture-reconfigure-token-not-real';

function fixture(t: import('./helpers.ts').TestContext) {
  const root = mkdtempSync(join(tmpdir(), 'phaedra-reconfigure-'));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const path = join(root, 'gateway.json');
  const stateFile = join(root, 'usage.sqlite');
  const config = initialConfig({ provider: 'ollama', model: 'old', authorized: true, free: true }, token);
  const previous = validateConfig({
    ...config,
    token,
    port: 0,
    stateFile,
    maxConcurrent: 3,
    allowCloudFallback: true,
    providers: [{ ...config.providers[0], dailyLimit: 17, minuteLimit: 2 }],
    routes: { 'phaedra/custom': ['ollama/old'] },
  });
  const original = JSON.stringify({ ...previous, token: undefined }, null, 2) + '\n';
  writeFileSync(path, original);
  writeFileSync(stateFile, 'fixture-ledger');
  ensureLocalCredentials(root, {});
  const next = reconfiguredConfig(
    previous,
    initialConfig({ provider: 'ollama', model: 'new', authorized: true, free: true }, token),
  );
  return { root, path, stateFile, previous, original, next };
}

test('reconfigure replaces providers and routes without losing state or settings', async (t) => {
  const { root, path, stateFile, previous, original, next } = fixture(t);
  const credentials = readFileSync(credentialPath(root), 'utf8');
  const backup = await replaceConfiguration(path, original, previous, next, token, root);
  assert.equal(readFileSync(backup, 'utf8'), original);
  assert.equal(readFileSync(stateFile, 'utf8'), 'fixture-ledger');
  assert.equal(readFileSync(credentialPath(root), 'utf8'), credentials);
  assert.equal(existsSync(stateFile + '.lock'), false);
  assert.deepEqual(JSON.parse(readFileSync(path, 'utf8')), JSON.parse(JSON.stringify(next)));
  assert.equal(next.providers[0].models[0], 'new');
  assert.equal(next.providers[0].dailyLimit, 17);
  assert.equal(next.providers[0].minuteLimit, 2);
  assert.equal(next.maxConcurrent, 3);
  assert.equal(next.port, 0);
  assert.equal(next.stateFile, stateFile);
  assert.equal(next.allowCloudFallback, false);
  assert.equal(next.routes, undefined);
  assert.ok(!('token' in next));
});

test('reconfigure refuses invalid, changed or locked configurations', async (t) => {
  const { root, path, stateFile, previous, original, next } = fixture(t);
  await assert.rejects(
    replaceConfiguration(path, original, previous, { ...next, providers: [] }, token, root),
  );
  assert.equal(readFileSync(path, 'utf8'), original);
  const unlock = acquireStateLock(stateFile);
  try {
    await assert.rejects(replaceConfiguration(path, original, previous, next, token, root), /locked/);
  } finally {
    unlock();
  }
  writeFileSync(path, original + '\n');
  await assert.rejects(replaceConfiguration(path, original, previous, next, token, root), /changed/);
  assert.equal(readFileSync(path, 'utf8'), original + '\n');
  assert.equal(existsSync(join(root, 'state', 'config-backups')), false);
  assert.equal(readFileSync(stateFile, 'utf8'), 'fixture-ledger');
});
