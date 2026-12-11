import { rmSync } from 'node:fs';
import { setting } from '../../environment.ts';
import { readLocalCredentials } from '../../local-credentials.ts';
import { processAlive, readLockPid, withStateLockGuard } from '../../lock.ts';
import { type RuntimeInfo, readRuntime, statePaths } from '../../server.ts';
import { readConfigFile, urls } from '../context.ts';
import { dim, failure, green, printJSON, red, success, table, warning } from '../output.ts';
import { type Command, UsageError } from '../program.ts';

type State =
  | { state: 'running'; healthy: boolean; info: RuntimeInfo }
  | { state: 'running'; healthy: false; pid: number }
  | { state: 'stopped'; staleLock?: string };

/** Works out whether the gateway for the active configuration is running. */
async function inspect(): Promise<State> {
  const { stateFile, runtimeFile } = statePaths(await readConfigFile());
  const lock = stateFile + '.lock';
  const pid = readLockPid(lock);
  if (pid === undefined || !processAlive(pid))
    return { state: 'stopped', ...(pid !== undefined ? { staleLock: lock } : {}) };
  const info = readRuntime(runtimeFile);
  // A lock without a matching runtime file comes from a gateway older than this CLI.
  if (!info || info.pid !== pid) return { state: 'running', healthy: false, pid };
  let healthy = false;
  try {
    const r = await fetch('http://127.0.0.1:' + info.port + '/health', { signal: AbortSignal.timeout(2000) });
    healthy = r.ok;
    await r.body?.cancel();
  } catch {}
  return { state: 'running', healthy, info };
}

function uptime(since: string) {
  const s = Math.max(0, Math.floor((Date.now() - Date.parse(since)) / 1000));
  const h = Math.floor(s / 3600),
    m = Math.floor((s % 3600) / 60);
  return h ? h + 'h ' + m + 'm' : m ? m + 'm ' + (s % 60) + 's' : s + 's';
}

export const status: Command = {
  name: 'status',
  summary: 'Show gateway health, Dashboard, API and Docs URLs, and uptime',
  description: 'Exit codes: 0 running and healthy, 1 running but not answering, 3 not running.',
  flags: [{ name: 'json', description: 'Print the status as JSON' }],
  async run({ flags }) {
    const s = await inspect();
    if (flags.json) {
      printJSON(s);
    } else if (s.state === 'stopped') {
      console.log(dim('●') + ' Phaedra is not running');
      if (s.staleLock) console.log(warning('Stale lock left by a crashed gateway: ' + s.staleLock));
    } else if ('info' in s) {
      const i = s.info;
      const addresses = urls(i.port);
      console.log(
        (s.healthy ? green('●') : red('●')) + ' Phaedra is running' + (s.healthy ? '' : ' but not answering'),
      );
      console.log(
        table(
          ['', ''],
          [
            ['Dashboard', addresses.console],
            ['API', addresses.api],
            ['Docs', addresses.docs],
            ['PID', String(i.pid)],
            ['Uptime', uptime(i.startedAt)],
            ['Version', i.version],
            ['Config', i.config],
          ],
        ).replace(/^.*\n/, ''),
      );
    } else {
      console.log(red('●') + ' A gateway holds the state lock (PID ' + s.pid + ') but reports no address');
      console.log(dim("  It predates 'phaedra status'; stop it with 'phaedra stop --force' or Ctrl+C."));
    }
    return s.state === 'stopped' ? 3 : s.healthy ? 0 : 1;
  },
};

/**
 * Waits until the gateway is gone: its lock no longer names this PID (a graceful
 * shutdown releases it as its last step) or the PID has disappeared. Checking the
 * lock matters on POSIX, where an exited child of the caller lingers as a zombie
 * and still answers kill(pid, 0) until it is reaped.
 */
async function waitForExit(pid: number, lock: string, ms: number) {
  const gone = () => readLockPid(lock) !== pid || !processAlive(pid);
  const deadline = Date.now() + ms;
  while (Date.now() < deadline) {
    if (gone()) return true;
    await Bun.sleep(100);
  }
  return gone();
}

export const stop: Command = {
  name: 'stop',
  summary: 'Stop the running gateway gracefully',
  description:
    'Asks the gateway to drain in-flight requests and exit (POST /gateway/shutdown with the\n' +
    'local token). --force terminates the process instead, e.g. for a gateway that predates\n' +
    'this command; it skips draining and, on Windows, does not stop a managed OpenCode child.',
  flags: [
    { name: 'force', description: 'Terminate the process if a graceful stop is not possible' },
    { name: 'timeout', value: '<seconds>', description: 'How long to wait for exit (default: 15)' },
  ],
  async run({ flags }) {
    const timeout = flags.timeout === undefined ? 15 : Number(flags.timeout);
    if (!Number.isFinite(timeout) || timeout <= 0) throw new UsageError('Invalid --timeout');
    const { stateFile, runtimeFile } = statePaths(await readConfigFile());
    const lock = stateFile + '.lock';
    const s = await inspect();
    if (s.state === 'stopped') {
      console.log(dim('Phaedra is not running.'));
      return 0;
    }
    const pid = 'info' in s ? s.info.pid : s.pid;
    let requested = false;
    if ('info' in s) {
      const token = setting('TOKEN') ?? readLocalCredentials()?.PHAEDRA_TOKEN;
      if (token) {
        try {
          const r = await fetch('http://127.0.0.1:' + s.info.port + '/gateway/shutdown', {
            method: 'POST',
            headers: { authorization: 'Bearer ' + token },
            signal: AbortSignal.timeout(3000),
          });
          requested = r.status === 202;
          await r.body?.cancel();
        } catch {}
      }
    }
    if (requested) {
      console.log(dim('Stopping Phaedra (PID ' + pid + ')...'));
      if (await waitForExit(pid, lock, timeout * 1000)) {
        console.log(success('Stopped'));
        return 0;
      }
      if (!flags.force) {
        console.error(failure('Still running after ' + timeout + 's; retry with --force'));
        return 1;
      }
    } else if (!flags.force) {
      console.error(failure('The gateway (PID ' + pid + ') did not accept a graceful stop request'));
      console.error(dim("  Run 'phaedra stop --force' to terminate it."));
      return 1;
    }
    process.kill(pid);
    if (await waitForExit(pid, lock, 5000)) {
      // A killed gateway cannot release its own files; we confirmed it is gone, so do it here.
      withStateLockGuard(stateFile, () => {
        if (readRuntime(runtimeFile)?.pid === pid) rmSync(runtimeFile, { force: true });
        if (readLockPid(lock) === pid) rmSync(lock, { force: true });
      });
      console.log(success('Terminated PID ' + pid));
      return 0;
    }
    console.error(failure('Could not terminate PID ' + pid));
    return 1;
  },
};
