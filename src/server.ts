import { existsSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { readFile } from 'node:fs/promises';
import { dirname, join, resolve } from 'node:path';
import { validateConfig } from './contracts.ts';
import { setting } from './environment.ts';
import { createGateway } from './http/app.ts';
import { applyLocalCredentials } from './local-credentials.ts';
import { acquireStateLock, StateLockedError } from './lock.ts';
import { type Logger, silentLogger } from './logger.ts';
import { VERSION } from './version.ts';

export interface StartOptions {
  /** Overrides `port` from the configuration file. */
  port?: number;
  logger?: Logger;
  /** Called when `phaedra stop` asks the gateway to shut down. */
  onShutdown?: () => void;
  /** Reclaim PID files whose owners have exited. */
  recoverStaleLocks?: boolean;
}

/** Where a running gateway describes itself for `phaedra status` and `phaedra stop`. */
export interface RuntimeInfo {
  pid: number;
  port: number;
  version: string;
  startedAt: string;
  config: string;
}

/** Resolves the usage ledger paths from the raw configuration, honoring $PHAEDRA_STATE. */
export function statePaths(raw: Record<string, unknown>) {
  const requested = setting('STATE') || raw.stateFile || 'state/usage.sqlite';
  if (typeof requested !== 'string') throw Error('Invalid state file');
  const stateFile = requested.endsWith('.json') ? requested.slice(0, -5) + '.sqlite' : requested;
  const legacyStateFile =
    typeof raw.legacyStateFile === 'string'
      ? raw.legacyStateFile
      : requested.endsWith('.json')
        ? requested
        : join(dirname(stateFile), 'usage.json');
  return { stateFile, legacyStateFile, runtimeFile: join(dirname(stateFile), 'phaedra.runtime.json') };
}

export function readRuntime(runtimeFile: string): RuntimeInfo | undefined {
  try {
    const info = JSON.parse(readFileSync(runtimeFile, 'utf8')) as RuntimeInfo;
    return Number.isInteger(info.pid) && Number.isInteger(info.port) ? info : undefined;
  } catch {
    return undefined;
  }
}

function lockedMessage(e: StateLockedError, runtimeFile: string) {
  if (!e.alive) return e.message;
  const info = readRuntime(runtimeFile);
  const known = info !== undefined && info.pid === e.pid;
  return (
    'Phaedra is already running' +
    (e.pid ? ' (PID ' + e.pid + (known ? ' at http://127.0.0.1:' + info.port : '') + ')' : '') +
    // Without a runtime file the owner predates `phaedra stop`'s graceful endpoint.
    (known
      ? ". Stop it with 'phaedra stop'"
      : ". Stop it with 'phaedra stop --force' or Ctrl+C in its terminal")
  );
}

/**
 * Loads configuration and credentials, takes the state locks and starts listening on
 * 127.0.0.1. Resolves once the socket is bound; `close()` drains and releases everything.
 */
export async function startGateway({
  port,
  logger = silentLogger,
  onShutdown,
  recoverStaleLocks,
}: StartOptions = {}) {
  applyLocalCredentials();
  const configFile = setting('CONFIG') || 'gateway.json';
  const raw = JSON.parse(await readFile(configFile, 'utf8'));
  const { stateFile, legacyStateFile, runtimeFile } = statePaths(raw);
  const config = validateConfig({ ...raw, token: setting('TOKEN'), stateFile, legacyStateFile });
  let legacyUnlock = () => {};
  let unlock: () => void;
  try {
    if (existsSync(legacyStateFile)) legacyUnlock = acquireStateLock(legacyStateFile, recoverStaleLocks);
    unlock = acquireStateLock(stateFile, recoverStaleLocks);
  } catch (e) {
    legacyUnlock();
    if (e instanceof StateLockedError) throw Error(lockedMessage(e, runtimeFile));
    throw e;
  }
  const release = () => {
    rmSync(runtimeFile, { force: true });
    unlock();
    legacyUnlock();
  };
  process.once('exit', release);
  let gateway: ReturnType<typeof createGateway> | undefined;
  try {
    gateway = createGateway(config, { logger, onShutdown });
    const server = Bun.serve({
      hostname: '127.0.0.1',
      port: port ?? config.port ?? 8787,
      idleTimeout: 0,
      maxRequestBodySize: 1024 * 1024,
      fetch: gateway.app.fetch,
    });
    // Always defined for a TCP listener (Bun types it optional for unix sockets).
    const bound = server.port as number;
    const info: RuntimeInfo = {
      pid: process.pid,
      port: bound,
      version: VERSION,
      startedAt: new Date().toISOString(),
      config: resolve(configFile),
    };
    writeFileSync(runtimeFile, JSON.stringify(info, null, 2) + '\n', { mode: 0o600 });
    logger.info('gateway started', {
      port: bound,
      pid: process.pid,
      version: VERSION,
      providers: config.providers.length,
    });
    let closing: Promise<void> | undefined;
    const close = () =>
      (closing ??= (async () => {
        logger.info('gateway stopping');
        try {
          await server.stop(true);
        } finally {
          try {
            gateway?.close();
          } finally {
            release();
            process.removeListener('exit', release);
            logger.info('gateway stopped');
            logger.close();
          }
        }
      })());
    return { port: bound, close };
  } catch (e) {
    try {
      gateway?.close();
    } finally {
      release();
      process.removeListener('exit', release);
    }
    throw e;
  }
}
