import { preset as buildPreset, presets as catalog } from '../../catalog.ts';
import { loopback } from '../../contracts.ts';
import { printJSON, table } from '../output.ts';
import type { Command } from '../program.ts';

export const presets: Command = {
  name: 'presets',
  summary: 'List the built-in provider presets',
  flags: [{ name: 'json', description: 'Print the presets as JSON' }],
  async run({ flags }) {
    if (flags.json) return void printJSON(catalog);
    console.log(
      table(
        ['NAME', 'TYPE', 'INFERENCE', 'CREDENTIAL', 'BASE URL'],
        Object.entries(catalog).map(([name, p]) => [
          name,
          p.type,
          p.localInference && loopback(p.baseUrl) ? 'local' : 'cloud/relay',
          p.tokenEnv ?? '-',
          p.baseUrl,
        ]),
      ),
    );
  },
};

export const preset: Command = {
  name: 'preset',
  summary: 'Print a provider entry for gateway.json from a preset',
  usage: '<provider> <model-id>',
  description:
    'The entry is printed with free: false. Set free/authorized deliberately before adding it\n' +
    "to the providers array, then check it with 'phaedra config validate'.",
  args: { min: 2, max: 2 },
  examples: ['phaedra preset ollama llama3.2'],
  async run({ args: [name, model] }) {
    printJSON(buildPreset(name, model));
  },
};
