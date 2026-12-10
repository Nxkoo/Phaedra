import { VERSION } from '../version.ts';
import { config } from './commands/config.ts';
import { doctor } from './commands/doctor.ts';
import { init } from './commands/init.ts';
import { status, stop } from './commands/lifecycle.ts';
import { openapi } from './commands/openapi.ts';
import { preset, presets } from './commands/presets.ts';
import { serve } from './commands/serve.ts';
import { token } from './commands/token.ts';
import { up } from './commands/up.ts';
import { failure, setColor } from './output.ts';
import { UsageError, commandHelp, parseInvocation, programHelp, type Command } from './program.ts';

const version: Command = {
  name: 'version',
  summary: 'Print the version',
  async run() {
    console.log('phaedra ' + VERSION);
  },
};

export const commands: Command[] = [
  serve,
  up,
  status,
  stop,
  init,
  doctor,
  config,
  token,
  presets,
  preset,
  openapi,
  version,
];

/**
 * Runs one CLI invocation and resolves to its exit code:
 * 0 success, 1 failure (including failed checks), 2 usage error.
 */
export async function runCli(argv: string[]): Promise<number> {
  const [first, ...rest] = argv;
  if (first === '--version' || first === '-v') {
    console.log('phaedra ' + VERSION);
    return 0;
  }
  if (first === '--help' || first === '-h') {
    console.log(programHelp(commands, VERSION));
    return 0;
  }
  if (first === 'help') {
    const target = rest[0] && commands.find((c) => c.name === rest[0]);
    console.log(target ? commandHelp(target) : programHelp(commands, VERSION));
    return rest[0] && !target ? 2 : 0;
  }
  // No command, or only flags (`phaedra --port 9000`), means serve.
  const [name, args] = first === undefined || first.startsWith('-') ? ['serve', argv] : [first, rest];
  const command = commands.find((c) => c.name === name);
  try {
    if (!command) throw new UsageError("Unknown command '" + name + "'");
    const invocation = parseInvocation(command, args);
    if (invocation.flags['no-color']) setColor(false);
    if (invocation.flags.help) {
      console.log(commandHelp(command));
      return 0;
    }
    if (typeof invocation.flags.config === 'string') process.env.PHAEDRA_CONFIG = invocation.flags.config;
    return (await command.run(invocation)) ?? 0;
  } catch (e) {
    if (e instanceof UsageError) {
      console.error(failure(e.message));
      console.error("Run 'phaedra " + (command ? command.name + ' ' : '') + "--help' for usage.");
      return 2;
    }
    console.error(failure(e instanceof Error ? e.message : String(e)));
    return 1;
  }
}
