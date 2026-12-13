# Phaedra operator workspace

The six workspaces ship in the gateway at `/`. They are not the public project site. To open them, start the local gateway and use its bearer token. In a source checkout, `bun run --silent token` prints it. Do not paste an upstream key or share screenshots of a real workspace.

## Workflows

- **Operations** shows scheduler occupancy, provider ledger totals, the highest-volume providers, and the latest requests. The timing chart and latest list use the same labeled source: gateway when enabled, otherwise this tab. Click a bar for its record. Bars use sequence order, not elapsed time; missing timings do not enter the nearest-rank p50/p95 calculations. HTTP response time is not generation throughput.
- **Traffic** separates gateway metadata from browser runs. Filter by model, sequence or status, narrow by protocol or stream, then open a record. No correlation is inferred between the two scopes. Gateway sequence numbers reset on process restart. Traffic > Browser is the only history that includes prompts, snippets or answers.
- **Routing** shows model IDs and candidate order for each configured virtual route. Choose a route and combine location, text and capability filters. The order column keeps the original candidate positions, including gaps. A check means declared support, a cross means explicitly unsupported, a dash means unknown. Positive filters are stricter than the runtime, which can accept unspecified capabilities. Filters do not change the route or the request sent by **Test route**. Virtual routes exclude paid models. Thresholds, cooldowns, credentials and upstream availability are runtime concerns, not a promise from the catalog.
- **Providers** ranks counters by latency, attempts or failures. Attention flags a last HTTP error or active cooldown. Select an ID for quota details and model shortcuts. The pulse icon searches captured traffic by provider prefix. Unresolved records may not match that filter. Attempts include reservations. Latency uses completed outcomes. Reported token totals can be partial and are not a billing estimate.
- **Request Lab** builds a single nonstreaming Chat Completions request. Choosing a model or editing the prompt or output limit clears authorization. A run consumes its own authorization. Inspect requested, resolved and upstream identities where reported. Compare an earlier response with the newest one without dispatching anything. Snippets contain your prompt but reference a token environment variable, not the connection token.
- **Settings** compares top-level fields in the local draft against the running, sanitized configuration. **Load current** replaces edits. **Validate** checks policy and enables a sanitized JSON export for that draft only. No action here applies settings or restarts the gateway. Back up your local file, merge the desired fields and restart separately. Keep credentials and state paths out of the editor.

## Freshness and privacy

The authenticated `GET /gateway/workspace` provides one snapshot. Only HTTP 404 (older gateway) or 413 (combined size limit) selects the three legacy reads. Those are installed together after all succeed; activity is unavailable in that mode. Other errors keep the last complete view marked stale. An expired session disconnects. A snapshot attempt has a ten-second timeout.

**Follow** opts into refreshing approximately every five seconds while visible and online. It never sends inference. Manual refresh still works on a local network without internet. **Pause** stops scheduling new refreshes. A completed lab request also requests a snapshot. Disconnect aborts pending work, clears drafts, responses and token, and returns to the connection form. Browser history is capped at 20 entries in memory.

Gateway capture is off by default. **Enable in draft** only stages `captureRequestMetadata: true`. After separately applying the setting and restarting, the last 100 authenticated inference responses are available to gateway token holders, including calls from other clients. Status, dialect, configured resolved model when known, response time, timestamp, sequence and stream marker are kept in process memory. For SSE this covers stream opening, not completion. Disconnecting a browser does not clear the process ring.

## Shortcuts and checks

Use Ctrl/Cmd+K to search workspaces, commands and catalog IDs. Arrow keys select; Enter opens; Escape closes. Alt+1 through Alt+6 jump to workspaces in navigation order.

Build first with `bun run check`. Run `bun run test:ui` and `bun scripts/check-console-regressions.ts`. They launch a real browser against isolated local gateways and synthetic upstream responses. Set `PHAEDRA_BROWSER_CHANNEL=msedge` to use installed Microsoft Edge. `bun scripts/capture-console.ts --capture` stages six screenshots in `dist/console-captures` using the opt-in fixture. The loopback preview (`--serve`) defaults to 4186; set `PHAEDRA_DEMO_PORT` to an unused integer from 1024 through 65535 to change only that preview.
