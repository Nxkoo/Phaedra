# Changelog

## 0.1.0-rc.1

First public release candidate of Phaedra.

### Gateway

- Local-first inference gateway with OpenAI-compatible chat completions and model listing, and Anthropic-compatible messages.
- Configurable provider presets, custom compatible endpoints and explicit model allowlists.
- Virtual models (`phaedra/free`, `local`, `fast`, `smart`, `balanced`, `structured`, custom routes) with capability-aware selection, failover across free providers, and opt-in cloud fallback. Free routes never include paid models.
- SQLite usage budgets, persisted cooldowns, bounded concurrency and request deadlines.
- Streaming and client-side tool calls for compatible providers.
- Completions that end without visible text (`length`, `content_filter`) keep their finish reason, model and usage; errors embedded in successful responses are rejected.
- Optional experimental OpenCode V2 text adapter with a managed local launcher.

### API and console

- OpenAPI 3.1 document at `/openapi.json`, with request schemas generated from the validation schemas, and an interactive, dark-themed API reference at `/docs` (Scalar, self-hosted, offline, telemetry and AI features off).
- A local web console with provider and model inspection, a request playground with a configurable output-token limit, configuration drafts and session-local request details.
- Every response carries `x-request-id`.

### CLI and operations

- A single `phaedra` command: `serve`, `up`, `status`, `stop`, `init`, `doctor`, `config validate`, `token`, `presets`, `preset`, `openapi` and `version`, with per-command help, `--config`, `--json` output and documented exit codes.
- Interactive setup and reconfiguration with configuration backups; setup also works from the portable build.
- `phaedra stop` drains in-flight requests through `POST /gateway/shutdown`, with a `--force` fallback that also cleans up the lock. Starting a second gateway names the running one; stale locks are reported with their path.

### Observability

- Structured logs on stderr (`--log-level`, `--log-format pretty|json`, `--log-file` with rotation): one line per request plus provider skip, rejection, failover and stream events. Logs record metadata only, never prompts, completions or tokens.
- Prometheus metrics at `/metrics`: requests and latency by route, scheduler queue, and per-provider attempts, failures, tokens and cooldowns.

### Distribution

- Native portable builds for Windows, Linux and macOS, verified by automated smoke tests and published with SHA-256 checksums.
- Built with strict TypeScript, Bun, Hono, Zod, React, Vite and Tailwind CSS.
