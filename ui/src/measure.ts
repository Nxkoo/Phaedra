import type { Metrics, ConfigView } from './api.ts';
import type { Run } from './use-console.ts';
export type Provider = Metrics['providers'][number];
export const integer = (value: number) => value.toLocaleString('en-US');
export const duration = (value?: number) => (value === undefined ? '—' : integer(value) + ' ms');
export const time = (value: number) =>
  new Date(value).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' });
export function latency(p: Provider) {
  const finished = p.success + p.failures;
  return duration(finished ? Math.round(p.totalLatencyMs / finished) : undefined);
}
export function usageLabel(p: Provider) {
  if (p.measuredResponses === 0) return 'Not reported';
  if (p.measuredResponses === undefined && !p.promptTokens && !p.completionTokens) return 'Unknown';
  return integer(p.promptTokens + p.completionTokens);
}
export function limits(config: ConfigView | null, id: string) {
  const providers = config?.providers;
  const record = Array.isArray(providers) ? providers.find((p) => p?.id === id) : undefined;
  return {
    day: typeof record?.dailyLimit === 'number' && record.dailyLimit > 0 ? record.dailyLimit : undefined,
    minute:
      typeof record?.minuteLimit === 'number' && record.minuteLimit > 0 ? record.minuteLimit : undefined,
    approximate: record?.approximate === true,
  };
}
export function recent(provider: Provider, at: number) {
  if (provider.cooldownUntil > at) return { tone: 'warning', label: 'Cooldown' };
  if (provider.lastStatus === null) return { tone: '', label: 'No result' };
  return {
    tone: provider.lastStatus >= 200 && provider.lastStatus < 300 ? 'positive' : 'negative',
    label: 'HTTP ' + provider.lastStatus,
  };
}
export function responseText(run: Run) {
  if (run.phase === 'running') return 'Waiting for provider response…';
  if (run.error) return run.error;
  if (run.answer) return run.answer;
  if (run.finishReason === 'length') return 'Output token limit reached before a text response.';
  if (run.finishReason === 'content_filter') return 'Response filtered by provider.';
  return 'No text response.';
}
