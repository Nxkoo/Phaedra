import { Database } from 'bun:sqlite';
import { closeSync, mkdirSync, openSync, readFileSync, unlinkSync, writeFileSync } from 'node:fs';
import { dirname } from 'node:path';

const code = (e: unknown) => (e instanceof Error && 'code' in e ? e.code : undefined);

/** True if a process with this PID exists (signal 0 only probes). */
export function processAlive(pid: number) {
  try {
    process.kill(pid, 0);
    return true;
  } catch (e) {
    return code(e) !== 'ESRCH';
  }
}

/** The state file is held by another process, or by a stale lock left after a crash. */
export class StateLockedError extends Error {
  constructor(
    readonly lockPath: string,
    readonly pid: number | undefined,
    readonly alive: boolean,
  ) {
    super(
      alive
        ? 'Usage state is locked by another Phaedra process' + (pid ? ' (PID ' + pid + ')' : '')
        : 'Usage state is locked by a stale lock' +
            (pid ? ' from PID ' + pid + ', which is no longer running' : '') +
            '; if no gateway is running, delete ' +
            lockPath,
    );
  }
}

export function readLockPid(lockPath: string): number | undefined {
  try {
    const pid = Number(readFileSync(lockPath, 'utf8').trim());
    return Number.isInteger(pid) && pid > 0 && pid <= 0x7fffffff ? pid : undefined;
  } catch {
    return undefined;
  }
}

/** Serialize changes to the PID file. SQLite releases the transaction lock on process exit. */
export function withStateLockGuard<T>(path: string, action: () => T): T {
  const guard = new Database(path + '.lock-guard.sqlite');
  try {
    guard.run('PRAGMA busy_timeout = 2000');
    return guard.transaction(action).immediate();
  } finally {
    guard.close();
  }
}

export function acquireStateLock(path: string, recoverStale = false) {
  const lock = path + '.lock';
  mkdirSync(dirname(lock), { recursive: true });
  return withStateLockGuard(path, () => createStateLock(lock, recoverStale));
}

function createStateLock(lock: string, recoverStale: boolean) {
  let fd: number;
  try {
    fd = openSync(lock, 'wx', 0o600);
  } catch (e) {
    if (code(e) !== 'EEXIST') throw e;
    const pid = readLockPid(lock);
    const alive = pid === undefined || processAlive(pid);
    if (!recoverStale || alive || readLockPid(lock) !== pid) throw new StateLockedError(lock, pid, alive);
    unlinkSync(lock);
    fd = openSync(lock, 'wx', 0o600);
  }
  try {
    writeFileSync(fd, String(process.pid) + '\n');
  } catch (e) {
    closeSync(fd);
    unlinkSync(lock);
    throw e;
  }
  closeSync(fd);
  let released = false;
  return () => {
    if (released) return;
    released = true;
    try {
      unlinkSync(lock);
    } catch (e) {
      if (code(e) !== 'ENOENT') throw e;
    }
  };
}
