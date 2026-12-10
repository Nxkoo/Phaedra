# Phaedra v0.1.0-rc.1

First public release candidate of **Phaedra**, a local-first inference gateway: one OpenAI- and Anthropic-compatible endpoint in front of your local and authorized cloud models, with routing, usage limits, observability and a built-in console.

## Highlights

- **Drop-in APIs.** OpenAI Chat Completions and Anthropic Messages, including streaming and client-side tool calls. Existing SDKs work by changing the base URL.
- **Model routing.** Virtual models such as `phaedra/free`, `phaedra/fast` and `phaedra/smart` choose an eligible provider by capability and fail over across free providers.
- **Usage control.** Model allowlists, daily and per-minute limits, bounded concurrency and persisted cooldowns. Free routes never fall back to paid models.
- **Observability.** One structured log line per request, correlated by `x-request-id`, and Prometheus metrics at `/metrics`. Logs carry metadata only.
- **Console and API reference.** A local web console and an interactive API reference at `/docs`, both served offline.
- **One binary.** `phaedra serve`, `up`, `status`, `stop`, `doctor`, `config validate` and more.

## Install

Builds are provided for Windows (x64), Linux (x64) and macOS (Apple Silicon).

1. Download the archive for your platform below and compare its SHA-256 with `SHA256SUMS.txt`:
   - Windows (PowerShell): `Get-FileHash .\phaedra-v0.1.0-rc.1-win32-x64.tar.gz`
   - macOS and Linux: `shasum -a 256 phaedra-v0.1.0-rc.1-*.tar.gz`
2. Extract it with `tar -xzf <archive>`, enter the extracted folder and run:
   ```sh
   ./phaedra init     # choose a provider and model (Windows: .\phaedra.exe init)
   ./phaedra up       # start the gateway
   ./phaedra token    # token for the console at http://127.0.0.1:8787/
   ```

The portable build needs no Bun installation. To run from source instead, see the [README](https://github.com/Nxkoo/Phaedra#quick-start).

## Before you use it

- This is an early-access prerelease for trusted local machines, not for public server deployments. Phaedra listens on `127.0.0.1` only.
- Binaries are not code-signed yet: Windows SmartScreen and macOS Gatekeeper may warn before the first run.
- OpenCode V2 is an optional, experimental, text-only adapter.
- Tests use fixture providers; live provider behavior and third-party applications are not certified.

Full list of changes: [CHANGELOG](https://github.com/Nxkoo/Phaedra/blob/main/CHANGELOG.md). Created and maintained by Nxkoo.
