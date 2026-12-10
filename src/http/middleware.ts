import { createMiddleware } from 'hono/factory';
import { fail } from '../contracts.ts';
import type { AppEnv, GatewayContext } from './context.ts';
import { quietRoute, routeLabel } from './metrics.ts';
import { dialectOf, errorResponse, safeEqual } from './respond.ts';

const REQUEST_ID = /^[\w.:-]{1,128}$/;

/**
 * Tags every response with `x-request-id`, reusing a well-formed incoming one.
 * Set after the handler runs, because most handlers return their own Response.
 */
export const requestId = createMiddleware<AppEnv>(async (ctx, next) => {
  const incoming = ctx.req.header('x-request-id');
  const id = incoming && REQUEST_ID.test(incoming) ? incoming : crypto.randomUUID();
  ctx.set('requestId', id);
  await next();
  ctx.res.headers.set('x-request-id', id);
});

/**
 * One log line and one metrics sample per request. Records metadata only (never
 * bodies or headers). Streams are measured to their first byte.
 */
export const accessLog = ({ log, metrics }: Pick<GatewayContext, 'log' | 'metrics'>) =>
  createMiddleware<AppEnv>(async (ctx, next) => {
    const started = performance.now();
    await next();
    const seconds = (performance.now() - started) / 1000;
    const route = routeLabel(ctx.req.path);
    const status = ctx.res.status;
    metrics.observe(route, ctx.req.method, status, seconds);
    const fields = {
      id: ctx.get('requestId'),
      status,
      ms: Math.round(seconds * 1000),
      model: ctx.res.headers.get('x-gateway-model') ?? undefined,
      stream: ctx.res.headers.get('content-type')?.startsWith('text/event-stream') || undefined,
    };
    const line = ctx.req.method + ' ' + ctx.req.path;
    if (status >= 500) log.warn(line, fields);
    else if (quietRoute(route)) log.debug(line, fields);
    else log.info(line, fields);
  });

const LOOPBACK_HOST = /^(localhost|127\.0\.0\.1|\[::1\])(?::\d+)?$/i;

/**
 * Rejects any request whose Host header is not a loopback name. The gateway only
 * binds to 127.0.0.1, so a foreign Host means DNS rebinding from a browser.
 */
export const hostGuard = createMiddleware(async (ctx, next) => {
  const req = ctx.req.raw;
  const host = req.headers.get('host') ?? new URL(req.url).host;
  if (!LOOPBACK_HOST.test(host)) return errorResponse(fail(403, 'Invalid Host'), dialectOf(ctx.req.path));
  await next();
});

/** Routes readable without the gateway token: the console shell, docs and liveness. */
export function isPublic(method: string, path: string) {
  if (method !== 'GET' && method !== 'HEAD') return false;
  return (
    path === '/' ||
    path === '/health' ||
    path === '/openapi.json' ||
    path === '/docs' ||
    path.startsWith('/docs/') ||
    path.startsWith('/assets/')
  );
}

/** Accepts the token as `Authorization: Bearer <token>` (OpenAI) or `x-api-key` (Anthropic). */
export const tokenAuth = (token: string) =>
  createMiddleware(async (ctx, next) => {
    const headers = ctx.req.raw.headers;
    if (
      !isPublic(ctx.req.method, ctx.req.path) &&
      !safeEqual(headers.get('authorization') ?? '', 'Bearer ' + token) &&
      !safeEqual(headers.get('x-api-key') ?? '', token)
    )
      return errorResponse(fail(401, 'Unauthorized', 'authentication_error'), dialectOf(ctx.req.path));
    await next();
  });
