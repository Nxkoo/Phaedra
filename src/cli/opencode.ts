import { mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { createConnection } from 'node:net';
import type { ProviderConfig } from '../contracts.ts';

export function openCodeCommand(
  args: string[],
  platform = process.platform,
  path = Bun.which('opencode'),
): string[] {
  if (!path) throw Error('OpenCode is not installed or is missing from PATH');
  if (platform === 'win32' && /\.(cmd|bat)$/i.test(path)) {
    if (args.some((arg) => !/^[A-Za-z0-9_.-]+$/.test(arg))) throw Error('Unsafe OpenCode launcher argument');
    return ['cmd.exe', '/d', '/c', 'opencode', ...args];
  }
  return [path, ...args];
}
export function openCodeWorkspace(root = process.cwd()) {
  const path = join(root, 'state', 'opencode-workspace');
  mkdirSync(path, { recursive: true });
  return path;
}
export function managedPort(providers: ProviderConfig[]): number | null {
  const oc = providers.filter((p) => p.type === 'opencode');
  if (!oc.length) return null;
  const urls = new Set(oc.map((p) => p.baseUrl.replace(/\/+$/, '')));
  if (urls.size !== 1 || oc.some((p) => p.tokenEnv !== 'OPENCODE_PASSWORD'))
    throw Error(
      'Managed startup requires a single OpenCode server and OPENCODE_PASSWORD; use manual startup for custom providers',
    );
  const url = new URL(oc[0].baseUrl);
  const port = Number(url.port);
  if (
    url.protocol !== 'http:' ||
    url.hostname !== '127.0.0.1' ||
    url.pathname !== '/' ||
    !Number.isInteger(port) ||
    port < 1 ||
    port > 65535
  )
    throw Error('Managed OpenCode must use http://127.0.0.1:<port>');
  return port;
}
export function portOccupied(port: number): Promise<boolean> {
  if (port === 0) return Promise.resolve(false);
  return new Promise((resolve, reject) => {
    const socket = createConnection({ host: '127.0.0.1', port });
    const timer = setTimeout(() => {
      socket.destroy();
      reject(Error('Port check timed out: ' + port));
    }, 1000);
    const finish = (occupied: boolean) => {
      clearTimeout(timer);
      socket.destroy();
      resolve(occupied);
    };
    socket.once('connect', () => finish(true));
    socket.once('error', (e) => {
      clearTimeout(timer);
      socket.destroy();
      if ('code' in e && e.code === 'ECONNREFUSED') resolve(false);
      else reject(Error('Cannot verify local port ' + port));
    });
  });
}
export function openCodeEnv(env: Record<string, string | undefined>, password: string) {
  const child: Record<string, string | undefined> = { ...env, OPENCODE_PASSWORD: password };
  for (const key of [
    'PHAEDRA_TOKEN',
    'PHAEDRA_CONFIG',
    'PHAEDRA_STATE',
    'PHAEDRA_DASHBOARD',
    'OPENCODE_SERVER_PASSWORD',
    'OPENCODE_SERVER_USERNAME',
  ])
    delete child[key];
  return child;
}
export async function waitForOpenCode(
  port: number,
  password: string,
  exited: Promise<number>,
  signal: AbortSignal,
) {
  const url = 'http://127.0.0.1:' + port + '/api/info';
  const headers = { Authorization: 'Basic ' + Buffer.from('opencode:' + password).toString('base64') };
  let stopped = false;
  void exited.then(
    () => {
      stopped = true;
    },
    () => {
      stopped = true;
    },
  );
  const deadline = Date.now() + 30000;
  while (Date.now() < deadline && !signal.aborted && !stopped) {
    try {
      const r = await fetch(url, {
        headers,
        redirect: 'error',
        signal: AbortSignal.any([signal, AbortSignal.timeout(1200)]),
      });
      const ok = r.ok;
      await r.body?.cancel();
      if (ok) {
        const unauth = await fetch(url, {
          redirect: 'error',
          signal: AbortSignal.any([signal, AbortSignal.timeout(1200)]),
        });
        const protectedServer = unauth.status === 401 || unauth.status === 403;
        await unauth.body?.cancel();
        if (!protectedServer) throw Error('OpenCode did not require authentication');
        return;
      }
    } catch (e) {
      if (e instanceof Error && e.message === 'OpenCode did not require authentication') throw e;
    }
    await Bun.sleep(250);
  }
  throw Error(
    signal.aborted
      ? 'Startup cancelled'
      : stopped
        ? 'OpenCode exited before readiness'
        : 'OpenCode authentication/readiness timed out',
  );
}
export async function stopChild(child: ReturnType<typeof Bun.spawn>) {
  if (child.exitCode !== null || child.signalCode !== null) return;
  if (process.platform === 'win32') {
    const kill = Bun.spawn(['taskkill.exe', '/PID', String(child.pid), '/T', '/F'], {
      stdout: 'ignore',
      stderr: 'ignore',
    });
    await kill.exited;
  } else child.kill('SIGTERM');
  const stopped = await Promise.race([child.exited.then(() => true), Bun.sleep(3000).then(() => false)]);
  if (!stopped) child.kill('SIGKILL');
  await child.exited;
}
