import { parseArgs } from 'node:util';

/** Wrong invocation (unknown command or flag, missing argument). Exits with code 2. */
export class UsageError extends Error {}

export interface Flag {
  name: string;
  short?: string;
  /** Placeholder for a string value, e.g. `<port>`; omit for boolean switches. */
  value?: string;
  description: string;
}

export interface Invocation {
  flags: Record<string, string | boolean | undefined>;
  args: string[];
}

export interface Command {
  name: string;
  summary: string;
  /** Text after `phaedra <name>` in the usage line, e.g. `<provider> <model>`. */
  usage?: string;
  description?: string;
  flags?: Flag[];
  examples?: string[];
  /** Inclusive positional argument bounds; default 0..0. */
  args?: { min?: number; max?: number };
  /** Resolves to the process exit code (default 0). */
  run(invocation: Invocation): Promise<number | void>;
}

export const globalFlags: Flag[] = [
  {
    name: 'config',
    short: 'c',
    value: '<path>',
    description: 'Configuration file (default: gateway.json, or $PHAEDRA_CONFIG)',
  },
  { name: 'no-color', description: 'Disable colored output (also honors $NO_COLOR)' },
  { name: 'help', short: 'h', description: 'Show help' },
];

export function parseInvocation(command: Command, argv: string[]): Invocation {
  const options: Record<string, { type: 'string' | 'boolean'; short?: string }> = {};
  for (const flag of [...globalFlags, ...(command.flags ?? [])])
    options[flag.name] = {
      type: flag.value ? 'string' : 'boolean',
      ...(flag.short ? { short: flag.short } : {}),
    };
  let parsed: ReturnType<typeof parseArgs>;
  try {
    parsed = parseArgs({ args: argv, options, allowPositionals: true, strict: true });
  } catch (e) {
    throw new UsageError(e instanceof Error ? e.message.split('\n')[0] : 'Invalid arguments');
  }
  const flags = parsed.values as Invocation['flags'];
  const args = parsed.positionals;
  if (!flags.help) {
    const { min = 0, max = 0 } = command.args ?? {};
    if (args.length < min) throw new UsageError('Missing argument: ' + (command.usage ?? ''));
    if (args.length > max) throw new UsageError('Unexpected argument: ' + args[max]);
  }
  return { flags, args };
}

const flagLabel = (f: Flag) =>
  (f.short ? '-' + f.short + ', ' : '    ') + '--' + f.name + (f.value ? ' ' + f.value : '');

function flagLines(flags: Flag[]) {
  const width = Math.max(...flags.map((f) => flagLabel(f).length));
  return flags.map((f) => '  ' + flagLabel(f).padEnd(width) + '  ' + f.description);
}

export function commandHelp(command: Command): string {
  const lines = [
    command.summary,
    '',
    'Usage',
    '  phaedra ' + command.name + (command.usage ? ' ' + command.usage : '') + ' [options]',
  ];
  if (command.description) lines.push('', ...command.description.split('\n'));
  if (command.flags?.length) lines.push('', 'Options', ...flagLines(command.flags));
  lines.push('', 'Global options', ...flagLines(globalFlags));
  if (command.examples?.length) lines.push('', 'Examples', ...command.examples.map((e) => '  ' + e));
  return lines.join('\n');
}

export function programHelp(commands: Command[], version: string): string {
  const width = Math.max(...commands.map((c) => c.name.length));
  return [
    'Phaedra ' + version + ' — local-first AI inference gateway',
    '',
    'Usage',
    '  phaedra <command> [options]',
    '',
    'Commands',
    ...commands.map((c) => '  ' + c.name.padEnd(width) + '  ' + c.summary),
    '',
    'Global options',
    ...flagLines([...globalFlags, { name: 'version', short: 'v', description: 'Print the version' }]),
    '',
    "Run 'phaedra <command> --help' for details. With no command, 'serve' runs.",
  ].join('\n');
}
