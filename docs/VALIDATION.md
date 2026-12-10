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

The browser test starts an isolated local gateway and a synthetic provider, exercises authentication, navigation, filtering, request consent, inspectors, configuration validation and export, and disconnect behavior. It also checks the compact viewport and captures fixture-only screenshots under `dist/ui-check/`. CI runs this check on Linux. The README screenshots are captured by this browser check from the running application, using only synthetic provider data. No live accounts or external inference are used.

## Portable distribution

The packaging script builds a standalone Phaedra executable for the current platform, includes the built dashboard, examples, documentation, applicable licenses, and build metadata, then verifies a clean extracted package over local HTTP. It excludes real configuration, credentials, and state.

The release workflow is manually dispatched from main. It checks and packages each platform, stages assets in a draft, verifies SHA-256 checksums and the exact build commit, then publishes the prerelease. It does not replace a published release.

For a release archive, configure the included `gateway.json` example, supply a local `PHAEDRA_TOKEN`, start any upstream services separately, and run the included PowerShell or shell startup script. Use `phaedra serve` to start the binary or `phaedra token` to generate a fresh token. The token command does not automatically save the generated value. The source-only managed setup and launcher require Bun.

## Validation scope

Tests use local fixtures and do not send paid or live provider inference. Live OpenCode inference remains unverified. Application behavior outside the gateway is not certified. No external security audit, complete native API parity, or guarantee of provider availability is claimed.
