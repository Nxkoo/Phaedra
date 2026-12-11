# Architecture

Phaedra is a TypeScript application running on Bun. Hono handles HTTP routing, Zod validates configuration and protocol contracts, SQLite stores local usage state, and React, Vite, and Tailwind CSS build the browser console.

## Repository layout

```text
src/
  index.ts            Executable entry point (`phaedra`)
  server.ts           Runtime lifecycle and state locks
  version.ts          Version embedded from package.json
  cli/
    index.ts          Command registry and dispatch, exit codes
    program.ts        Argument parsing (node:util parseArgs) and help text
    output.ts         Tables and color (honors NO_COLOR / --no-color)
    commands/         One module per command: serve, up, init, doctor, config, ...
    opencode.ts       Managed OpenCode process helpers
    setup-config.ts   Configuration generation and safe replacement
  http/
    app.ts            Builds the Hono app: middleware chain and route mounting
    middleware.ts     Request ID, loopback Host guard, token authentication
    completion.ts     Inference pipeline: routing, queueing, failover, relay
    respond.ts        JSON and dialect-specific (OpenAI/Anthropic) error responses
    openapi.ts        OpenAPI 3.1 document, request schemas generated from Zod
    routes/           inference (/v1), admin (/gateway), pages (console, /docs)
  contracts.ts        Request and configuration schemas
  environment.ts      Runtime settings
  providers.ts        Inference adapters
  catalog.ts          Provider presets and discovery
  runtime.ts          Routing, scheduling, and usage ledger
  protocol/           OpenAI and Anthropic compatibility
  local-credentials.ts
ui/                   React console and compiled Tailwind styles
scripts/              Source setup, browser checks, packaging
test/                 Unit and local HTTP integration tests
docs/                 User and developer documentation
release/              Release metadata and notes
```

## HTTP layer

`createGateway` builds one Hono app per configuration. Every request passes `requestId → accessLog → hostGuard → tokenAuth` before reaching a route module mounted by prefix (`/v1`, `/gateway`, console and docs pages). Errors are rendered in the dialect of the path: Anthropic shape for `/v1/messages`, OpenAI shape elsewhere. Route modules receive a `GatewayContext` (configuration, registry, usage store, scheduler, logger, metrics) instead of reading globals, so each can be exercised with `app.request()` in tests.

## Observability and process lifecycle

`src/logger.ts` is a small structured logger (levels, pretty or JSON console output, optional rotating JSON-lines file). The access log records method, path, status, latency, serving model and request ID; the completion pipeline adds provider skips, rejections, failovers and interrupted streams. Nothing derived from request or response bodies is logged. `src/http/metrics.ts` renders Prometheus text from in-memory HTTP counters and the persisted usage ledger, with route labels collapsed to a fixed set to bound cardinality.

A running gateway holds `<state>.lock` (its PID) and writes `phaedra.runtime.json` (PID, port, version, config) beside the ledger; both are removed on shutdown. `phaedra status` reads them and probes `/health`; `phaedra stop` calls `POST /gateway/shutdown`, which only exists when the process was started by the CLI, then waits for the PID to exit. `phaedra up` recovers a stale lock when the operating system confirms its recorded PID has exited. Lock acquisition and forced-shutdown cleanup are serialized by a SQLite transaction on a separate guard file.

The OpenAPI document generates its request schemas from the same Zod schemas used for validation, so `/openapi.json` cannot drift from the code. The Scalar API reference bundle is vendored into `dist/dashboard/docs` at build time and themed to match the console. `/docs` works offline; telemetry, the AI agent and developer tools are disabled, and the page's CSP (`connect-src 'self'`) blocks any third-party request.

## CLI

`src/index.ts` is both the server and the CLI; the portable binary is this file compiled with `bun build --compile`. Each command is a module declaring its flags, positional bounds, help text and `run()`. Exit codes: `0` success, `1` failure or failed check, `2` usage error.

## Request lifecycle

1. Validate the host, authentication token, request shape, and requested model.
2. Resolve the configured model or virtual route and filter incompatible candidates.
3. Acquire a scheduler lease within the request deadline.
4. Check provider authorization, credentials, usage budget, and cooldown.
5. Persist the attempt reservation before calling the provider.
6. Relay or translate the bounded upstream response, reporting only measured usage.
7. Update metrics and release the scheduler lease.

Free routes do not automatically fall back to paid providers. Remote inference requires explicit configuration. Streaming holds its scheduler lease until completion or cancellation. The state lock prevents concurrent gateway processes from writing the same ledger.

No application-specific dependencies are required. The generic OpenAI adapter accepts configurable compatible endpoints; the optional OpenCode adapter handles its distinct local-server protocol.

The console accesses authenticated management endpoints. The browser retains at most 20 explicit playground requests in memory; disconnecting clears the session. Inspectors display measured results and declared provider capabilities, not fabricated server traces. Configuration validation is offline and non-mutating. Benchmarks require explicit user consent; startup does not perform inference.

See [security](../SECURITY.md), [configuration](CONFIGURATION.md), and [validation](VALIDATION.md) for operational boundaries.
