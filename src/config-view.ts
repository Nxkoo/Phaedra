import { publicConfigSchema, validateConfig, fail, record } from './contracts.ts';
import { registry, Scheduler } from './runtime.ts';
const rootKeys = [
  'port',
  'maxConcurrent',
  'maxQueue',
  'queueTimeoutMs',
  'timeoutMs',
  'totalTimeoutMs',
  'maxAttempts',
  'allowCloudFallback',
  'captureRequestMetadata',
  'providers',
  'routes',
];
const providerKeys = [
  'id',
  'type',
  'baseUrl',
  'models',
  'free',
  'authorized',
  'localInference',
  'tokenEnv',
  'dailyLimit',
  'minuteLimit',
  'capabilities',
  'qualityRank',
  'latencyRank',
  'approximate',
];
export function configView(input: unknown): Record<string, unknown> {
  if (!record(input)) return {};
  const out: Record<string, unknown> = {};
  for (const key of rootKeys)
    if (input[key] !== undefined)
      out[key] =
        key === 'providers' && Array.isArray(input.providers)
          ? input.providers.map((p) =>
              record(p)
                ? Object.fromEntries(providerKeys.filter((k) => p[k] !== undefined).map((k) => [k, p[k]]))
                : {},
            )
          : input[key];
  return out;
}
export function validateDraft(draft: unknown, validate: typeof validateConfig, token: string) {
  const result = publicConfigSchema.safeParse(draft);
  if (!result.success) throw fail(400, 'Invalid or private configuration field');
  try {
    const config = validate({ ...result.data, token });
    new Scheduler(config);
    const { ids } = registry(config);
    return {
      valid: true,
      models: ids,
      config: configView(config),
      apply: 'Save as gateway.json and restart the local process',
    };
  } catch {
    throw fail(400, 'Configuration does not satisfy gateway policy');
  }
}
