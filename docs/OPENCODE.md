# OpenCode V2

The experimental OpenCode adapter uses the official local server's stateless text generation endpoint. It requires an OpenCode V2 installation and an already configured account. Use only models explicitly authorized for your integration; OpenCode's hosted API terms and provider restrictions still apply.

## Managed setup

```sh
bun run setup
bun run up
```

Select the `opencode` provider in setup. Choose the exact `provider/model` ID from the displayed catalog. Confirm zero-cost access only when independently verified. Setup saves the local gateway configuration and separate local credentials; it does not log in to OpenCode or send inference requests.

The launcher starts OpenCode on loopback in an isolated working directory, checks authenticated readiness, then starts the gateway. It refuses occupied ports. Press Ctrl+C to stop the managed processes.

## Manual setup

Use [gateway.opencode.example.json](../gateway.opencode.example.json) as a draft. Set the exact model ID, `authorized: true`, and the correct free flag. Keep `localInference: false` for cloud-backed inference.

In a PowerShell terminal, set `OPENCODE_PASSWORD` to your own strong local server password and run:

```powershell
opencode serve --hostname 127.0.0.1 --port 4096
```

In the gateway terminal, set the same local server password and a separate `PHAEDRA_TOKEN`, then run `bun run start`. Do not use your provider API key as the local server password.

The gateway ID combines the configured provider ID and the exact upstream model ID. For example, provider ID `opencode` and upstream ID `opencode/example-model` produce `opencode/opencode/example-model`.

## Capability limits

| Capability | Support |
| --- | --- |
| Text inference | Yes, stateless |
| Conversation context | Serialized text |
| JSON object output | Approximate mode with JSON syntax validation |
| Token limit and temperature | Advisory in approximate mode |
| Native streaming | No |
| Tool calls | No |
| Strict JSON Schema | No |
| Explicit reasoning effort | No |
| Native token usage | Not reported |

A completed text response is mapped to an OpenAI-compatible completion. The adapter does not invent usage or expose private provider credentials. It normalizes recognized rate-limit wrappers and honors upstream cooldowns. A local server is not evidence that inference is local.

The adapter has automated contract tests. Live inference through an authenticated OpenCode account is not certified by these tests. Provider access and rate limits apply.

References: [OpenCode API](https://opencode.ai/docs/build/api), [V2 migration](https://opencode.ai/docs/migrate-v1), and [terms of service](https://opencode.ai/legal/terms-of-service).
