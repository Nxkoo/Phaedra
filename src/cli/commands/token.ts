import { randomBytes } from 'node:crypto';
import { setting } from '../../environment.ts';
import { readLocalCredentials } from '../../local-credentials.ts';
import { invoke } from '../context.ts';
import { UsageError, type Command } from '../program.ts';

export const token: Command = {
  name: 'token',
  summary: 'Print the gateway token, or generate a new random one',
  usage: '[show|generate]',
  description:
    'show (default)  Print the token clients use ($PHAEDRA_TOKEN, else state/local-credentials.json).\n' +
    'generate        Print a fresh 256-bit token; nothing is saved.\n' +
    'Output is the bare token, so it can be piped. Keep it private.',
  args: { max: 1 },
  async run({ args: [action = 'show'] }) {
    if (action === 'generate') {
      console.log(randomBytes(32).toString('hex'));
      return;
    }
    if (action !== 'show') throw new UsageError('Unknown token action: ' + action);
    const value = setting('TOKEN') ?? readLocalCredentials()?.PHAEDRA_TOKEN;
    if (!value) throw Error('No token configured; run ' + invoke('setup') + ' first');
    console.log(value);
  },
};
