import {
  closeSync,
  existsSync,
  fstatSync,
  mkdirSync,
  openSync,
  renameSync,
  rmSync,
  writeSync,
} from 'node:fs';
import { dirname } from 'node:path';

export const LOG_LEVELS = ['debug', 'info', 'warn', 'error', 'silent'] as const;
export type LogLevel = (typeof LOG_LEVELS)[number];
export const LOG_FORMATS = ['pretty', 'json'] as const;
export type LogFormat = (typeof LOG_FORMATS)[number];
export type LogFields = Record<string, string | number | boolean | null | undefined>;

export interface Logger {
  debug(message: string, fields?: LogFields): void;
  info(message: string, fields?: LogFields): void;
  warn(message: string, fields?: LogFields): void;
  error(message: string, fields?: LogFields): void;
  close(): void;
}

export interface LoggerOptions {
  level?: LogLevel;
  /** Console format; defaults to `pretty` on a TTY and `json` otherwise. The file is always JSON lines. */
  format?: LogFormat;
  /** Also append JSON lines to this file, rotating at `maxBytes`. */
  file?: string;
  maxBytes?: number;
  /** Rotated files kept beside the active one (`.1` is the newest). */
  keep?: number;
  /** Console sink; defaults to stderr so stdout stays clean for command output. */
  write?: (line: string) => void;
  clock?: () => Date;
}

const rank: Record<LogLevel, number> = { debug: 10, info: 20, warn: 30, error: 40, silent: 99 };

/**
 * A small structured logger. It records metadata only: callers must never pass
 * prompts, completions, tokens or credentials as fields.
 */
export function createLogger({
  level = 'info',
  format = process.stderr.isTTY ? 'pretty' : 'json',
  file,
  maxBytes = 10 * 1024 * 1024,
  keep = 5,
  write = (line) => process.stderr.write(line),
  clock = () => new Date(),
}: LoggerOptions = {}): Logger {
  const color = format === 'pretty' && process.stderr.isTTY === true && !process.env.NO_COLOR;
  const sink = file ? rotatingFile(file, maxBytes, keep) : undefined;

  function emit(entryLevel: Exclude<LogLevel, 'silent'>, message: string, fields: LogFields = {}) {
    if (rank[entryLevel] < rank[level]) return;
    const time = clock();
    const clean = Object.fromEntries(Object.entries(fields).filter(([, v]) => v !== undefined));
    const json =
      JSON.stringify({ time: time.toISOString(), level: entryLevel, msg: message, ...clean }) + '\n';
    sink?.(json);
    write(format === 'json' ? json : pretty(time, entryLevel, message, clean, color));
  }

  return {
    debug: (m, f) => emit('debug', m, f),
    info: (m, f) => emit('info', m, f),
    warn: (m, f) => emit('warn', m, f),
    error: (m, f) => emit('error', m, f),
    close: () => sink?.close(),
  };
}

/** Discards everything; the default for embedded gateways and tests. */
export const silentLogger: Logger = createLogger({ level: 'silent', write: () => {} });

const levelColor: Record<string, number> = { debug: 90, info: 36, warn: 33, error: 31 };

function pretty(time: Date, level: string, message: string, fields: LogFields, color: boolean) {
  const paint = (code: number, text: string) => (color ? `\x1b[${code}m${text}\x1b[0m` : text);
  const clock = time.toTimeString().slice(0, 8);
  const extras = Object.entries(fields)
    .map(
      ([k, v]) =>
        paint(90, k + '=') + (typeof v === 'string' && /\s/.test(v) ? JSON.stringify(v) : String(v)),
    )
    .join(' ');
  return (
    paint(90, clock) +
    ' ' +
    paint(levelColor[level], level.toUpperCase().padEnd(5)) +
    ' ' +
    message +
    (extras ? '  ' + extras : '') +
    '\n'
  );
}

function rotatingFile(path: string, maxBytes: number, keep: number) {
  mkdirSync(dirname(path), { recursive: true });
  let fd = openSync(path, 'a', 0o600);
  let size = fstatSync(fd).size;
  const rotate = () => {
    closeSync(fd);
    rmSync(path + '.' + keep, { force: true });
    for (let i = keep - 1; i >= 1; i--)
      if (existsSync(path + '.' + i)) renameSync(path + '.' + i, path + '.' + (i + 1));
    renameSync(path, path + '.1');
    fd = openSync(path, 'a', 0o600);
    size = 0;
  };
  const append = (line: string) => {
    const bytes = Buffer.byteLength(line);
    if (size > 0 && size + bytes > maxBytes) rotate();
    writeSync(fd, line);
    size += bytes;
  };
  append.close = () => closeSync(fd);
  return append;
}

export function parseLevel(value: string | undefined): LogLevel | undefined {
  if (value === undefined) return undefined;
  if ((LOG_LEVELS as readonly string[]).includes(value)) return value as LogLevel;
  throw Error('Invalid log level: ' + value + ' (use ' + LOG_LEVELS.join(', ') + ')');
}

export function parseFormat(value: string | undefined): LogFormat | undefined {
  if (value === undefined) return undefined;
  if ((LOG_FORMATS as readonly string[]).includes(value)) return value as LogFormat;
  throw Error('Invalid log format: ' + value + ' (use ' + LOG_FORMATS.join(', ') + ')');
}
