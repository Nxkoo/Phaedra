import assert from 'node:assert/strict';
import { existsSync, mkdtempSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const root = mkdtempSync(join(tmpdir(), 'phaedra-clean-install-'));
const checkout = join(root, 'checkout');
mkdirSync(checkout);
const env: Record<string, string | undefined> = {
  ...process.env,
  BUN_INSTALL_CACHE_DIR: join(root, 'cache'),
};
for (const key of Object.keys(env)) {
  if (key.startsWith('PHAEDRA_') || key.startsWith('OPENCODE_')) delete env[key];
}

function run(command: string[], cwd = process.cwd()) {
  const result = Bun.spawnSync(command, { cwd, env, stdout: 'pipe', stderr: 'inherit' });
  assert.equal(result.exitCode, 0, 'Command failed: ' + command.join(' '));
  return result.stdout;
}

let calls = 0;
const upstream = Bun.serve({
  hostname: '127.0.0.1',
  port: 0,
  fetch: async (request) => {
    assert.equal(new URL(request.url).pathname, '/v1/chat/completions');
    const body = (await request.json()) as { model: string };
    assert.equal(body.model, 'fixture-model');
    calls++;
    return Response.json({
      choices: [{ message: { role: 'assistant', content: 'OK' }, finish_reason: 'stop' }],
      usage: { prompt_tokens: 4, completion_tokens: 1, total_tokens: 5 },
    });
  },
});

async function setup() {
  const child = Bun.spawn([process.execPath, 'run', 'setup'], {
    cwd: checkout,
    env,
    stdin: 'pipe',
    stdout: 'pipe',
    stderr: 'inherit',
  });
  const reader = child.stdout.getReader();
  const decoder = new TextDecoder();
  let pending = '';
  const timeout = setTimeout(() => child.kill(), 180000);
  async function expect(prompt: string) {
    while (!pending.includes(prompt)) {
      const part = await reader.read();
      if (part.done) throw Error('Setup exited before prompt: ' + prompt + '\n' + pending);
      pending += decoder.decode(part.value, { stream: true });
    }
    pending = pending.slice(pending.indexOf(prompt) + prompt.length);
  }
  try {
    const answers = [
      ['Provider (number or name): ', 'custom'],
      ['Exact upstream model ID: ', 'fixture-model'],
      ['Base URL: ', 'http://127.0.0.1:' + upstream.port + '/v1'],
      ['Does this endpoint run inference locally? [y/N]: ', 'y'],
      ['Upstream credential environment variable (optional): ', ''],
      ['Is this model confirmed zero-cost? [y/N]: ', 'y'],
    ];
    for (const [prompt, answer] of answers) {
      await expect(prompt);
      child.stdin.write(answer + '\n');
      child.stdin.flush();
    }
    await expect('Saved local configuration.');
    child.stdin.end();
    while (!(await reader.read()).done) {}
    assert.equal(await child.exited, 0);
  } finally {
    clearTimeout(timeout);
    child.kill();
    await child.exited;
    await reader.cancel().catch(() => {});
    reader.releaseLock();
  }
}

try {
  const archive = join(root, 'source.tar');
  writeFileSync(archive, run(['git', 'archive', '--format=tar', 'HEAD']));
  run(['tar', '-xf', archive, '-C', checkout]);
  for (const path of ['node_modules', 'gateway.json', 'state', 'dist']) {
    assert.ok(!existsSync(join(checkout, path)), 'Non-clean checkout: ' + path);
  }
  await setup();
  assert.equal(calls, 0);
  const configPath = join(checkout, 'gateway.json');
  const credentialsPath = join(checkout, 'state', 'local-credentials.json');
  const config = readFileSync(configPath, 'utf8');
  const credentials = readFileSync(credentialsPath, 'utf8');
  const token = JSON.parse(credentials).PHAEDRA_TOKEN as string;
  assert.match(token, /^[a-f0-9]{64}$/);
  assert.ok(!config.includes(token), 'Token leaked into config');
  assert.ok(existsSync(join(checkout, 'dist', 'dashboard', 'index.html')));
  run([process.execPath, 'run', 'setup'], checkout);
  assert.ok(readFileSync(credentialsPath, 'utf8') === credentials, 'Credentials changed');
  assert.ok(readFileSync(configPath, 'utf8') === config, 'Configuration changed');

  const child = Bun.spawn([process.execPath, 'src/index.ts', 'up'], {
    cwd: checkout,
    env,
    stdout: 'ignore',
    stderr: 'inherit',
    stdin: 'ignore',
  });
  try {
    const base = 'http://127.0.0.1:8787';
    let ready = false;
    for (let i = 0; i < 100; i++) {
      try {
        ready = (await fetch(base + '/health', { signal: AbortSignal.timeout(300) })).ok;
      } catch {}
      if (ready || child.exitCode !== null) break;
      await Bun.sleep(100);
    }
    assert.ok(ready, 'Clean installation did not start');
    const headers = { authorization: 'Bearer ' + token, 'content-type': 'application/json' };
    assert.equal((await fetch(base + '/v1/models')).status, 401);
    const models = await fetch(base + '/v1/models', { headers });
    assert.ok(models.ok && (await models.text()).includes('custom/fixture-model'));
    const page = await fetch(base + '/');
    assert.ok(page.ok && (await page.text()).includes('Phaedra'));
    const completion = await fetch(base + '/v1/chat/completions', {
      method: 'POST',
      headers,
      body: JSON.stringify({
        model: 'custom/fixture-model',
        messages: [{ role: 'user', content: 'Reply with OK.' }],
        max_tokens: 8,
        stream: false,
      }),
      signal: AbortSignal.timeout(10000),
    });
    assert.ok(completion.ok && (await completion.text()).includes('"content":"OK"'));
    assert.equal(calls, 1);
    assert.ok(existsSync(join(checkout, 'state', 'usage.sqlite')));
  } finally {
    child.kill('SIGTERM');
    await child.exited;
  }
  assert.ok(!existsSync(join(checkout, 'state', 'usage.sqlite.lock')));
  console.log(
    'Clean source installation passed: setup, repeat setup, launch, auth, dashboard, local fixture, state, shutdown.',
  );
} finally {
  await upstream.stop(true);
  rmSync(root, { recursive: true, force: true });
}
