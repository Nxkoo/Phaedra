# Configuration

The gateway loads `gateway.json` from the working directory by default. Start with [the provider example](../gateway.example.json) or [the OpenCode example](../gateway.opencode.example.json).

## Environment variables

| Variable | Purpose |
| --- | --- |
| PHAEDRA_TOKEN | Local API authentication token (24–512 characters) |
| OPENCODE_PASSWORD | Password for the local OpenCode server |
| PHAEDRA_CONFIG | Override the configuration file path |
| PHAEDRA_STATE | Override the SQLite usage ledger path |
| PHAEDRA_DASHBOARD | Override the built dashboard directory |
| PHAEDRA_LOG_LEVEL | `debug`, `info` (default), `warn`, `error` or `silent` |
| PHAEDRA_LOG_FORMAT | `pretty` (default on a terminal) or `json` |
| PHAEDRA_LOG_FILE | Also write JSON-lines logs to this file, rotated at 10 MB with 5 kept |

Other provider credentials use their configured `tokenEnv` names. Do not put tokens directly in provider URLs or configuration files.

The setup command saves separate local credentials to `state/local-credentials.json`. Managed startup uses these saved values. Manual startup and the CLI prefer explicit environment variables, falling back to the saved values. On Unix, setup creates the credentials file with mode 0600; on Windows, use a private directory and appropriate filesystem permissions. The file is not encrypted.

## Reconfigure

Stop the gateway and run `bun run reconfigure`. This uses the setup prompts to replace the configured provider list and custom routes with the selected provider and model. Confirm before saving. It preserves the gateway port, scheduler settings, state paths, saved credentials, usage ledger, and limits for the selected provider ID. Cloud fallback is disabled.

The previous configuration is saved under `state/config-backups/`. To restore it, stop the gateway and copy the backup to your configuration path. Keep backups private. Cancelling or failing validation leaves the existing configuration unchanged.

## Gateway settings

| Field | Default | Description |
| --- | --- | --- |
| port | 8787 | Loopback HTTP port |
| maxConcurrent | 2 | Active inference limit |
| maxQueue | 12 | Pending request limit |
| queueTimeoutMs | 10000 | Maximum queue wait |
| timeoutMs | 40000 | Per-attempt deadline |
| totalTimeoutMs | timeoutMs | Total request deadline |
| maxAttempts | 3 | Maximum attempts per request |
| allowCloudFallback | false | Permit authorized cloud models in virtual routes |
| captureRequestMetadata | false | Keep up to 100 recent inference metadata records in this process, visible in authenticated Traffic |
| providers | Required | Provider configuration list |
| routes | Optional | Custom phaedra/* model routes |
| stateFile | state/usage.sqlite | Local ledger path |
| legacyStateFile | Optional | Legacy JSON ledger to import |

Values are validated on startup. Use the dashboard to validate and export a redacted configuration draft; it does not modify the running configuration. Restart to apply edits.

Enable `captureRequestMetadata` only if you want the Traffic workspace to track calls from gateway clients. Restarting discards the in-memory records. This never stores prompts or responses and does not change quotas or provider authorization.

## Providers

Each entry has an explicit ID, adapter type, base URL, model allowlist, and free flag. Additional settings include `authorized`, `localInference`, `tokenEnv`, `minuteLimit`, `dailyLimit`, `qualityRank`, `latencyRank`, `approximate`, and `capabilities`.

Capabilities may declare streaming, tools, JSON Schema, JSON object mode, multimodal inputs, and maximum output tokens. Exact provider support must be checked independently. A model ID is exposed as `<provider id>/<upstream model id>`.

Virtual routes include `phaedra/free`, `phaedra/local`, `phaedra/fast`, `phaedra/smart`, `phaedra/balanced`, and `phaedra/structured` when eligible models exist. The structured route requires declared JSON Schema support. Virtual routes never select a provider marked as paid. Cloud fallback must be explicitly enabled.

## State and backups

Usage counters, quota reservations, and cooldowns are persisted in SQLite. The gateway reserves an attempt before sending it upstream; a network timeout may still consume provider quota. Local counters do not establish the provider's actual remaining credits or billing.

Stop the gateway before moving or backing up the state directory. Keep `gateway.json` and `state/` private. A new checkout does not renew external quotas. If a stale state lock remains after a crash, verify that the previous process has exited before removing the lock. See [state and backups](STATE.md) for safe backup and JSON ledger import.
