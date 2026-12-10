import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { randomBytes } from 'node:crypto';
import { setting } from './environment.ts';

export interface LocalCredentials {
  PHAEDRA_TOKEN: string;
  OPENCODE_PASSWORD: string;
}
export const credentialPath = (root = process.cwd()) => join(root, 'state', 'local-credentials.json');
function validSecret(value: unknown): value is string {
  return (
    typeof value === 'string' && value.length >= 24 && value.length <= 512 && !/[\r\n\u0000]/.test(value)
  );
}
function parse(value: unknown): LocalCredentials {
  const fields = value && typeof value === 'object' ? (value as Record<string, unknown>) : {};
  const token = fields.PHAEDRA_TOKEN;
  const password = fields.OPENCODE_PASSWORD;
  if (!validSecret(token) || !validSecret(password) || token === password)
    throw Error(
      'Invalid local credentials file; restore it from backup rather than rotating credentials automatically',
    );
  return { PHAEDRA_TOKEN: token, OPENCODE_PASSWORD: password };
}
export function readLocalCredentials(root = process.cwd()): LocalCredentials | undefined {
  const path = credentialPath(root);
  if (!existsSync(path)) return undefined;
  try {
    return parse(JSON.parse(readFileSync(path, 'utf8')));
  } catch {
    throw Error('Cannot read local credentials; preserve the original file and restore a valid backup');
  }
}
export function ensureLocalCredentials(
  root = process.cwd(),
  env: Record<string, string | undefined> = process.env,
): LocalCredentials {
  const existing = readLocalCredentials(root);
  if (existing) return existing;
  const value = parse({
    PHAEDRA_TOKEN: setting('TOKEN', env) ?? randomBytes(32).toString('hex'),
    OPENCODE_PASSWORD: env.OPENCODE_PASSWORD ?? randomBytes(32).toString('hex'),
  });
  mkdirSync(join(root, 'state'), { recursive: true, mode: 0o700 });
  writeFileSync(credentialPath(root), JSON.stringify(value, null, 2) + '\n', { flag: 'wx', mode: 0o600 });
  return value;
}
export function applyLocalCredentials(root = process.cwd()) {
  const credentials = readLocalCredentials(root);
  if (!credentials) return;
  if (setting('TOKEN') === undefined) process.env.PHAEDRA_TOKEN = credentials.PHAEDRA_TOKEN;
  process.env.OPENCODE_PASSWORD ??= credentials.OPENCODE_PASSWORD;
}
