import { validateConfig } from '../../contracts.ts';
import { readLocalCredentials } from '../../local-credentials.ts';
import { startGateway } from '../../server.ts';
import { invoke, logFlags, loggerFromFlags, readConfigFile, urls } from '../context.ts';
import {
  managedPort,
  openCodeCommand,
  openCodeEnv,
  openCodeWorkspace,
  portOccupied,
  stopChild,
  waitForOpenCode,
} from '../opencode.ts';
import type { Command } from '../program.ts';

export const up: Command = {
  name: 'up',
  summary: 'Start a managed local OpenCode server (if configured) and the gateway',
  description:
    "Uses the credentials created by 'phaedra init'. Stops both processes on Ctrl+C,\n" +
    "and stops the gateway if OpenCode exits. 'phaedra stop' stops both.",
  flags: logFlags,
  async run({ flags }) {
    const logger = loggerFromFlags(flags);
    const credentials = readLocalCredentials();
    if (!credentials) throw Error('No local credentials; run ' + invoke('setup') + ' first');
    process.env.PHAEDRA_TOKEN = credentials.PHAEDRA_TOKEN;
    process.env.OPENCODE_PASSWORD = credentials.OPENCODE_PASSWORD;
    const config = validateConfig({ ...(await readConfigFile()), token: credentials.PHAEDRA_TOKEN });
    const port = config.port ?? 8787,
      ocPort = managedPort(config.providers);
    if (port !== 0 && port === ocPort) throw Error('Gateway and OpenCode ports must differ');
    for (const p of [port, ocPort])
      if (p !== null && (await portOccupied(p)))
        throw Error('Port ' + p + ' is already in use; stop the old server before running up');
    const cancel = new AbortController();
    const onSignal = () => cancel.abort();
    process.on('SIGINT', onSignal);
    process.on('SIGTERM', onSignal);
    let child: ReturnType<typeof Bun.spawn> | undefined,
      gateway: Awaited<ReturnType<typeof startGateway>> | undefined;
    let childExited: Promise<number> | undefined;
    try {
      if (ocPort !== null) {
        console.log('Starting local OpenCode on port ' + ocPort + '...');
        child = Bun.spawn(openCodeCommand(['serve', '--hostname', '127.0.0.1', '--port', String(ocPort)]), {
          cwd: openCodeWorkspace(),
          env: openCodeEnv(process.env, credentials.OPENCODE_PASSWORD),
          stdin: 'ignore',
          stdout: 'ignore',
          stderr: 'ignore',
        });
        childExited = child.exited;
        await waitForOpenCode(ocPort, credentials.OPENCODE_PASSWORD, childExited, cancel.signal);
        console.log('OpenCode authenticated and ready.');
      }
      if (cancel.signal.aborted) return;
      gateway = await startGateway({ logger, onShutdown: () => cancel.abort(), recoverStaleLocks: true });
      const at = urls(gateway.port);
      console.log('Dashboard: ' + at.console);
      console.log('API: ' + at.api);
      console.log('Docs: ' + at.docs);
      console.log('Press Ctrl+C to stop. No inference has been sent.');
      const cancelled = new Promise<'stop'>((resolve) => {
        if (cancel.signal.aborted) resolve('stop');
        else cancel.signal.addEventListener('abort', () => resolve('stop'), { once: true });
      });
      const reason = await Promise.race([
        cancelled,
        ...(childExited ? [childExited.then(() => 'opencode-exit' as const)] : []),
      ]);
      if (reason === 'opencode-exit' && !cancel.signal.aborted)
        throw Error('OpenCode exited; stopping Gateway');
    } finally {
      try {
        await gateway?.close();
      } finally {
        if (child) await stopChild(child);
        process.removeListener('SIGINT', onSignal);
        process.removeListener('SIGTERM', onSignal);
      }
    }
  },
};
