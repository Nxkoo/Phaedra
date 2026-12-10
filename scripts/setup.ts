// Source-checkout setup: install locked dependencies and build the console, then run
// the interactive `phaedra init`. The packaged binary ships prebuilt and runs init directly.
async function run(command: string[]) {
  const child = Bun.spawn(command, { stdin: 'inherit', stdout: 'inherit', stderr: 'inherit' });
  if ((await child.exited) !== 0) throw Error('Command failed: ' + command[0]);
}

async function main() {
  const reconfigure = process.argv.includes('--reconfigure');
  console.log(reconfigure ? 'Phaedra configuration' : 'Phaedra setup');
  console.log('Installing locked dependencies and building the dashboard...');
  await run([process.execPath, 'install', '--frozen-lockfile']);
  await run([process.execPath, 'run', 'build:ui']);
  // Imported after install: the CLI depends on packages the install step provides.
  const { runInit } = await import('../src/cli/commands/init.ts');
  await runInit({ reconfigure });
}

main().catch((e: unknown) => {
  console.error(e instanceof Error ? e.message : 'Setup failed');
  process.exitCode = 1;
});
