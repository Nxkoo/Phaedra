import test, { type TestContext } from './helpers.ts';
import assert from 'node:assert/strict';
import { existsSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';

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
  return { dir, cli, run, server };
}

test('serve, status and stop manage one gateway end to end', async (t) => {
  const { dir, cli, server } = await workspace(t);

  const running = await cli('status', '--json');
  assert.equal(running.code, 0, running.out);
  assert.equal(JSON.parse(running.out).info.pid, server.pid);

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
