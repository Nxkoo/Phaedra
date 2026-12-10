import { readFile } from 'node:fs/promises';
import { setting } from '../environment.ts';
import { createLogger, parseFormat, parseLevel } from '../logger.ts';
import { UsageError, type Flag, type Invocation } from './program.ts';

/** The configuration file in effect: `--config`, else `$PHAEDRA_CONFIG`, else `gateway.json`. */
export const configPath = () => setting('CONFIG') || 'gateway.json';

export async function readConfigFile(path = configPath()): Promise<Record<string, unknown>> {
  let text: string;
  try {
    text = await readFile(path, 'utf8');
  } catch {
    throw Error('Cannot read ' + path + "; run 'phaedra init' to create it");
  }
  try {
    return JSON.parse(text);
  } catch {
    throw Error(path + ' is not valid JSON');
  }
}

/** Logging flags shared by the long-running commands (`serve`, `up`). */
export const logFlags: Flag[] = [
  {
    name: 'log-level',
    value: '<level>',
    description: 'debug, info, warn, error or silent (default: info, or $PHAEDRA_LOG_LEVEL)',
  },
  {
    name: 'log-format',
    value: '<format>',
    description: 'pretty or json (default: pretty on a terminal, else json; $PHAEDRA_LOG_FORMAT)',
  },
  {
    name: 'log-file',
    value: '<path>',
    description: 'Also write JSON lines here, rotated at 10 MB, 5 kept ($PHAEDRA_LOG_FILE)',
  },
];

export function loggerFromFlags(flags: Invocation['flags']) {
  const pick = (name: string) => (typeof flags[name] === 'string' ? (flags[name] as string) : undefined);
  try {
    return createLogger({
      level: parseLevel(pick('log-level') ?? setting('LOG_LEVEL')),
      format: parseFormat(pick('log-format') ?? setting('LOG_FORMAT')),
      file: pick('log-file') ?? setting('LOG_FILE'),
    });
  } catch (e) {
    throw new UsageError(e instanceof Error ? e.message : 'Invalid logging option');
  }
}

/** True inside the `bun build --compile` executable rather than a source checkout. */
export const compiled = Bun.main.includes('$bunfs') || Bun.main.includes('~BUN');

/** How to invoke a command in this distribution, for hints printed to the user. */
export const invoke = (command: string) => (compiled ? 'phaedra ' : 'bun run ') + command;

/** Waits for Ctrl+C / SIGTERM. */
export const untilSignal = (extra?: AbortSignal) =>
  new Promise<void>((resolve) => {
    const done = () => {
      process.off('SIGINT', done);
      process.off('SIGTERM', done);
      resolve();
    };
    process.on('SIGINT', done);
    process.on('SIGTERM', done);
    if (extra?.aborted) done();
    extra?.addEventListener('abort', done, { once: true });
  });

export function urls(port: number) {
  const root = 'http://127.0.0.1:' + port;
  return { root, api: root + '/v1', console: root + '/', docs: root + '/docs' };
}
