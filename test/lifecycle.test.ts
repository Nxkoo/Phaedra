import assert from 'node:assert/strict';
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { ensureLocalCredentials } from '../src/local-credentials.ts';
import test, { type TestContext } from './helpers.ts';

const entry = resolve('src/index.ts');

/**
 * A temporary workspace with its own config and state, plus helpers to run the CLI in it.
 * Everything is spawned asynchronously: a blocking spawnSync would stop this process from
 * reaping the gateway child, which then lingers as a zombie on Linux and macOS.
 */
async function workspace(t: TestContext) {
  const dir = mkdtempSync(join(tmpdir(), 'phaedra-lifecycle-'));
  writeFileSync(
    join(dir, 'gateway.json'),
    JSON.stringify({
      port: 0,
      providers: [
        { id: 'local', type: 'openai', baseUrl: 'http://127.0.0.1:9/v1', models: ['m'], free: true },
      ],
    }),
  );
  const env: Record<string, string | undefined> = {
    ...process.env,
    PHAEDRA_TOKEN: 'lifecycle-test-token-not-a-secret',
    NO_COLOR: '1',
  };
  delete env.PHAEDRA_CONFIG;
  delete env.PHAEDRA_STATE;
  const run = async (extra: Record<string, string>, args: string[]) => {
    const p = Bun.spawn([process.execPath, entry, ...args], {
      cwd: dir,
      env: { ...env, ...extra },
      stdout: 'pipe',
      stderr: 'pipe',
    });
    const [out, err, code] = await Promise.all([
      new Response(p.stdout).text(),
      new Response(p.stderr).text(),
      p.exited,
    ]);
    return { code, out: out + err };
  };
  const cli = (...args: string[]) => run({}, args);
  const server = Bun.spawn([process.execPath, entry, 'serve', '--log-format', 'json'], {
    cwd: dir,
    env,
    stdout: 'pipe',
    stderr: 'pipe',
  });
  t.after(async () => {
    server.kill();
    await server.exited;
    rmSync(dir, { recursive: true, force: true });
  });
  const reader = server.stdout.getReader();
  let banner = '';
  const deadline = Date.now() + 10000;
  while (!/\/v1/.test(banner) && Date.now() < deadline) {
    const chunk = await reader.read();
    if (chunk.done) break;
    banner += new TextDecoder().decode(chunk.value);
  }
  reader.releaseLock();
  assert.match(banner, /http:\/\/127\.0\.0\.1:\d+\/v1/);
  return { dir, cli, run, server, env };
}

test('serve, status and stop manage one gateway end to end', async (t) => {
  const { dir, cli, server } = await workspace(t);

  const running = await cli('status', '--json');
  assert.equal(running.code, 0, running.out);
  const { info } = JSON.parse(running.out);
  assert.equal(info.pid, server.pid);

  const status = await cli('status');
  assert.equal(status.code, 0, status.out);
  const base = 'http://127.0.0.1:' + info.port;
  for (const [label, url] of [
    ['Dashboard', base + '/'],
    ['API', base + '/v1'],
    ['Docs', base + '/docs'],
  ]) {
    assert.ok(
      status.out.split('\n').some((line) => line.trim().startsWith(label) && line.trim().endsWith(url)),
      status.out,
    );
  }

  const second = await cli('serve');
  assert.equal(second.code, 1);
  assert.match(second.out, /already running \(PID \d+ at http:\/\/127\.0\.0\.1:\d+\)/);

  const stopped = await cli('stop');
  assert.equal(stopped.code, 0, stopped.out);
  assert.equal(await server.exited, 0);
  const stderr = await new Response(server.stderr).text();
  assert.match(stderr, /"msg":"shutdown requested"/);
  assert.match(stderr, /"msg":"gateway stopped"/);
  assert.ok(!existsSync(join(dir, 'state', 'usage.sqlite.lock')));
  assert.ok(!existsSync(join(dir, 'state', 'phaedra.runtime.json')));

  assert.equal((await cli('status')).code, 3);
  assert.equal((await cli('stop')).code, 0);
});

test('two concurrent up commands recover an orphaned lock and start exactly one gateway', async (t) => {
  const { dir, cli, server, env } = await workspace(t);
  ensureLocalCredentials(dir, env);
  const lock = join(dir, 'state', 'usage.sqlite.lock');

  server.kill('SIGKILL');
  await server.exited;
  assert.equal(readFileSync(lock, 'utf8').trim(), String(server.pid));

  // With port 0, the state lock itself must prevent both gateways from starting.
  const contenders = Array.from({ length: 2 }, () =>
    Bun.spawn([process.execPath, entry, 'up'], { cwd: dir, env, stdout: 'ignore', stderr: 'pipe' }),
  );
  t.after(async () => {
    for (const process of contenders) if (process.exitCode === null) process.kill('SIGKILL');
    await Promise.all(contenders.map((process) => process.exited));
  });

  let loser = contenders.find((process) => process.exitCode !== null);
  for (let attempt = 0; !loser && attempt < 250; attempt++) {
    await Bun.sleep(20);
    loser = contenders.find((process) => process.exitCode !== null);
  }
  assert.ok(loser, 'one of the concurrent up commands must exit');
  assert.equal(loser.exitCode, 1);
  assert.match(await new Response(loser.stderr).text(), /Phaedra is already running/);
  const winner = contenders.find((process) => process !== loser);
  assert.ok(winner);
  let status = await cli('status', '--json');
  for (let attempt = 0; status.code !== 0 && attempt < 50; attempt++) {
    await Bun.sleep(20);
    status = await cli('status', '--json');
  }
  assert.equal(status.code, 0, status.out);
  assert.equal(JSON.parse(status.out).info.pid, winner.pid);
  assert.equal(readFileSync(lock, 'utf8').trim(), String(winner.pid));
  assert.equal((await cli('stop')).code, 0);
  assert.equal(await winner.exited, 0);
});

test('stop refuses without the token, and --force terminates and cleans up', async (t) => {
  const { dir, run, server } = await workspace(t);
  const wrongToken = { PHAEDRA_TOKEN: 'not-the-gateway-token-0000000000' };

  const refused = await run(wrongToken, ['stop']);
  assert.equal(refused.code, 1);
  assert.match(refused.out, /did not accept a graceful stop request/);
  assert.equal(server.exitCode, null, 'gateway must still be running');

  const forced = await run(wrongToken, ['stop', '--force']);
  assert.equal(forced.code, 0, forced.out);
  await server.exited;
  assert.ok(!existsSync(join(dir, 'state', 'usage.sqlite.lock')), 'lock removed after --force');
  assert.ok(!existsSync(join(dir, 'state', 'phaedra.runtime.json')));
  assert.equal((await run({}, ['status'])).code, 3);
});
