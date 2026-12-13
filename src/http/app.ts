import { Hono } from 'hono';
import { resolve } from 'node:path';
import { GatewayError, fail, validateConfig, type FetchLike } from '../contracts.ts';
import { setting } from '../environment.ts';
import { silentLogger, type Logger } from '../logger.ts';
import { Scheduler, UsageStore, registry } from '../runtime.ts';
import type { AppEnv, GatewayContext } from './context.ts';
import { HttpMetrics } from './metrics.ts';
import { RequestActivity } from './activity.ts';
import { accessLog, hostGuard, requestId, tokenAuth } from './middleware.ts';
import { dialectOf, errorResponse, json } from './respond.ts';
import { adminRoutes } from './routes/admin.ts';
import { inferenceRoutes } from './routes/inference.ts';
import { consoleRoutes, docsRoutes } from './routes/pages.ts';

export interface GatewayOptions {
  fetcher?: FetchLike;
  clock?: () => number;
  /** Directory holding the built console and vendored docs assets (`dist/dashboard`). */
  dashboardRoot?: string;
  /** Defaults to a silent logger, so embedding and tests stay quiet. */
  logger?: Logger;
  /**
   * Enables `POST /gateway/shutdown` (used by `phaedra stop`). The handler replies
   * first, then calls this so the owning process can drain and exit cleanly.
   */
  onShutdown?: () => void;
}

/**
 * Builds the gateway's Hono application. Request flow:
 *
 *   requestId → accessLog → hostGuard → tokenAuth → route → onError/notFound
 *
 * Route modules are mounted by prefix; each owns one surface of the API.
 */
export function createGateway(
  input: unknown,
  {
    fetcher = fetch,
    clock = Date.now,
    dashboardRoot = resolve(setting('DASHBOARD') || 'dist/dashboard'),
    logger = silentLogger,
    onShutdown,
  }: GatewayOptions = {},
) {
  const config = validateConfig(input);
  const store = new UsageStore(
    config.providers.map((p) => p.id),
    { path: config.stateFile, legacyPath: config.legacyStateFile, clock },
  );
  const catalog = registry(config);
  const gw: GatewayContext = {
    config,
    ...catalog,
    store,
    scheduler: new Scheduler(config),
    fetcher,
    clock,
    startedAt: clock(),
    activity: new RequestActivity(config.captureRequestMetadata === true, catalog.models, clock),
    dashboardRoot,
    log: logger,
    metrics: new HttpMetrics(),
  };

  const app = new Hono<AppEnv>()
    .use(requestId)
    .use(accessLog(gw))
    .use(hostGuard)
    .use(tokenAuth(config.token))
    .get('/health', (ctx) => ctx.json({ status: 'ok' }, 200, { 'cache-control': 'no-store' }))
    .get(
      '/metrics',
      () =>
        new Response(gw.metrics.render(gw), {
          headers: {
            'content-type': 'text/plain; version=0.0.4; charset=utf-8',
            'cache-control': 'no-store',
          },
        }),
    )
    .route('/', consoleRoutes(dashboardRoot))
    .route('/', docsRoutes(dashboardRoot))
    .route('/v1', inferenceRoutes(gw))
    .route('/gateway', adminRoutes(gw));

  if (onShutdown)
    app.post('/gateway/shutdown', (ctx) => {
      logger.info('shutdown requested', { id: ctx.get('requestId') });
      setTimeout(onShutdown, 0);
      return json(202, { status: 'stopping' });
    });

  app.onError((e, ctx) => {
    if (!(e instanceof GatewayError))
      logger.error('unhandled error', {
        id: ctx.get('requestId'),
        path: ctx.req.path,
        error: e instanceof Error ? e.message : String(e),
      });
    return errorResponse(e, dialectOf(ctx.req.path));
  });
  app.notFound((ctx) => errorResponse(fail(404, 'Not found'), dialectOf(ctx.req.path)));

  return { app, close: () => store.close() };
}
