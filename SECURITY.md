# Security

Phaedra is intended for a trusted local machine. It binds to loopback and validates the HTTP Host header. API and management endpoints require a strong local token. The dashboard uses a restrictive Content Security Policy.

## Credentials

Keep `PHAEDRA_TOKEN` separate from upstream credentials. The source setup stores a local gateway token and a separate OpenCode server password in the ignored `state/local-credentials.json` file. This file is plaintext; restrict access to the directory and protect backups. Upstream provider secrets are supplied through environment variables. Configuration exports and portable packages exclude credentials and runtime state.

## Provider trust

Only configure endpoints, accounts, and models you are authorized to use. Remote endpoints require HTTPS and explicit authorization. Cloud relays must be declared separately from local inference. Redirects are rejected, authorization denials are not bypassed, and virtual routes exclude providers marked as paid.

Provider prices and capabilities must be verified independently. Local request budgets are not billing guarantees. A timed-out request can still consume upstream quota.

## Runtime boundaries

The gateway uses bounded requests, response limits, queue admission, deadlines, and persistent attempt reservations. It does not execute model-requested functions or log prompt content in its usage ledger. Upstream errors are sanitized. SQLite stores usage counters and cooldowns; corrupted state fails closed. Do not delete state to reset quotas.

Do not expose the gateway through a public reverse proxy, port forwarding, or shared credentials. No external security audit has been performed.

The optional Traffic workspace is separate from both the SQLite usage ledger and browser-only Request Lab history. `captureRequestMetadata` defaults to off. When enabled, the gateway exposes at most 100 recent authenticated inference metadata records through an authenticated, uncached snapshot. It does not store request bodies, response bodies, secrets, IP addresses, or caller-supplied IDs.

## Reporting a vulnerability

Report security-sensitive findings privately to [Nxkoo](https://github.com/Nxkoo). Do not include real tokens, account credentials, or private prompts in public reports.
