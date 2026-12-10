import test, { type TestContext } from './helpers.ts';
import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, writeFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { ensureLocalCredentials, readLocalCredentials, credentialPath } from '../src/local-credentials.ts';
import {
  managedPort,
  openCodeCommand,
  openCodeEnv,
  portOccupied,
  waitForOpenCode,
} from '../src/cli/opencode.ts';
import type { ProviderConfig } from '../src/contracts.ts';
function directory(t: TestContext) {
  const root = mkdtempSync(join(tmpdir(), 'phaedra-setup-'));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  return root;
}
const p: ProviderConfig = {
  id: 'opencode',
  type: 'opencode',
  baseUrl: 'http://127.0.0.1:4096',
  authorized: true,
  localInference: false,
  tokenEnv: 'OPENCODE_PASSWORD',
  models: ['provider/model'],
  free: true,
};
test('setup creates distinct local secrets once and never rotates them', (t) => {
  const root = directory(t);
  assert.equal(readLocalCredentials(root), undefined);
  const a = ensureLocalCredentials(root, {}),
    original = readFileSync(credentialPath(root), 'utf8');
  assert.equal(a.PHAEDRA_TOKEN.length, 64);
  assert.notEqual(a.PHAEDRA_TOKEN, a.OPENCODE_PASSWORD);
  const b = ensureLocalCredentials(root, {
    PHAEDRA_TOKEN: 'z'.repeat(64),
    OPENCODE_PASSWORD: 'p'.repeat(64),
  });
  assert.deepEqual(a, b);
  assert.equal(readFileSync(credentialPath(root), 'utf8'), original);
});
test('setup preserves existing credentials and rejects corruption without overwriting', (t) => {
  const root = directory(t);
  const existing = { PHAEDRA_TOKEN: 'a'.repeat(64), OPENCODE_PASSWORD: 'b'.repeat(64) };
  assert.deepEqual(ensureLocalCredentials(root, existing), existing);
  writeFileSync(credentialPath(root), 'invalid');
  assert.throws(() => ensureLocalCredentials(root, {}));
  assert.equal(readFileSync(credentialPath(root), 'utf8'), 'invalid');
});
test('managed launcher rejects unsafe/custom server targets and shell arguments', () => {
  assert.equal(managedPort([p]), 4096);
  assert.equal(managedPort([]), null);
  assert.throws(() => managedPort([{ ...p, baseUrl: 'https://example.org' }]));
  assert.throws(() => managedPort([p, { ...p, baseUrl: 'http://127.0.0.1:4097' }]));
  assert.deepEqual(openCodeCommand(['serve', '--port', '4096'], 'win32', 'C:\\tools\\opencode.cmd'), [
    'cmd.exe',
    '/d',
    '/c',
    'opencode',
    'serve',
    '--port',
    '4096',
  ]);
  assert.throws(() => openCodeCommand(['&whoami'], 'win32', 'C:\\tools\\opencode.cmd'));
  assert.equal(openCodeEnv({ PHAEDRA_TOKEN: 'private' }, 'current').PHAEDRA_TOKEN, undefined);
  assert.equal(openCodeEnv({}, 'current').OPENCODE_PASSWORD, 'current');
});
test('readiness checks local auth and occupied port without inference', async (t) => {
  const pass = 'test-local-password-not-real';
  let calls = 0;
  const server = Bun.serve({
    hostname: '127.0.0.1',
    port: 0,
    fetch: (req) => {
      calls++;
      assert.equal(new URL(req.url).pathname, '/api/info');
      return req.headers.get('authorization') ===
        'Basic ' + Buffer.from('opencode:' + pass).toString('base64')
        ? Response.json({ ok: true })
        : new Response(null, { status: 401 });
    },
  });
  t.after(() => server.stop(true));
  const port = server.port;
  assert.ok(port);
  assert.equal(await portOccupied(port), true);
  await waitForOpenCode(port, pass, new Promise<number>(() => {}), new AbortController().signal);
  assert.equal(calls, 2);
});

test('saved credential file is read without modification', (t) => {
  const root = directory(t);
  const credentials = ensureLocalCredentials(root, {});
  const original = readFileSync(credentialPath(root), 'utf8');
  assert.deepEqual(readLocalCredentials(root), credentials);
  assert.equal(readFileSync(credentialPath(root), 'utf8'), original);
});
