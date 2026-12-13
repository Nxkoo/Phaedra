# HTTP API

Default base URL: `http://127.0.0.1:8787`.

All API and gateway management routes except `GET /health` require the local token. Send `Authorization: Bearer <token>` or `x-api-key: <token>`. The dashboard, its static assets, `/docs` and `/openapi.json` are served locally without authentication; dashboard requests use the token.

The machine-readable contract is served at `GET /openapi.json` (OpenAPI 3.1) and rendered at `GET /docs` as an interactive reference (Scalar, dark theme). Use **Test Request** on any endpoint and paste the token in the Bearer Token field; it is not stored in the browser. Export it without a running gateway with `phaedra openapi --out openapi.json`. Every response carries an `x-request-id` header; a well-formed incoming `x-request-id` is echoed back, and the same ID appears in the gateway's log lines for that request.

## Model discovery

```http
GET /v1/models
Authorization: Bearer YOUR_GATEWAY_TOKEN
```

The model list contains exact configured IDs and eligible virtual routes. Select an ID from the response; do not guess or remove provider prefixes.

## OpenAI-compatible chat

```http
POST /v1/chat/completions
Authorization: Bearer YOUR_GATEWAY_TOKEN
Content-Type: application/json
```

```json
{
  "model": "lmstudio/your-model",
  "messages": [
    { "role": "user", "content": "Reply with OK." }
  ],
  "max_tokens": 64,
  "stream": false
}
```

Text messages, supported multimodal parts, client-side function calls, and compatible sampling and structured-output parameters are validated before forwarding. Streaming uses server-sent events when the selected provider supports it. Reported token usage comes from upstream; it is not estimated.

## Anthropic-compatible messages

```http
POST /v1/messages
x-api-key: YOUR_GATEWAY_TOKEN
Content-Type: application/json
```

```json
{
  "model": "lmstudio/your-model",
  "max_tokens": 64,
  "messages": [
    { "role": "user", "content": "Reply with OK." }
  ]
}
```

Supported text/image blocks, client-side tool use/results, and streaming events are translated to and from the upstream compatible protocol. Native Anthropic thinking blocks and server-side tools are not implemented. Missing upstream usage may be represented by zero in the Anthropic response; check `x-gateway-usage`.

## Management

| Method | Path | Purpose |
| --- | --- | --- |
| GET | /health | Liveness |
| GET | /openapi.json | OpenAPI 3.1 document |
| GET | /docs | Interactive API reference |
| GET | /gateway/catalog | Model capabilities and routes |
| GET | /gateway/providers | Provider usage snapshot |
| GET | /gateway/usage | Usage snapshot |
| GET | /gateway/metrics | Usage, scheduler, cooldowns |
| GET | /gateway/config | Safe configuration view |
| GET | /gateway/workspace | Atomic dashboard snapshot, build identity, and optional request metadata |
| POST | /gateway/config/validate | Validate a draft without changing runtime state |
| POST | /gateway/shutdown | Drain and stop the gateway (used by `phaedra stop`) |
| GET | /metrics | Prometheus metrics: requests, latency, scheduler, provider usage |

The authenticated workspace response groups the existing metrics, catalog and sanitized config with `version`, `startedAt`, `observedAt` (epoch milliseconds), and `activity`. Request metadata is disabled by default. When enabled, it is a newest-first, 100-entry ring scoped to the running process; it does not contain bodies, tokens or requester identity. For streams, status and duration describe the initial HTTP response, not generation completion.

## Completion status

A provider can return HTTP 200 with no visible text when the output token budget is exhausted or content is filtered. Phaedra preserves the declared finish reason, model, and usage rather than fabricating a text response. Embedded provider errors and malformed completions are rejected. Structured-output requests still require valid JSON.

The Playground defaults to 1024 output tokens; change the limit before authorizing a request. Reasoning tokens can consume this budget. For routed model IDs, the inspector separates the configured route's resolved model from the model reported by the upstream provider.

## Errors and compatibility

| HTTP status | Typical cause |
| --- | --- |
| 400 | Invalid request or configuration draft |
| 401 | Invalid or missing credentials |
| 403 | Disallowed host or upstream authorization denial |
| 404 | Unknown route or model |
| 422 | Unsupported capability or response format |
| 429 | Local budget, queue limit, or upstream rate limit |
| 502 | Upstream failure or invalid response |
| 503 | No eligible provider or missing credentials |
| 504 | Request deadline exceeded |

OpenCode responses use the experimental text adapter, not native chat completion streaming. Its response may include `x-gateway-compatibility: text-approximate`. Unsupported strict structured output is rejected; JSON syntax checks are not full semantic validation. See [OpenCode](OPENCODE.md).

An upstream rate-limit response may include `Retry-After`. Respect the provider cooldown; do not retry through another account. Authorization denials are not bypassed.
