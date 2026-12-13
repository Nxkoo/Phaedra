# Phaedra operator workspace

## Product
Phaedra is a local AI gateway. The dashboard is the operator's workspace, not a chat product, a hosted account, a public status page, or a view into upstream billing. The primary job is to see what the process is doing and connect a symptom to the right request, route, provider or setting.

## Audience and voice
Developers running local models or explicitly authorized cloud relays. Give a readable summary first and the exact ID, time base, policy or failure second. Use “configured,” “measured,” “unknown,” and “not captured” precisely. Never say a model is healthy because it is listed.

## Identity
Use the Switchfold mark in [the brand guide](docs/BRAND.md): two route folds and a distinct packet, not a literal initial. Match the website palette: #101010 background, #161616 surface, #222222 raised surface, #2c2c2c border, #ededed text and #a0a0a0 muted text. Focus and selection use neutral greys, not a brand hue. Green, amber and red indicate real statuses with text. Use monospace for actual addresses, IDs, technical values and code. The product site may animate its diagram; the operator console should not distract from diagnostics.

## Information architecture
- **Operations:** current snapshot, scheduler pressure, coverage and the next useful action.
- **Traffic:** gateway-wide recent metadata if opted in, with explicit scope and capture state. Never pretend it represents calls predating the running process.
- **Routing:** search exact IDs and declared capabilities, inspect virtual route candidate order and open a route in the Request Lab.
- **Providers:** inspect local counters, observed errors and cooldowns without claiming balances or availability.
- **Request Lab:** one explicitly authorized call, measured results, request correlation and short-lived browser-only history.
- **Settings:** inspect runtime and edit/validate/export a sanitized draft without writing to the running gateway.

## Constraints and states
Keep navigation usable by keyboard and in a narrow viewport. Present long strings without widening the page. Use explicit stale, disconnected, loading, empty, no-history, not-captured, no-provider, denied, running and partial-data states. Make freshness and data scopes visible. Don't show fake charts or funnel providers from topology into invented health. Preserve exact model/route IDs. Use native dialog focus and restore it when closed.

The public site is a separate static build: publication, remote DNS, and the downloadable release are outside this branch. Production documentation must distinguish the new development console from RC.1. Public gallery captures use the actual compiled UI with synthetic upstreams, never a user's configuration, history or credentials.

## Decisions
- Gateway Traffic is bounded in-memory metadata and off until configured; no prompts or remote service.
- Preserve deployment safeguards, inference compatibility, authentication, routing/budgets and existing local API entry points.
- Keep the public site's motion optional and respect reduced motion. Discoveries are optional; never gate product or documentation tasks.

See [validation](docs/VALIDATION.md) and [operator workflows](docs/NEXT-CONSOLE.md).