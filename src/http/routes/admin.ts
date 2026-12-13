import { Hono } from 'hono';
import { fail, loopback, validateConfig } from '../../contracts.ts';
import { configView, validateDraft } from '../../config-view.ts';
import { readRequest } from '../../protocol/openai.ts';
import { VERSION } from '../../version.ts';
import type { GatewayContext } from '../context.ts';
import { json } from '../respond.ts';

const MAX_WORKSPACE_BYTES = 4 * 1024 * 1024;

/** The control plane under `/gateway`, consumed by the console. */
export function adminRoutes({
  config: c,
  models,
  aliases,
  store,
  scheduler,
  activity,
  startedAt,
  clock,
}: GatewayContext) {
  // Configuration and routing are immutable until restart. Share the exact
  // same public projections between the atomic workspace and older endpoints.
  const config = configView(c);
  const catalog = {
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
  };
  const snapshot = () => ({
    active: scheduler.active,
    scheduler: scheduler.snapshot(),
    metricsWriteFailed: store.metricsWriteFailed,
    providers: store
      .snapshot()
      .map((s) => ({ ...s, free: c.providers.find((p) => p.id === s.id)?.free ?? false })),
  });
  const metrics = () => json(200, snapshot());

  return new Hono()
    .get('/workspace', () => {
      // One synchronous read: no await between scheduler, ledger and activity.
      const body = JSON.stringify({
        version: VERSION,
        startedAt,
        observedAt: clock(),
        metrics: snapshot(),
        catalog,
        config,
        activity: activity.snapshot(),
      });
      if (Buffer.byteLength(body) > MAX_WORKSPACE_BYTES)
        throw fail(
          413,
          'Workspace exceeds 4 MiB. Read metrics, catalog and config separately.',
          'workspace_too_large',
        );
      return new Response(body, {
        headers: { 'cache-control': 'no-store', 'content-type': 'application/json' },
      });
    })
    .get('/config', () => json(200, config))
    .post('/config/validate', async (ctx) =>
      json(200, validateDraft(await readRequest(ctx.req.raw), validateConfig, c.token)),
    )
    .get('/catalog', () => json(200, catalog))
    .get('/providers', metrics)
    .get('/usage', metrics)
    .get('/metrics', metrics);
}
