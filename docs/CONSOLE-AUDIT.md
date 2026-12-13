# Phaedra local console: product and architecture audit

Baseline: gateway source at `99f292026054f860f337469ea2ff47dfeca4bc8b`. Scope: the dashboard served by the local gateway, not the product site. This analysis describes the checked-out code and the design constraints; it does not certify live providers or claim that the released RC includes this redesign.

## What the gateway does

Phaedra is a local-first router and compatibility gateway, not a model runtime or an upstream subscription. An application can point its OpenAI-compatible Chat Completions or Anthropic-compatible Messages client at one local endpoint. Local inference, cloud relay and remote inference are distinct even if an adapter's endpoint uses a loopback address. Configured allowlists determine what is exposed; an entry in the catalog is not a live availability check.

Typical operator flow: configure a provider and exact model ID, bring up the gateway, connect the console using the local bearer token, choose a concrete model or virtual route, test deliberately with the Playground, then inspect the resolved model and result. Use the standalone local API reference to integrate clients, and use the CLI for live setup or reconfiguration.

## How one request moves through the system

1. Bun serves a Hono application bound to loopback. HTTP middleware maintains request IDs, logs metadata, checks the Host header and applies bearer authentication on protected routes. The gateway validates the requested dialect and model.
2. The catalog resolves a concrete `<provider>/<model>` or configured virtual route. The scheduler bounds active work, queued work and time spent waiting. Eligibility and attempts respect authorization, capabilities, budget, cooldown and timeout. Virtual routes do not promote a free request to a paid provider, and cloud fallback needs opt-in.
3. The runtime reserves an attempt in the usage ledger before calling the provider. It relays or translates the supported protocol and updates aggregate state; incomplete or unreported usage must not become a made-up token count. Streaming on the API is distinct from the console's nonstreaming Playground.
4. Usage reservations, quotas and cooldowns persist in SQLite. The CLI manages process lifecycle, config and ledger locks. Structured logs and Prometheus expose metadata and metrics to operators; they are not a prompt transcript and are not ingested as a global browser timeline.

## Console data and permissions

| Console task | Source or effect | Boundary |
| --- | --- | --- |
| Connect and refresh | Authenticated GET `/gateway/metrics`, `/gateway/catalog`, `/gateway/config` | An atomic snapshot, not polling or a live health check. A partial refresh failure keeps the prior snapshot. A 401 on refresh disconnects the session. |
| Inspect capacity and providers | Scheduler occupancy and aggregate provider counters; provider/config views | Active, queued and capacity are distinct. Attempts may outnumber completed attempts; use only the right denominator for any latency or success statistic. Cooldown does not prove an outage, and configured does not mean ready. Scope daily buckets to UTC; counters are not upstream billing balances. |
| Find models and routes | Catalog items, eligibility/ordering and declared capabilities | Preserve exact IDs, configured order and local/relay distinction. A capability is declared, not a probe. OpenCode V2 is an experimental text approximation, not native streaming/tools/strict JSON Schema. |
| Run a test | Explicit nonstreaming POST `/v1/chat/completions` | Consent on each run. Editing input or switching model invalidates that consent. Status, latency, model and usage are measured where present; errors and missing usage must be visible. Browser-only recent runs are capped at 20 and cleared when disconnected. |
| Inspect a test | Request/response metadata, output and integration snippets | Use safe placeholder tokens and distinguish requested, resolved and upstream model IDs. An HTTP request ID exists for support correlation; it is not an execution trace. |
| Validate settings | POST `/gateway/config/validate`, then download sanitized JSON | No live Apply or Save. Reloading the current config restores the sanitized draft. An edit invalidates the prior validated export. Use CLI and restart separately to apply. |
| Read API documentation | Local `/docs` and `/openapi.json` | The offline Scalar reference is separate from the static product site and should not require internet or external assets. |

The local token and current Playground session data stay in browser memory, not persistent storage. Disconnect aborts transient work and clears the UI state. Never point a capture or regression suite at a real gateway config, ledger, token or request history. Do not infer auth or provider health from the UI's own connected state.

## Why redesign, and what must stay true

- Make three questions answerable from Overview: *Is this console connected? Is the scheduler busy? What happened in the gateway vs. this browser?* Give differing time/scope labels to the last successful snapshot, ledger totals, and the latest browser results.
- Treat empty, connecting, stale, no-traffic, incomplete metrics, cooldown, running, failed inference and missing usage as real states. Reserve semantic colors for signal rather than decoration. No invented availability, fake chart series, automatic calls, or marketing badges in the control plane.
- Preserve the core five destinations (Overview, Providers, Models, Playground, Configuration), model search and launch-to-Playground, keyboard/focus support, details and snippets, explicit consent, draft validation/export, access handling and local documentation.
- Keep the compiled UI on the existing gateway route and obey its same-origin CSP. Do not weaken API contracts, persistence, routing or credentials to facilitate the redesign. Support narrow viewports without horizontal page overflow; keep a compact desktop overview while allowing dense content to scroll where needed.
- Test the real built dashboard through a loopback gateway with isolated data. Vary success, denial and missing data. Label screenshot data as a demo when it is synthetic; screenshots show the actual browser UI, not a representation of live provider performance.

## Source map

- [Gateway architecture](ARCHITECTURE.md), [configuration](CONFIGURATION.md), [providers](PROVIDERS.md), [state](STATE.md), [OpenCode](OPENCODE.md), [API](API.md)
- [HTTP application](../src/http/app.ts), [admin routes](../src/http/routes/admin.ts), [console and docs routes](../src/http/routes/pages.ts), [inference pipeline](../src/http/completion.ts), [runtime/ledger](../src/runtime.ts)
- [Browser API schemas](../ui/src/api.ts), [browser session and actions](../ui/src/use-console.ts), [browser smoke checks](../scripts/check-ui.ts)