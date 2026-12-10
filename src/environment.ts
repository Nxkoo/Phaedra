export type Setting = 'TOKEN' | 'CONFIG' | 'STATE' | 'DASHBOARD' | 'LOG_LEVEL' | 'LOG_FORMAT' | 'LOG_FILE';

export function setting(name: Setting, env: Record<string, string | undefined> = process.env) {
  return env['PHAEDRA_' + name];
}
