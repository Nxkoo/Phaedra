import { preset } from '../catalog.ts';
import {
  loopback,
  validateConfig,
  type GatewayConfig,
  type ProviderConfig,
  type PublicConfig,
} from '../contracts.ts';
import { randomUUID } from 'node:crypto';
import { existsSync, lstatSync, mkdirSync, readFileSync, renameSync, writeFileSync, rmSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { setting } from '../environment.ts';
import { acquireStateLock } from '../lock.ts';
import { registry } from '../runtime.ts';
import { portOccupied } from './opencode.ts';

export interface SetupSelection {
  provider: string;
  model: string;
  baseUrl?: string;
  tokenEnv?: string;
  localInference?: boolean;
  authorized: boolean;
  free: boolean;
}

export function initialConfig(selection: SetupSelection, token: string): PublicConfig {
  const { provider, model, baseUrl, tokenEnv, localInference, authorized, free } = selection;
  const p: ProviderConfig =
    provider === 'custom'
      ? { id: 'custom', type: 'openai', baseUrl: baseUrl ?? '', models: [model], free }
      : preset(provider, model);
  if (baseUrl !== undefined) p.baseUrl = baseUrl;
  if (tokenEnv !== undefined) {
    if (tokenEnv) p.tokenEnv = tokenEnv;
    else delete p.tokenEnv;
  }
  p.localInference =
    p.type === 'openai' && loopback(p.baseUrl) && (localInference ?? p.localInference) === true;
  p.authorized = authorized;
  p.free = free;
  if (p.type === 'opencode') {
    p.approximate = true;
    p.capabilities = {
      streaming: false,
      tools: false,
      jsonSchema: false,
      jsonObject: true,
      multimodal: false,
    };
  }
  const config: PublicConfig = {
    port: 8787,
    maxConcurrent: 1,
    maxQueue: 12,
    timeoutMs: 60000,
    totalTimeoutMs: 65000,
    maxAttempts: 3,
    allowCloudFallback: false,
    providers: [p],
  };
  validateConfig({ ...config, token });
  return config;
}

type FileConfig = Omit<GatewayConfig, 'token'>;

export function reconfiguredConfig(previous: GatewayConfig, selected: PublicConfig): FileConfig {
  const { token: _token, routes: _routes, ...settings } = previous;
  const providers = selected.providers.map((p) => {
    const prior = previous.providers.find((entry) => entry.id === p.id);
    return {
      ...p,
      dailyLimit: prior?.dailyLimit,
      minuteLimit: prior?.minuteLimit,
    };
  });
  return { ...settings, providers, allowCloudFallback: false };
}

export async function checkStopped(previous: GatewayConfig) {
  if (await portOccupied(previous.port ?? 8787)) {
    throw Error('Stop Phaedra before reconfiguring.');
  }
}

export async function replaceConfiguration(
  path: string,
  original: string,
  previous: GatewayConfig,
  next: FileConfig,
  token: string,
  root = process.cwd(),
) {
  const validated = validateConfig({ ...next, token });
  registry(validated);
  const destination = resolve(path);
  const requested = setting('STATE') || previous.stateFile || 'state/usage.sqlite';
  const stateFile = requested.endsWith('.json') ? requested.slice(0, -5) + '.sqlite' : requested;
  const legacyFile =
    previous.legacyStateFile ||
    (requested.endsWith('.json') ? requested : join(dirname(stateFile), 'usage.json'));
  await checkStopped(previous);
  const unlock = acquireStateLock(stateFile);
  let legacyUnlock = () => {};
  const suffix = new Date().toISOString().replace(/[:.]/g, '-') + '-' + randomUUID();
  const backupDirectory = join(root, 'state', 'config-backups');
  const backup = join(backupDirectory, suffix + '.json');
  const temporary = destination + '.' + suffix + '.tmp';
  try {
    if (existsSync(legacyFile)) legacyUnlock = acquireStateLock(legacyFile);
    if (!lstatSync(destination).isFile() || readFileSync(destination, 'utf8') !== original) {
      throw Error('Configuration changed during setup. Run reconfigure again.');
    }
    mkdirSync(backupDirectory, { recursive: true, mode: 0o700 });
    writeFileSync(backup, original, { flag: 'wx', mode: 0o600 });
    writeFileSync(temporary, JSON.stringify(next, null, 2) + '\n', { flag: 'wx', mode: 0o600 });
    renameSync(temporary, destination);
    return backup;
  } finally {
    try {
      rmSync(temporary, { force: true });
    } finally {
      try {
        legacyUnlock();
      } finally {
        unlock();
      }
    }
  }
}
