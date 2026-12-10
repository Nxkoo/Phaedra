import test, { json, type ListedModels } from './helpers.ts';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { mkdtempSync, writeFileSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { relayOpenAI } from '../src/protocol/openai.ts';
test('OpenAI streaming preserves bytes, requires terminal marker and collects actual usage', async () => {
  const original =
    'data: {"choices":[],"usage":{"prompt_tokens":4,"completion_tokens":2}}\n\ndata: [DONE]\n\n';
  const chunks: Buffer[] = [];
  const usage = await relayOpenAI(new Response(original).body, async (c) => chunks.push(Buffer.from(c)));
  assert.equal(Buffer.concat(chunks).toString(), original);
  assert.equal(usage?.completion_tokens, 2);
  await assert.rejects(
    relayOpenAI(new Response('data: {"choices":[]}\n\n').body, async () => {}),
    { status: 502 },
  );
});
test('clean process starts on loopback using only config and environment', async (t) => {
  const root = mkdtempSync(join(tmpdir(), 'phaedra-launch-')),
    config = join(root, 'gateway.json'),
    state = join(root, 'usage.json');
  const token = 'fixture-release-token-1234567890';
  writeFileSync(
    config,
    JSON.stringify({
      port: 0,
      providers: [
        { id: 'local', type: 'openai', baseUrl: 'http://127.0.0.1:1234/v1', models: ['mock'], free: true },
      ],
    }),
  );
  const child = spawn(process.execPath, ['src/index.ts'], {
    env: { ...process.env, PHAEDRA_CONFIG: config, PHAEDRA_STATE: state, PHAEDRA_TOKEN: token },
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  t.after(async () => {
    if (child.exitCode === null && child.signalCode === null) {
      const exited = once(child, 'exit');
      child.kill();
      await exited;
    }
    rmSync(root, { recursive: true, force: true });
  });
  let output = '';
  const address = await new Promise<string>((resolve, reject) => {
    const timer = setTimeout(() => reject(Error('Gateway launch timed out')), 10000);
    child.once('error', (e) => {
      clearTimeout(timer);
      reject(e);
    });
    child.once('exit', (code) => {
      clearTimeout(timer);
      reject(Error('Gateway exited before readiness: ' + code));
    });
    child.stdout.on('data', (chunk) => {
      output += chunk.toString();
      const m = output.match(/http:\/\/127\.0\.0\.1:\d+\/v1/);
      if (m) {
        clearTimeout(timer);
        resolve(m[0]);
      }
    });
  });
  const response = await fetch(address + '/models', {
    headers: { authorization: 'Bearer ' + token },
    signal: AbortSignal.timeout(3000),
  });
  assert.equal(response.status, 200);
  assert.ok((await json<ListedModels>(response)).data.some((m) => m.id === 'local/mock'));
});
