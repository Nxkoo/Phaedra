<div align="center">

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="brand/lockup.svg">
  <img src="brand/lockup-ink.svg" alt="Phaedra" width="236">
</picture>

**A local-first AI inference gateway.**<br>
One OpenAI- and Anthropic-compatible endpoint in front of your local and authorized cloud models,<br>
with routing, usage limits, observability and a built-in console.

[![CI](https://github.com/Nxkoo/Phaedra/actions/workflows/ci.yml/badge.svg?branch=main)](https://github.com/Nxkoo/Phaedra/actions/workflows/ci.yml)
[![Version](https://img.shields.io/github/package-json/v/Nxkoo/Phaedra?label=version&color=444)](CHANGELOG.md)
[![License: MIT](https://img.shields.io/badge/license-MIT-444)](LICENSE)
[![Bun](https://img.shields.io/badge/runtime-Bun%201.4.5%2B-444?logo=bun)](https://bun.com)
[![Platforms](https://img.shields.io/badge/platforms-Windows%20·%20macOS%20·%20Linux-444)](#install)

[Website](https://phaedra.nxkoo.dev/) · [Guides](https://phaedra.nxkoo.dev/docs/) · [Quick start](#quick-start) · [Use the API](#use-the-api) · [CLI](#cli) · [Documentation](#documentation) · [Changelog](CHANGELOG.md)

<br>

<img src="docs/screenshots/overview.jpg" alt="Phaedra Operations workspace with synthetic data" width="900">

</div>

> [!NOTE]
> **Early access.** Phaedra is built for a trusted local machine. API compatibility and provider availability vary by provider.

## Why Phaedra

Point every app, agent and SDK at one local endpoint, and decide in one place which models they may use, how much, and when to fail over.

```mermaid
flowchart LR
  A["Apps · Agents · SDKs"] -- "OpenAI / Anthropic API" --> P
  subgraph P ["Phaedra · 127.0.0.1"]
    direction TB
    R["Routing"] --- L["Limits & cooldowns"] --- O["Logs & metrics"]
  end
  P --> Local["Local models<br/>Ollama · LM Studio · llama.cpp"]
  P --> Cloud["Authorized cloud models<br/>OpenRouter · Gemini · …"]
```

<table>
<tr>
<td width="50%" valign="top">

**🔌 Drop-in APIs**<br>
OpenAI Chat Completions and Anthropic Messages, including streaming and client-side tool calls. Existing SDKs work by changing the base URL.

</td>
<td width="50%" valign="top">

**🧭 Model routing**<br>
Virtual models such as `phaedra/free`, `phaedra/fast` and `phaedra/smart` pick an eligible provider by capability, and free providers fail over on 429 and 5xx.

</td>
</tr>
<tr>
<td valign="top">

**🛡️ Usage control**<br>
Explicit model allowlists, daily and per-minute limits, bounded concurrency and persisted cooldowns in a SQLite ledger. Free routes never fall back to paid models.

</td>
<td valign="top">

**📈 Observability**<br>
One structured log line per request, correlated by `x-request-id`, plus Prometheus metrics. Logs carry metadata only: never prompts, completions or tokens.

</td>
</tr>
<tr>
<td valign="top">

**🖥️ Console & API reference**<br>
A local web console for providers, models, a request playground and configuration, and an interactive API reference at `/docs`. No CDN, works offline.

</td>
<td valign="top">

**📦 One binary**<br>
A standalone `phaedra` executable for Windows, macOS and Linux, with `status`, `stop`, `doctor` and config validation built in.

</td>
</tr>
</table>

## Quick start

You need [Bun](https://bun.com/docs/installation) 1.4.5 or later and an inference provider: a local server such as Ollama or LM Studio, or an authorized cloud account.

**1. Install and configure**

```sh
git clone https://github.com/Nxkoo/Phaedra.git
cd Phaedra
bun run setup
```

Setup installs locked dependencies, builds the console and asks for a provider, its exact model ID, and whether it is local, authorized and free. Configuration and credentials are saved locally; an existing configuration is never overwritten.

**2. Start**

```sh
bun run up
```

**3. Connect.** Open **<http://127.0.0.1:8787/>** and paste the gateway token:

```sh
bun run --silent token
```

```powershell
# Windows: copy it to the clipboard instead
bun run --silent token | Set-Clipboard
```

> [!TIP]
> To switch provider or model later, stop Phaedra and run `bun run reconfigure`. The old file is backed up to `state/config-backups/`; credentials and usage history are kept.

## Use the API

Base URL `http://127.0.0.1:8787/v1`. Authenticate with `Authorization: Bearer <token>` or `x-api-key: <token>`. List the model IDs you can use:

```sh
curl http://127.0.0.1:8787/v1/models -H "Authorization: Bearer $PHAEDRA_TOKEN"
```

<details open>
<summary><b>OpenAI SDK</b> (TypeScript)</summary>

```ts
import OpenAI from 'openai';

const client = new OpenAI({
  baseURL: 'http://127.0.0.1:8787/v1',
  apiKey: process.env.PHAEDRA_TOKEN,
});

const result = await client.chat.completions.create({
  model: 'phaedra/free', // or a concrete provider/model ID
  messages: [{ role: 'user', content: 'Hello!' }],
});

console.log(result.choices[0].message.content);
```

</details>

<details>
<summary><b>OpenAI SDK</b> (Python)</summary>

```python
import os
from openai import OpenAI

client = OpenAI(base_url="http://127.0.0.1:8787/v1", api_key=os.environ["PHAEDRA_TOKEN"])

result = client.chat.completions.create(
    model="phaedra/free",
    messages=[{"role": "user", "content": "Hello!"}],
)
print(result.choices[0].message.content)
```

</details>

<details>
<summary><b>Anthropic SDK</b> (TypeScript)</summary>

```ts
import Anthropic from '@anthropic-ai/sdk';

const client = new Anthropic({
  baseURL: 'http://127.0.0.1:8787',
  apiKey: process.env.PHAEDRA_TOKEN,
});

const message = await client.messages.create({
  model: 'phaedra/free',
  max_tokens: 1024,
  messages: [{ role: 'user', content: 'Hello!' }],
});

console.log(message.content);
```

</details>

SDKs are installed in your application, not in Phaedra. With the gateway running, **<http://127.0.0.1:8787/docs>** lets you browse every endpoint and send test requests.

### Virtual models

| Model ID | Picks from |
| --- | --- |
| `phaedra/free` | Zero-cost models (local only, unless cloud fallback is enabled) |
| `phaedra/local` | Zero-cost models that run inference on this machine |
| `phaedra/fast` | Free models ordered by `latencyRank` |
| `phaedra/smart` | Free models ordered by `qualityRank` |
| `phaedra/balanced` | Free models in configuration order |
| `phaedra/structured` | Free models that declare JSON Schema support |
| `phaedra/<name>` | Your own routes, defined in `gateway.json` |

A virtual model is listed by `/v1/models` only when it has candidates. See [Configuration](docs/CONFIGURATION.md).

### Endpoints

| Endpoint | Purpose |
| --- | --- |
| `POST /v1/chat/completions` | OpenAI-compatible inference |
| `POST /v1/messages` | Anthropic-compatible inference |
| `GET /v1/models` | Routable model IDs |
| `GET /gateway/workspace` | Authenticated console snapshot and optional process-local request metadata |
| `GET /gateway/catalog` · `/gateway/metrics` · `/gateway/config` | Catalog, usage and redacted configuration |
| `POST /gateway/config/validate` | Validate a configuration draft |
| `GET /metrics` | Prometheus metrics |
| `GET /docs` · `/openapi.json` | API reference and OpenAPI 3.1 document |
| `GET /health` | Liveness |

Field support, streaming and errors are covered in the [API reference](docs/API.md).

## Console

<table>
<tr>
<td width="50%"><img src="docs/screenshots/providers.jpg" alt="Providers"><p align="center"><sub>Providers</sub></p></td>
<td width="50%"><img src="docs/screenshots/models.jpg" alt="Models and virtual routes"><p align="center"><sub>Routing</sub></p></td>
</tr>
<tr>
<td><img src="docs/screenshots/playground.jpg" alt="Playground"><p align="center"><sub>Request Lab</sub></p></td>
<td><img src="docs/screenshots/configuration.jpg" alt="Configuration"><p align="center"><sub>Settings</sub></p></td>
</tr>
</table>

<p align="center"><img src="docs/screenshots/traffic.jpg" alt="Traffic with separate gateway and browser scopes, using synthetic data" width="900"></p>

Operations shows measured scheduler and ledger data. Routing and Providers surface configured model capabilities and limits. Request Lab keeps up to 20 test requests in browser memory. Traffic can show the latest 100 inference metadata records when explicitly enabled; it never stores prompts or outputs. Settings validates and exports sanitized drafts without changing the running gateway.

These screenshots use synthetic providers and show the development console. The published RC.1 download has the earlier dashboard.

## CLI

The same `phaedra` command ships in portable builds and runs from source as `bun run cli <command>`, or as `phaedra` after `bun link`.

| Command | Purpose |
| --- | --- |
| `phaedra serve [--port <n>]` | Start the gateway (default command) |
| `phaedra up` | Start the gateway and a managed OpenCode server, if configured |
| `phaedra status` | Show gateway health and the Dashboard, API and Docs URLs |
| `phaedra stop` | Gracefully stop the running gateway |
| `phaedra init [--reconfigure]` | Create or replace the configuration interactively |
| `phaedra doctor` | Check provider reachability and configured models |
| `phaedra config validate [file]` | Validate a configuration without starting |
| `phaedra token [show\|generate]` | Print the token, or generate a new one |
| `phaedra presets` · `phaedra preset <provider> <model>` | List presets, or print a provider entry |
| `phaedra openapi [--out <file>]` | Export the OpenAPI document |

Every command has `--help`; `status`, `doctor`, `config` and `presets` also accept `--json`. Global options are `--config <path>` and `--no-color`. Exit codes: `0` success, `1` failure, `2` usage error, and `3` from `status` when the gateway is not running.

<details>
<summary><b>Logging and metrics</b></summary>

`serve` and `up` log one line per request to stderr:

```text
00:23:35 INFO  GET /v1/models  id=5a12543b-… status=200 ms=0
00:23:35 WARN  provider attempt failed  id=868596b0-… provider=local status=502 error="Provider connection failed"
00:23:35 WARN  POST /v1/chat/completions  id=868596b0-… status=502 ms=10
```

| Option | Environment | Values |
| --- | --- | --- |
| `--log-level` | `PHAEDRA_LOG_LEVEL` | `debug`, `info` (default), `warn`, `error`, `silent` |
| `--log-format` | `PHAEDRA_LOG_FORMAT` | `pretty` (default on a terminal), `json` |
| `--log-file` | `PHAEDRA_LOG_FILE` | JSON lines, rotated at 10 MB, 5 files kept |

`GET /metrics` exposes Prometheus metrics (token required): requests and latency by route, scheduler queue, and per-provider attempts, failures, tokens and cooldowns.

</details>

## Install

| | |
| --- | --- |
| **From source** | Clone the repository and run `bun run setup`, as in the [quick start](#quick-start). |
| **Portable build** | Download an archive from [Releases](https://github.com/Nxkoo/Phaedra/releases), verify its SHA-256 checksum, extract it, then run `phaedra init` once and `phaedra up`. No Bun required. |

<details>
<summary><b>Development scripts</b></summary>

| Command | Purpose |
| --- | --- |
| `bun run dev` · `bun run dev:ui` | Watch the backend · run the Vite dev server |
| `bun run check` | Type-check, lint, check formatting and build |
| `bun run test` · `bun run test:ui` | Unit and integration tests · browser checks |
| `bun run format` | Format sources and tests |
| `bun run package` | Build and verify a portable archive |

See [Contributing](CONTRIBUTING.md) and [Validation](docs/VALIDATION.md).

</details>

## Documentation

| Guide | |
| --- | --- |
| [Configuration](docs/CONFIGURATION.md) | Settings, credentials, state and routing |
| [Providers](docs/PROVIDERS.md) | Presets and custom compatible endpoints |
| [API](docs/API.md) | Request contracts, streaming and errors |
| [Architecture](docs/ARCHITECTURE.md) | Components, request lifecycle, observability |
| [State and backups](docs/STATE.md) | Usage persistence and safe backups |
| [OpenCode](docs/OPENCODE.md) | Optional experimental adapter |
| [Validation](docs/VALIDATION.md) | Tests and portable distribution |
| [Security](SECURITY.md) | Access, credentials and trust boundaries |

## Security and compatibility

Phaedra listens on `127.0.0.1` only, rejects requests whose Host is not a loopback name, and requires the gateway token on every API route. It never executes functions on behalf of clients. Keep the `state/` directory private and do not expose the service to a network.

Phaedra implements compatible subsets of the OpenAI and Anthropic APIs; capabilities, authorization and prices depend on each provider. The OpenCode V2 adapter is experimental and text-only.

## License

[MIT](LICENSE) © 2026 [Nxkoo](https://github.com/Nxkoo)
