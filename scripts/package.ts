import {
  cpSync,
  mkdirSync,
  existsSync,
  writeFileSync,
  readFileSync,
  chmodSync,
  rmSync,
  mkdtempSync,
} from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { tmpdir } from 'node:os';
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { z } from 'zod';

const pkg = z.object({ version: z.string() }).parse(JSON.parse(readFileSync('package.json', 'utf8')));
const manifest = z
  .object({ tag: z.string() })
  .parse(JSON.parse(readFileSync('release/manifest.json', 'utf8')));
if (manifest.tag !== 'v' + pkg.version || !/^v\d+\.\d+\.\d+-rc\.\d+$/.test(manifest.tag))
  throw Error('Release manifest/version mismatch');
const folder = 'phaedra-' + manifest.tag + '-' + process.platform + '-' + process.arch;
const target = resolve('dist', folder),
  archive = resolve('dist', folder + '.tar.gz');
const exe = process.platform === 'win32' ? 'phaedra.exe' : 'phaedra';
rmSync(target, { recursive: true, force: true });
mkdirSync(target, { recursive: true });
function run(command: string, args: string[], cwd = process.cwd()) {
  const p = spawnSync(command, args, { stdio: 'inherit', cwd });
  if (p.error) throw p.error;
  if (p.status !== 0) throw Error('Packaging check failed: ' + command + ' ' + args.join(' '));
}
if (!existsSync('dist/dashboard/index.html') || !existsSync('dist/dashboard/docs/scalar.js'))
  run(process.execPath, ['run', 'build:ui']);
for (const path of [
  'docs',
  'README.md',
  'SECURITY.md',
  'LICENSE',
  'CHANGELOG.md',
  'CONTRIBUTING.md',
  'gateway.example.json',
  'gateway.opencode.example.json',
  'release/manifest.json',
  'scripts/start.ps1',
  'scripts/start.sh',
  'dist/dashboard',
]) {
  mkdirSync(dirname(join(target, path)), { recursive: true });
  cpSync(path, join(target, path), { recursive: true });
}
run(process.execPath, ['build', '--compile', 'src/index.ts', '--outfile', join(target, exe)]);
if (process.platform !== 'win32') {
  chmodSync(join(target, exe), 0o755);
  chmodSync(join(target, 'scripts/start.sh'), 0o755);
}
const notices = join(target, 'licenses');
mkdirSync(notices);
const licenseUrl = 'https://raw.githubusercontent.com/oven-sh/bun/bun-v' + Bun.version + '/LICENSE.md';
const runtimeLicense = await fetch(licenseUrl, { signal: AbortSignal.timeout(30000), redirect: 'error' });
if (!runtimeLicense.ok) throw Error('Cannot obtain exact Bun runtime license');
writeFileSync(join(notices, 'bun-LICENSE.md'), await runtimeLicense.text());
for (const dependency of [
  'hono',
  'zod',
  'react',
  'react-dom',
  'scheduler',
  'tailwindcss',
  '@scalar/api-reference',
]) {
  const root = join('node_modules', dependency),
    license = ['LICENSE', 'LICENSE.md', 'LICENSE.txt'].map((n) => join(root, n)).find(existsSync);
  if (!license) throw Error('Missing bundled dependency license: ' + dependency);
  const name = dependency.replace('/', '-');
  cpSync(license, join(notices, name + '-LICENSE'));
  // The Scalar browser bundle inlines its own dependencies; ship their notices too.
  if (existsSync(join(root, 'THIRD_PARTY_NOTICES')))
    cpSync(join(root, 'THIRD_PARTY_NOTICES'), join(notices, name + '-THIRD_PARTY_NOTICES'));
}
writeFileSync(
  join(target, 'BUILD.json'),
  JSON.stringify(
    {
      version: pkg.version,
      bun: Bun.version,
      platform: process.platform,
      arch: process.arch,
      commit: process.env.GITHUB_SHA ?? null,
    },
    null,
    2,
  ) + '\n',
);
run('tar', ['-czf', archive, '-C', dirname(target), folder]);
const clean = mkdtempSync(join(tmpdir(), 'phaedra-package-'));
try {
  run('tar', ['-xzf', archive, '-C', clean]);
  const extracted = join(clean, folder);
  if (
    existsSync(join(extracted, 'gateway.json')) ||
    existsSync(join(extracted, 'state')) ||
    existsSync(join(extracted, '.env'))
  )
    throw Error('Unexpected private state in package');
  const token = 'fixture-portable-token-not-a-secret';
  const upstream = Bun.serve({
    hostname: '127.0.0.1',
    port: 0,
    fetch: () =>
      Response.json({
        choices: [{ message: { role: 'assistant', content: 'portable OK' }, finish_reason: 'stop' }],
      }),
  });
  writeFileSync(
    join(extracted, 'gateway.json'),
    JSON.stringify({
      port: 0,
      providers: [
        {
          id: 'fixture',
          type: 'openai',
          baseUrl: 'http://127.0.0.1:' + upstream.port + '/v1',
          models: ['m'],
          free: true,
        },
      ],
    }),
  );
  const proc = Bun.spawn([join(extracted, exe)], {
    cwd: extracted,
    env: {
      ...process.env,
      PHAEDRA_CONFIG: join(extracted, 'gateway.json'),
      PHAEDRA_STATE: join(extracted, 'state', 'usage.sqlite'),
      PHAEDRA_DASHBOARD: join(extracted, 'dist', 'dashboard'),
      PHAEDRA_TOKEN: token,
    },
    stdout: 'pipe',
    stderr: 'inherit',
  });
  const reader = proc.stdout.getReader();
  const decoder = new TextDecoder();
  let output = '',
    address: string | undefined,
    timer: ReturnType<typeof setTimeout> | undefined;
  try {
    const ready = (async () => {
      while (true) {
        const item = await reader.read();
        if (item.done) throw Error('Packaged gateway exited');
        output += decoder.decode(item.value, { stream: true });
        const match = output.match(/http:\/\/127\.0\.0\.1:\d+\/v1/);
        if (match) return match[0];
      }
    })();
    address = await Promise.race([
      ready,
      new Promise<never>((_, reject) => {
        timer = setTimeout(() => reject(Error('Packaged gateway startup timeout')), 12000);
      }),
    ]);
    const root = address.slice(0, -3);
    const headers = { authorization: 'Bearer ' + token, 'content-type': 'application/json' };
    const health = await fetch(root + '/health', { signal: AbortSignal.timeout(3000) });
    if (!health.ok) throw Error('Portable health failed');
    const page = await fetch(root + '/', { signal: AbortSignal.timeout(3000) });
    if (!page.ok || !(await page.text()).includes('Phaedra')) throw Error('Portable dashboard failed');
    const docs = await fetch(root + '/docs/scalar.js', { signal: AbortSignal.timeout(3000) });
    await docs.body?.cancel();
    if (!docs.ok) throw Error('Portable API reference failed');
    const result = await fetch(address + '/chat/completions', {
      method: 'POST',
      headers,
      body: JSON.stringify({ model: 'fixture/m', messages: [{ role: 'user', content: 'test' }] }),
      signal: AbortSignal.timeout(5000),
    });
    if (!result.ok || !(await result.text()).includes('portable OK'))
      throw Error('Portable completion failed');
    run(join(extracted, exe), ['presets'], extracted);
    run(join(extracted, exe), ['config', 'validate', 'gateway.example.json'], extracted);
  } finally {
    if (timer) clearTimeout(timer);
    proc.kill();
    await proc.exited;
    await reader.cancel().catch(() => {});
    reader.releaseLock();
    await upstream.stop(true);
  }
} finally {
  rmSync(clean, { recursive: true, force: true });
}
const checksum = createHash('sha256').update(readFileSync(archive)).digest('hex');
writeFileSync(archive + '.sha256', checksum + '  ' + folder + '.tar.gz\n');
console.log('Verified packaged runtime: ' + archive);
