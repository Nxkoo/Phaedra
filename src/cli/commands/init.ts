import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { createInterface } from 'node:readline/promises';
import { stdin, stdout } from 'node:process';
import { ensureLocalCredentials, readLocalCredentials } from '../../local-credentials.ts';
import { setting } from '../../environment.ts';
import { validateConfig, loopback } from '../../contracts.ts';
import { presets } from '../../catalog.ts';
import { registry } from '../../runtime.ts';
import { compiled, configPath, invoke } from '../context.ts';
import { openCodeCommand, openCodeWorkspace, openCodeEnv } from '../opencode.ts';
import { initialConfig, reconfiguredConfig, replaceConfiguration, checkStopped } from '../setup-config.ts';
import type { Command } from '../program.ts';

async function run(
  command: string[],
  cwd = process.cwd(),
  env: Record<string, string | undefined> = process.env,
) {
  const child = Bun.spawn(command, { cwd, env, stdin: 'inherit', stdout: 'inherit', stderr: 'inherit' });
  if ((await child.exited) !== 0) throw Error('Command failed: ' + command[0]);
}

const yes = (answer: string) => ['y', 'yes', 's', 'sim'].includes(answer.trim().toLowerCase());

/**
 * Interactive provider setup. Creates gateway.json and the local credentials on first
 * run; with `reconfigure`, replaces providers and routes of an existing configuration
 * (after a backup) while keeping credentials and usage state.
 */
export async function runInit({ reconfigure = false }: { reconfigure?: boolean } = {}) {
  const path = configPath();
  const existing = readLocalCredentials();
  const token = existing?.PHAEDRA_TOKEN ?? setting('TOKEN') ?? 'setup-validation-token-not-a-secret';
  const original = existsSync(path) ? readFileSync(path, 'utf8') : undefined;
  const previous = original === undefined ? undefined : validateConfig({ ...JSON.parse(original), token });
  if (previous && !reconfigure) {
    registry(previous);
    ensureLocalCredentials();
    console.log('Existing configuration and usage state preserved.');
  } else {
    if (previous) await checkStopped(previous);
    const options = [...Object.keys(presets), 'custom'];
    console.log('\nChoose an inference provider:');
    for (const [index, name] of options.entries()) {
      console.log('  ' + (index + 1) + '. ' + name);
    }
    const rl = createInterface({ input: stdin, output: stdout });
    try {
      const answer = (await rl.question('Provider (number or name): ')).trim().toLowerCase();
      const provider = /^\d+$/.test(answer) ? options[Number(answer) - 1] : answer;
      if (!provider || !options.includes(provider)) throw Error('Choose a listed provider');
      const defaults = presets[provider];
      if (provider === 'opencode') {
        await run(openCodeCommand(['--version']));
        console.log('Available OpenCode models (catalog only):');
        await run(
          openCodeCommand(['models']),
          openCodeWorkspace(),
          openCodeEnv(process.env, existing?.OPENCODE_PASSWORD ?? 'setup-catalog-only-local-password'),
        );
      }
      const model = (await rl.question('Exact upstream model ID: ')).trim();
      if (!model) throw Error('A model ID is required');
      const baseUrl =
        provider === 'opencode'
          ? defaults.baseUrl
          : (await rl.question('Base URL' + (defaults ? ' [' + defaults.baseUrl + ']' : '') + ': ')).trim() ||
            defaults?.baseUrl ||
            '';
      const localHost = loopback(baseUrl);
      let localInference = defaults?.localInference === true && localHost;
      if (provider === 'custom' && localHost) {
        localInference = yes(await rl.question('Does this endpoint run inference locally? [y/N]: '));
      } else if (localInference) {
        localInference = !yes(await rl.question('Does this endpoint relay inference to the cloud? [y/N]: '));
      }
      const tokenEnv =
        provider === 'opencode'
          ? 'OPENCODE_PASSWORD'
          : (
              await rl.question(
                'Upstream credential environment variable' +
                  (defaults?.tokenEnv ? ' [' + defaults.tokenEnv + ']' : ' (optional)') +
                  ': ',
              )
            ).trim() || defaults?.tokenEnv;
      const authorized =
        localInference || yes(await rl.question('Is this provider authorized for your integration? [y/N]: '));
      if (!authorized) throw Error('Setup cancelled; no provider was enabled');
      const free = yes(await rl.question('Is this model confirmed zero-cost? [y/N]: '));
      const selected = initialConfig(
        { provider, model, baseUrl, tokenEnv, localInference, authorized, free },
        token,
      );
      const config = previous ? reconfiguredConfig(previous, selected) : selected;
      registry(validateConfig({ ...config, token }));
      if (previous && original !== undefined) {
        console.log(
          'Replace providers and custom routes; disable cloud fallback. Keep credentials and usage state.',
        );
        if (!yes(await rl.question('Save new configuration? [y/N]: '))) {
          console.log('Cancelled. Configuration unchanged.');
          return;
        }
        ensureLocalCredentials();
        const backup = await replaceConfiguration(path, original, previous, config, token);
        console.log('Backup: ' + backup);
      } else {
        ensureLocalCredentials();
        writeFileSync(path, JSON.stringify(config, null, 2) + '\n', { flag: 'wx', mode: 0o600 });
      }
      if (tokenEnv && provider !== 'opencode' && !process.env[tokenEnv]) {
        console.log('Set ' + tokenEnv + ' in your environment before requesting inference.');
      }
      console.log('Saved local configuration.');
    } finally {
      rl.close();
    }
  }
  console.log('Ready. Run: ' + invoke('up'));
  console.log(
    'Dashboard token: ' + (compiled ? 'phaedra token' : 'bun run --silent token') + ' (keep private)',
  );
  console.log('Local credentials are stored in ignored state/local-credentials.json; back up securely.');
}

export const init: Command = {
  name: 'init',
  summary: 'Create the configuration and local credentials interactively',
  description:
    'Keeps an existing configuration untouched; use --reconfigure to replace its providers.\n' +
    "In a source checkout, 'bun run setup' also installs dependencies and builds the console first.",
  flags: [{ name: 'reconfigure', description: 'Replace providers and routes (backs up the current file)' }],
  async run({ flags }) {
    await runInit({ reconfigure: flags.reconfigure === true });
  },
};
