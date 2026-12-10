import { z } from 'zod';
import { readJSON } from './protocol/openai.ts';
import { loopback, type ProviderConfig, type FetchLike } from './contracts.ts';
type Preset = Pick<ProviderConfig, 'type' | 'baseUrl' | 'localInference' | 'tokenEnv'>;
export const presets: Readonly<Record<string, Preset>> = Object.freeze({
  magnitude: { type: 'openai', baseUrl: 'http://127.0.0.1:10100/inference/v1', localInference: true },
  lmstudio: { type: 'openai', baseUrl: 'http://127.0.0.1:1234/v1', localInference: true },
  ollama: { type: 'openai', baseUrl: 'http://127.0.0.1:11434/v1', localInference: true },
  llamacpp: { type: 'openai', baseUrl: 'http://127.0.0.1:8080/v1', localInference: true },
  openrouter: {
    type: 'openai',
    baseUrl: 'https://openrouter.ai/api/v1',
    localInference: false,
    tokenEnv: 'OPENROUTER_API_KEY',
  },
  gemini: {
    type: 'openai',
    baseUrl: 'https://generativelanguage.googleapis.com/v1beta/openai',
    localInference: false,
    tokenEnv: 'GEMINI_API_KEY',
  },
  player2: {
    type: 'openai',
    baseUrl: 'http://127.0.0.1:4315/v1',
    localInference: false,
    tokenEnv: 'PLAYER2_API_KEY',
  },
  opencode: {
    type: 'opencode',
    baseUrl: 'http://127.0.0.1:4096',
    localInference: false,
    tokenEnv: 'OPENCODE_PASSWORD',
  },
});
export function preset(name: string | undefined, model: string | undefined): ProviderConfig {
  if (!name || !Object.hasOwn(presets, name)) throw Error('Unknown preset');
  if (!model?.trim()) throw Error('Exact upstream model ID required');
  return {
    id: name,
    ...presets[name],
    models: [model],
    free: false,
    ...(name === 'opencode' ? { approximate: false } : {}),
  };
}
type InspectOptions = { fetcher?: FetchLike; signal?: AbortSignal; env?: Record<string, string | undefined> };
interface Diagnostic {
  id: string;
  type: string;
  configuredModels: string[];
  localInference: boolean;
  credential: string;
  status: string;
  httpStatus?: number;
  reportedModels?: string[];
  missingModels?: string[];
}
const modelList = z.object({ data: z.array(z.unknown()) });
const modelItem = z.object({ id: z.string().min(1).max(512) });
export async function inspectProvider(
  p: ProviderConfig,
  { fetcher = fetch, signal = AbortSignal.timeout(5000), env = process.env }: InspectOptions = {},
): Promise<Diagnostic> {
  const result = {
    id: p.id,
    type: p.type,
    configuredModels: p.models,
    localInference: p.localInference === true,
    credential: p.tokenEnv ? (env[p.tokenEnv] ? 'present' : 'missing') : 'not-configured',
  };
  if (result.credential === 'missing') return { ...result, status: 'missing-credential' };
  if ((!loopback(p.baseUrl) || p.localInference === false) && p.authorized !== true)
    return { ...result, status: 'unauthorized' };
  if (p.type !== 'openai' || p.id === 'player2') return { ...result, status: 'manual-discovery' };
  try {
    const r = await fetcher(p.baseUrl.replace(/\/+$/, '') + '/models', {
      headers: p.tokenEnv ? { authorization: 'Bearer ' + env[p.tokenEnv] } : {},
      signal,
      redirect: 'error',
    });
    if (!r.ok) {
      await r.body?.cancel();
      return { ...result, status: 'http-error', httpStatus: r.status };
    }
    const d = modelList.safeParse(await readJSON(r));
    if (!d.success) return { ...result, status: 'unsupported-response' };
    const reported = [
      ...new Set(
        d.data.data.flatMap((x) => {
          const item = modelItem.safeParse(x);
          return item.success ? [item.data.id] : [];
        }),
      ),
    ].slice(0, 2000);
    return {
      ...result,
      status: 'reachable',
      reportedModels: reported,
      missingModels: p.models.filter((m) => !reported.includes(m)),
    };
  } catch {
    return { ...result, status: 'unreachable' };
  }
}
