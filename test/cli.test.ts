import test from './helpers.ts';
import assert from 'node:assert/strict';
import { runCli, commands } from '../src/cli/index.ts';
import { commandHelp } from '../src/cli/program.ts';
import { setColor } from '../src/cli/output.ts';

setColor(false);

async function capture(argv: string[]) {
  const out: string[] = [],
    err: string[] = [];
  const log = console.log,
    error = console.error;
  console.log = (...a: unknown[]) => void out.push(a.join(' '));
  console.error = (...a: unknown[]) => void err.push(a.join(' '));
  try {
    const code = await runCli(argv);
    return { code, out: out.join('\n'), err: err.join('\n') };
  } finally {
    console.log = log;
    console.error = error;
  }
}

test('help, version and usage errors use conventional exit codes', async () => {
  assert.equal((await capture(['--help'])).code, 0);
  assert.match((await capture(['--version'])).out, /^phaedra \d+\.\d+\.\d+/);
  const unknown = await capture(['bogus']);
  assert.equal(unknown.code, 2);
  assert.match(unknown.err, /Unknown command 'bogus'/);
  assert.equal((await capture(['preset', 'ollama'])).code, 2);
  assert.equal((await capture(['serve', '--port', 'x'])).code, 2);
  assert.equal((await capture(['presets', '--nope'])).code, 2);
});

test('config validate reports valid and invalid files', async () => {
  const ok = await capture(['config', 'validate', 'gateway.example.json', '--json']);
  assert.equal(ok.code, 0);
  assert.equal(JSON.parse(ok.out).valid, true);
  const missing = await capture(['config', 'validate', 'does-not-exist.json']);
  assert.equal(missing.code, 1);
});

test('preset prints a provider entry and token generate prints 256 bits', async () => {
  const preset = await capture(['preset', 'ollama', 'llama3.2']);
  assert.equal(JSON.parse(preset.out).baseUrl, 'http://127.0.0.1:11434/v1');
  assert.match((await capture(['token', 'generate'])).out, /^[a-f0-9]{64}$/);
});

test('every command documents itself', () => {
  for (const command of commands) assert.match(commandHelp(command), /Usage\n {2}phaedra /);
});
