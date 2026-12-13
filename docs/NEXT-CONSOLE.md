# Phaedra: next console and public identity

This branch is a development candidate. The downloadable v0.1.0-rc.1 package predates it. The public site and the local operator console are different products: the site explains and demonstrates; the console connects to a real loopback process and never sends data to the public site.

## Operator workflows

1. **Orient.** Connect to the gateway, see the version and freshness of the current snapshot, check scheduler pressure and ledger coverage, and follow the most useful next action.
2. **Understand traffic.** Distinguish gateway-wide recent request metadata from this browser's Playground history and from aggregate SQLite usage. Do not infer historical trends, health, pricing or request bodies from counters.
3. **Inspect topology.** Browse configured providers, declared model capabilities, virtual routes, candidate order and local vs. relay execution. “Configured as free” is a routing policy, not an account balance or verified price.
4. **Test safely.** Explicitly authorize one local or remote test call; retain the requested/resolved/upstream distinction and the request ID. An absent usage field stays absent; a response can validly finish before producing text.
5. **Change deliberately.** Validate and export a sanitized configuration draft, preserve private settings when manually applying it, and restart through the CLI rather than pretending there is a live save.
6. **Recover.** Handle disconnected, loading, empty, stale snapshot, denied/expired, busy, no model, no history, partial coverage and failed requests without losing edits or silently issuing a new request.

## Privacy and implementation boundaries

- Keep configured provider auth, compatibility semantics, exact IDs, guards, budget, cooldowns, runtime locks and inference APIs backward compatible. Never migrate or overwrite a real installation as part of visual testing.
- If enabled, gateway traffic metadata is bounded, local, process-memory only, and authenticated. It is independent of prompt/output history and cannot replace metrics or logs. Tests must verify disabled/default and no exposure of bodies, credentials or IP addresses.
- Test the final built artifact via the loopback server, cover small/desktop viewports, keyboard-only flows, stale and forbidden states, and test with synthetic upstreams. Real accounts and a newly published binary remain separate release gates.
- The site keeps its content available without JS, has a reduced-motion path, no tracking, and no requirement to find an Easter egg. The discoveries are optional and never use the console, APIs, or saved data.