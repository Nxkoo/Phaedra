# Providers

Phaedra supports OpenAI-compatible services through a common adapter and provides an experimental adapter for the local OpenCode V2 server. Presets are configuration drafts, not a guarantee of connectivity, pricing, or authorization.

Run `bun run setup` to choose any preset or a custom OpenAI-compatible endpoint. The setup prompts for an exact upstream model ID, endpoint URL, credential environment-variable name where applicable, and access/cost classification. It never assumes free access or performs inference. OpenCode installation is required only for its optional managed preset.

## Presets

| ID | Default base URL | Inference |
| --- | --- | --- |
| magnitude | http://127.0.0.1:10100/inference/v1 | Local preset |
| lmstudio | http://127.0.0.1:1234/v1 | Local preset |
| ollama | http://127.0.0.1:11434/v1 | Local preset |
| llamacpp | http://127.0.0.1:8080/v1 | Local preset |
| openrouter | https://openrouter.ai/api/v1 | Remote |
| gemini | https://generativelanguage.googleapis.com/v1beta/openai | Remote |
| player2 | http://127.0.0.1:4315/v1 | Cloud relay |
| opencode | http://127.0.0.1:4096 | Local server, potentially cloud inference |

Generate a draft:

```sh
phaedra presets
phaedra preset lmstudio your-model
```

Copy the desired entry into `gateway.json`, set the exact upstream model IDs, and verify its capabilities. All generated drafts default to `free: false`. Only mark an entry free when its use is authorized and its zero price is confirmed.

## Local example

```json
{
  "providers": [
    {
      "id": "lmstudio",
      "type": "openai",
      "baseUrl": "http://127.0.0.1:1234/v1",
      "models": ["your-model"],
      "free": true,
      "localInference": true
    }
  ]
}
```

Save this configuration, start the local model server, then run `bun run setup` and `bun run up`.

## Remote providers and relays

Remote endpoints must use HTTPS and require `authorized: true`. Declare relays as `localInference: false` even when their server runs on loopback. Use `tokenEnv` to refer to an environment variable holding your own authorized credential. Set `allowCloudFallback: true` only when you intend virtual routes to use cloud inference.

Run `phaedra doctor` (from source: `bun run doctor`) to check configured provider credentials and discover models where the provider exposes a compatible model-listing endpoint. OpenCode and Player2 require manual discovery. Check the provider documentation for its current authentication contract.

- [LM Studio](https://lmstudio.ai/docs)
- [Ollama](https://docs.ollama.com/api/openai-compatibility)
- [OpenRouter](https://openrouter.ai/docs)
- [Gemini](https://ai.google.dev/gemini-api/docs/openai)
- [OpenCode](OPENCODE.md)

See the [configuration reference](CONFIGURATION.md) for quotas and routing settings.
