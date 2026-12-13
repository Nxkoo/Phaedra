import { startGateway } from '../../server.ts';
import { logFlags, loggerFromFlags, urls, untilSignal } from '../context.ts';
import { dim } from '../output.ts';
import { UsageError, type Command } from '../program.ts';

export const serve: Command = {
  name: 'serve',
  summary: 'Start the gateway on 127.0.0.1 (default command)',
  description:
    "Serves the API, the console and the API reference until Ctrl+C or 'phaedra stop'.\n" +
    "Providers must already be running; use 'phaedra up' to also manage a local OpenCode server.\n" +
    'Logs go to stderr, one line per request, with metadata only (never prompts or tokens).\n' +
    'To show the last 100 inference responses in the console, set "captureRequestMetadata": true in ' +
    'gateway.json before starting. This window is off by default, held in memory and reset on restart.',
  flags: [
    { name: 'port', short: 'p', value: '<port>', description: 'Listen port (overrides config `port`)' },
    ...logFlags,
  ],
  examples: [
    'phaedra serve',
    'phaedra serve --port 9000 --config ./gateway.json',
    'phaedra serve --log-level debug --log-file state/logs/phaedra.log',
  ],
  async run({ flags }) {
    let port: number | undefined;
    if (flags.port !== undefined) {
      port = Number(flags.port);
      if (!Number.isInteger(port) || port < 0 || port > 65535) throw new UsageError('Invalid --port');
    }
    const logger = loggerFromFlags(flags);
    const stop = new AbortController();
    const gateway = await startGateway({ port, logger, onShutdown: () => stop.abort() });
    const at = urls(gateway.port);
    // The API line is parsed by release checks; keep its format.
    console.log('Phaedra: ' + at.api);
    console.log(dim('Console: ' + at.console));
    console.log(dim('Docs:    ' + at.docs));
    await untilSignal(stop.signal);
    await gateway.close();
    // Match the previous entrypoint: once drained, exit even if a stray handle lingers.
    process.exit(0);
  },
};
