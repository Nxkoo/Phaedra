# Validation and releases

## Local checks

```sh
bun install --frozen-lockfile
bun run check
bun run test
bun run package
```

The test suite covers request validation, local authentication, provider authorization, routing, quota persistence, legacy state migration, concurrency, streaming, protocol conversion, application-shaped HTTP requests, dashboard management endpoints, local credentials, and launcher readiness.

GitHub Actions runs the checks and portable package smoke tests on Windows, Linux, and macOS. See [CI results](https://github.com/Nxkoo/Phaedra/actions/workflows/ci.yml) for the exact commit.

## Release readiness

CI checks tracked paths and common high-confidence credential signatures throughout the current commit's reachable history. This is a limited scan, not a comprehensive secret scanner or an external security audit. `bun audit` checks the locked package versions against the npm advisory service.

The clean source installation check extracts a fresh Git archive into an isolated temporary directory, runs the actual interactive setup with a synthetic local endpoint, verifies that repeat setup preserves credentials and configuration, starts the managed launcher, tests authentication and HTTP inference, verifies SQLite persistence, and checks shutdown. It does not send live model inference or use external API keys.

## Browser checks

After building the console, install the pinned Playwright Chromium browser and run:

```sh
bunx playwright install chromium
bun run test:ui
```

The browser test starts an isolated local gateway and a synthetic provider, exercises authentication, navigation, filtering, request consent, inspectors, configuration validation and export, and disconnect behavior. It also checks the compact viewport and captures fixture-only screenshots under `dist/ui-check/`. CI runs this check on Linux. These test artifacts do not replace the public gallery.

### Documentation captures

Use the built dashboard and the dedicated synthetic scene for README and website images. Run from the repository root with the locked dependencies installed:

```sh
bun run build:ui
bun scripts/capture-console.ts --verify
bun scripts/capture-console.ts --capture
```

`--verify` checks the in-memory gateway fixture without a browser. `--capture` launches headless Playwright against a loopback gateway, submits three successful Request Lab samples and one intentional rejection, then stages six JPEGs in `dist/console-captures/`. Use the pinned Chromium install above or set `PHAEDRA_BROWSER_CHANNEL` to an installed Playwright channel such as `msedge` or `chrome`. Review every image for readability and privacy before replacing the matching files in `docs/screenshots/`. Rebuild the static site if present so its gallery picks up the new images.

To inspect the same seeded gateway interactively, run `bun scripts/capture-console.ts --serve`. Open `http://127.0.0.1:4186/` and enter **only the demo token printed by the script**. The server exits after two hours or on Ctrl+C. The interactive browser starts with an empty Request Lab history. Only the disposable demo enables gateway metadata capture. Set `PHAEDRA_DEMO_PORT` to use another loopback port. The fixture uses synthetic providers and in-memory state: no live accounts, real credentials, external inference or persistent gateway changes. Its numbers are not benchmarks.

## Portable distribution

The packaging script builds a standalone Phaedra executable for the current platform, includes the built dashboard, examples, documentation, applicable licenses, and build metadata, then verifies a clean extracted package over local HTTP. It excludes real configuration, credentials, and state.

The release workflow is manually dispatched from main. It checks and packages each platform, stages assets in a draft, verifies SHA-256 checksums and the exact build commit, then publishes the prerelease. It does not replace a published release.

For a release archive, configure the included `gateway.json` example, supply a local `PHAEDRA_TOKEN`, start any upstream services separately, and run the included PowerShell or shell startup script. Use `phaedra serve` to start the binary. `phaedra token` displays the configured token; `phaedra token generate` prints a fresh token without saving it. The source-only managed setup and launcher require Bun.

## Validation scope

Tests use local fixtures and do not send paid or live provider inference. Live OpenCode inference remains unverified. Application behavior outside the gateway is not certified. No external security audit, complete native API parity, or guarantee of provider availability is claimed.
