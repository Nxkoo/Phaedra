import { Hono } from 'hono';
import { loopback, validateConfig } from '../../contracts.ts';
import { configView, validateDraft } from '../../config-view.ts';
import { readRequest } from '../../protocol/openai.ts';
import type { GatewayContext } from '../context.ts';
import { json } from '../respond.ts';

/** The control plane under `/gateway`, consumed by the console. */
export function adminRoutes({ config: c, models, aliases, store, scheduler }: GatewayContext) {
  const metrics = () =>
    json(200, {
      active: scheduler.active,
      scheduler: scheduler.snapshot(),
      metricsWriteFailed: store.metricsWriteFailed,
      providers: store
        .snapshot()
        .map((s) => ({ ...s, free: c.providers.find((p) => p.id === s.id)?.free ?? false })),
    });

  return new Hono()
    .get('/config', () => json(200, configView(c)))
    .post('/config/validate', async (ctx) =>
      json(200, validateDraft(await readRequest(ctx.req.raw), validateConfig, c.token)),
    )
    .get('/catalog', () =>
      json(200, {
        models: models.map((x) => ({
          id: x.id,
          provider: x.p.id,
          free: x.p.free,
          localInference: x.p.localInference !== false && loopback(x.p.baseUrl),
          type: x.p.type,
          capabilities: x.p.capabilities ?? {},
        })),
        routes: [...aliases]
          .filter(([, v]) => v.length)
          .map(([id, v]) => ({ id, candidates: v.map((x) => x.id) })),
      }),
    )
    .get('/providers', metrics)
    .get('/usage', metrics)
    .get('/metrics', metrics);
}
