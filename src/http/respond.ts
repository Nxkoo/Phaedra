import { timingSafeEqual } from 'node:crypto';
import { GatewayError, fail } from '../contracts.ts';

/** Which public API dialect a path speaks; errors are shaped to match it. */
export type Dialect = 'openai' | 'anthropic';
export const dialectOf = (path: string): Dialect => (path === '/v1/messages' ? 'anthropic' : 'openai');

export const json = (status: number, body: unknown, headers: Record<string, string> = {}) =>
  Response.json(body, { status, headers: { 'cache-control': 'no-store', ...headers } });

export const upstream = (message: string) => fail(502, message, 'upstream_error');

export function safeEqual(a: string, b: string) {
  const x = Buffer.from(a),
    y = Buffer.from(b);
  return x.length === y.length && timingSafeEqual(x, y);
}

function anthropicErrorType(status: number) {
  if (status === 429) return 'rate_limit_error';
  if (status === 401) return 'authentication_error';
  if (status >= 500) return 'api_error';
  return 'invalid_request_error';
}

export function errorResponse(e: unknown, dialect: Dialect, retryAfter?: string | null) {
  const error = e instanceof GatewayError ? e : fail(500, 'Internal gateway error', 'server_error');
  const response =
    dialect === 'anthropic'
      ? json(error.status, {
          type: 'error',
          error: { type: anthropicErrorType(error.status), message: error.message },
        })
      : json(error.status, { error: { message: error.message, type: error.code, code: error.code } });
  if (retryAfter && error.status === 429) response.headers.set('retry-after', retryAfter);
  return response;
}
