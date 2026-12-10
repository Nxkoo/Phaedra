import { applyLocalCredentials } from '../../local-credentials.ts';
import { validateConfig } from '../../contracts.ts';
import { inspectProvider } from '../../catalog.ts';
import { setting } from '../../environment.ts';
import { configPath, readConfigFile } from '../context.ts';
import { dim, failure, green, printJSON, red, success, table, yellow } from '../output.ts';
import type { Command } from '../program.ts';

const HEALTHY = ['reachable', 'manual-discovery'];

export const doctor: Command = {
  name: 'doctor',
  summary: 'Check that every configured provider is reachable and serves its models',
  description:
    'Lists each provider’s /models (OpenAI-type providers only) and compares it with the\n' +
    'configuration. Sends no inference. Exits 1 if any provider needs attention.',
  flags: [{ name: 'json', description: 'Print the raw diagnostics as JSON' }],
  async run({ flags }) {
    applyLocalCredentials();
    const config = validateConfig({ ...(await readConfigFile()), token: setting('TOKEN') });
    const results = await Promise.all(config.providers.map((p) => inspectProvider(p)));
    const unhealthy = results.filter((r) => !HEALTHY.includes(r.status) || r.missingModels?.length);
    if (flags.json) {
      printJSON({ providers: results });
      return unhealthy.length ? 1 : 0;
    }
    console.log(dim('Config: ' + configPath()) + '\n');
    console.log(
      table(
        ['PROVIDER', 'STATUS', 'CREDENTIAL', 'MODELS'],
        results.map((r) => {
          const status =
            r.status === 'reachable'
              ? green(r.status)
              : r.status === 'manual-discovery'
                ? yellow(r.status)
                : red(r.status + (r.httpStatus ? ' ' + r.httpStatus : ''));
          const models = r.reportedModels
            ? r.configuredModels.length -
              (r.missingModels?.length ?? 0) +
              '/' +
              r.configuredModels.length +
              ' found'
            : r.configuredModels.length + ' configured';
          return [r.id, status, r.credential, models];
        }),
      ),
    );
    for (const r of results)
      for (const m of r.missingModels ?? []) console.log(red('  missing ') + r.id + '/' + m);
    console.log();
    console.log(
      unhealthy.length
        ? failure(unhealthy.length + ' of ' + results.length + ' providers need attention')
        : success('All ' + results.length + ' providers look healthy'),
    );
    return unhealthy.length ? 1 : 0;
  },
};
