# Contributing

Contributions to Phaedra are welcome. Open an issue to discuss substantial changes before implementation.

## Development

Install the Bun version pinned in `package.json`, then run:

```sh
bun install --frozen-lockfile
bun run format
bun run check
bun run test
```

Changes should include tests for their behavior and preserve the documented API and trust boundaries. Keep code and documentation in English. Use small, focused commits.

For console changes, run `bunx playwright install chromium` and `bun run test:ui` after building the dashboard. The checks use local fixtures.

Run `bun run package` to verify the native portable bundle for your platform. Automated tests use synthetic local providers; do not add live credentials or paid inference to the test suite.

The [wiki](https://github.com/Nxkoo/Phaedra/wiki) is generated from `README.md`, `SECURITY.md` and `docs/` by `scripts/wiki.ts` on every push to `main`. Edit those files, not the wiki; a new document in `docs/` must also be added to the guide list in that script.

Never commit `gateway.json`, secrets, runtime state, or model data. See [SECURITY.md](SECURITY.md) for security-sensitive reports.

By contributing, you agree that your contributions are licensed under the repository's [MIT license](LICENSE).
