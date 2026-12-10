import { validateConfig } from '../../contracts.ts';
import { setting } from '../../environment.ts';
import { registry, Scheduler } from '../../runtime.ts';
import { configPath, readConfigFile } from '../context.ts';
import { dim, failure, printJSON, success } from '../output.ts';
import { UsageError, type Command } from '../program.ts';

// The token is not part of gateway.json; validation only needs a well-formed stand-in.
const PLACEHOLDER_TOKEN = 'config-validation-token-not-a-secret';

async function validate(path: string, json: boolean) {
  try {
    const config = validateConfig({
      ...(await readConfigFile(path)),
      token: setting('TOKEN') ?? PLACEHOLDER_TOKEN,
    });
    new Scheduler(config);
    const { models, ids } = registry(config);
    const routes = ids.filter((id) => id.startsWith('phaedra/'));
    if (json) printJSON({ valid: true, path, providers: config.providers.length, models: ids });
    else {
      console.log(success(path + ' is valid'));
      console.log(dim('  providers: ' + config.providers.map((p) => p.id).join(', ')));
      console.log(dim('  models:    ' + models.length));
      console.log(dim('  routes:    ' + (routes.join(', ') || 'none with candidates')));
    }
    return 0;
  } catch (e) {
    const message = e instanceof Error ? e.message : 'Invalid configuration';
    if (json) printJSON({ valid: false, path, error: message });
    else console.error(failure(message));
    return 1;
  }
}

export const config: Command = {
  name: 'config',
  summary: 'Validate a configuration file against schema and gateway policy',
  usage: 'validate [file]',
  description:
    'Checks the file without starting the gateway: schema, provider policy, routes and limits.\n' +
    'Defaults to the active configuration (--config, $PHAEDRA_CONFIG or gateway.json).',
  args: { min: 1, max: 2 },
  flags: [{ name: 'json', description: 'Print the result as JSON' }],
  examples: ['phaedra config validate', 'phaedra config validate gateway.example.json --json'],
  async run({ flags, args: [action, file] }) {
    if (action !== 'validate') throw new UsageError('Unknown config action: ' + action);
    return validate(file ?? configPath(), flags.json === true);
  },
};
