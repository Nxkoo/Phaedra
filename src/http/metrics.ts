import type { GatewayContext } from './context.ts';
import { VERSION } from '../version.ts';

const API_ROUTES = new Set([
  '/health',
  '/metrics',
  '/openapi.json',
  '/v1/models',
  '/v1/chat/completions',
  '/v1/messages',
  '/gateway/workspace',
  '/gateway/config',
  '/gateway/config/validate',
  '/gateway/catalog',
  '/gateway/metrics',
  '/gateway/providers',
  '/gateway/usage',
]);

/** Collapses paths to a bounded label set so metrics cardinality cannot grow with traffic. */
export function routeLabel(path: string) {
  if (API_ROUTES.has(path)) return path;
  if (path === '/' || path.startsWith('/assets/')) return 'console';
  if (path === '/docs' || path.startsWith('/docs/')) return 'docs';
  return 'other';
}

/** Routes whose traffic is logged at debug rather than info (static pages and probes). */
export const quietRoute = (route: string) =>
  route === 'console' ||
  route === 'docs' ||
  route === '/health' ||
  route === '/metrics' ||
  route === '/gateway/workspace';

const BUCKETS = [0.05, 0.1, 0.25, 0.5, 1, 2.5, 5, 10, 30, 60];

interface Histogram {
  counts: number[];
  sum: number;
  count: number;
}

/** In-memory HTTP metrics since process start, rendered in Prometheus text format. */
export class HttpMetrics {
  private readonly requests = new Map<string, number>();
  private readonly durations = new Map<string, Histogram>();
  private readonly started = Date.now();

  observe(route: string, method: string, status: number, seconds: number) {
    const key = JSON.stringify([route, method, String(status)]);
    this.requests.set(key, (this.requests.get(key) ?? 0) + 1);
    const h = this.durations.get(route) ?? { counts: BUCKETS.map(() => 0), sum: 0, count: 0 };
    BUCKETS.forEach((b, i) => {
      if (seconds <= b) h.counts[i]++;
    });
    h.sum += seconds;
    h.count++;
    this.durations.set(route, h);
  }

  render({ store, scheduler, config }: GatewayContext): string {
    const out: string[] = [];
    const family = (name: string, type: string, help: string) =>
      out.push(`# HELP ${name} ${help}`, `# TYPE ${name} ${type}`);
    const sample = (name: string, labels: Record<string, string>, value: number) => {
      const l = Object.entries(labels)
        .map(([k, v]) => `${k}="${v.replace(/\\/g, '\\\\').replace(/"/g, '\\"').replace(/\n/g, '\\n')}"`)
        .join(',');
      out.push(`${name}${l ? '{' + l + '}' : ''} ${Number.isFinite(value) ? value : 0}`);
    };

    family('phaedra_build_info', 'gauge', 'Build information.');
    sample('phaedra_build_info', { version: VERSION }, 1);
    family('phaedra_process_start_time_seconds', 'gauge', 'Unix time the gateway started.');
    sample('phaedra_process_start_time_seconds', {}, Math.floor(this.started / 1000));

    family('phaedra_http_requests_total', 'counter', 'HTTP requests by route, method and status.');
    for (const [key, value] of this.requests) {
      const [route, method, status] = JSON.parse(key) as [string, string, string];
      sample('phaedra_http_requests_total', { route, method, status }, value);
    }
    family(
      'phaedra_http_request_duration_seconds',
      'histogram',
      'Time to response headers; streams are measured to their first byte.',
    );
    for (const [route, h] of this.durations) {
      BUCKETS.forEach((b, i) => {
        sample('phaedra_http_request_duration_seconds_bucket', { route, le: String(b) }, h.counts[i]);
      });
      sample('phaedra_http_request_duration_seconds_bucket', { route, le: '+Inf' }, h.count);
      sample('phaedra_http_request_duration_seconds_sum', { route }, h.sum);
      sample('phaedra_http_request_duration_seconds_count', { route }, h.count);
    }

    const queue = scheduler.snapshot();
    family('phaedra_scheduler_active', 'gauge', 'Inference requests holding a scheduler lease.');
    sample('phaedra_scheduler_active', {}, queue.active);
    family('phaedra_scheduler_queued', 'gauge', 'Inference requests waiting for a lease.');
    sample('phaedra_scheduler_queued', {}, queue.queued);

    // Provider counters come from the persisted usage ledger, so they survive restarts.
    const rows = store.snapshot();
    const providerFamilies: Array<[string, string, (r: (typeof rows)[number]) => number]> = [
      ['phaedra_provider_attempts_total', 'Upstream attempts.', (r) => r.attempts],
      ['phaedra_provider_successes_total', 'Successful upstream responses.', (r) => r.success],
      ['phaedra_provider_failures_total', 'Failed upstream attempts.', (r) => r.failures],
      ['phaedra_provider_prompt_tokens_total', 'Prompt tokens reported by providers.', (r) => r.promptTokens],
      [
        'phaedra_provider_completion_tokens_total',
        'Completion tokens reported by providers.',
        (r) => r.completionTokens,
      ],
    ];
    for (const [name, help, pick] of providerFamilies) {
      family(name, 'counter', help);
      for (const r of rows) sample(name, { provider: r.id }, pick(r));
    }
    family('phaedra_provider_cooldown', 'gauge', '1 while a provider is cooling down after rate limits.');
    for (const r of rows)
      sample('phaedra_provider_cooldown', { provider: r.id }, r.cooldownUntil > store.clock() ? 1 : 0);
    family('phaedra_provider_free', 'gauge', '1 if the provider is configured as zero-cost.');
    for (const p of config.providers) sample('phaedra_provider_free', { provider: p.id }, p.free ? 1 : 0);

    return out.join('\n') + '\n';
  }
}
