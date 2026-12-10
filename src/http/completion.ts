import { GatewayError, fail, record, type ChatRequest } from '../contracts.ts';
import { eligible } from '../runtime.ts';
import {
  validateChat,
  validateCompletion,
  readJSON,
  readRequest,
  readProviderError,
  relayOpenAI,
} from '../protocol/openai.ts';
import { anthropicIn, anthropicOut, bridgeAnthropic, event } from '../protocol/anthropic.ts';
import { supports, requestProvider } from '../providers.ts';
import type { GatewayContext } from './context.ts';
import { errorResponse, json, upstream, type Dialect } from './respond.ts';

/**
 * The inference pipeline shared by `/v1/chat/completions` and `/v1/messages`:
 * parse → resolve candidates → queue → try providers in order (free providers
 * fail over on 429/5xx) → relay JSON or SSE in the caller's dialect.
 */
export function createCompletion({
  config: c,
  models,
  aliases,
  store,
  scheduler,
  fetcher,
  clock,
  log,
}: GatewayContext) {
  const timeout = c.timeoutMs ?? 40000,
    totalTimeout = c.totalTimeoutMs ?? timeout,
    maxAttempts = c.maxAttempts ?? 3;

  return async function completion(req: Request, dialect: Dialect, id?: string): Promise<Response> {
    const anthropic = dialect === 'anthropic';
    let release: (() => void) | undefined,
      streaming = false;
    const cancel = new AbortController(),
      abort = () => cancel.abort(req.signal.reason);
    req.signal.addEventListener('abort', abort, { once: true });
    if (req.signal.aborted) abort();
    const clean = () => {
      req.signal.removeEventListener('abort', abort);
      release?.();
      release = undefined;
    };
    try {
      const body = await readRequest(req),
        chat: ChatRequest = anthropic ? anthropicIn(body) : validateChat(body);
      const candidates = aliases.get(chat.model) ?? models.filter((x) => x.id === chat.model);
      if (!candidates.length) throw fail(404, 'Model not found', 'model_not_found');
      const choices = eligible(chat, candidates).filter((x) => supports(x.p, chat));
      if (!choices.length)
        throw fail(
          422,
          chat.response_format
            ? 'response_format unsupported by the eligible models'
            : 'No model supports the requested capabilities',
          chat.response_format ? 'response_format_unsupported' : 'invalid_request_error',
        );
      const budget = AbortSignal.timeout(totalTimeout);
      try {
        release = await scheduler.acquire(AbortSignal.any([cancel.signal, budget]));
      } catch (e) {
        if (budget.aborted && !cancel.signal.aborted)
          throw fail(504, 'Gateway request deadline exceeded', 'upstream_error');
        throw e;
      }
      let last = fail(503, 'No eligible provider available', 'upstream_error'),
        attempts = 0,
        lastRetryAfter: string | null = null;
      for (const x of choices) {
        if (cancel.signal.aborted || budget.aborted || attempts >= maxAttempts) break;
        const p = x.p,
          secret = p.tokenEnv ? process.env[p.tokenEnv] : undefined;
        if (p.tokenEnv && !secret) {
          log.warn('provider skipped: credential missing', { id, provider: p.id, env: p.tokenEnv });
          last = fail(503, 'Provider credential missing', 'upstream_error');
          continue;
        }
        if (!store.reserve(p)) {
          log.info('provider skipped: quota or cooldown', { id, provider: p.id });
          last = fail(429, 'Provider quota or cooldown reached', 'rate_limit_error');
          continue;
        }
        attempts++;
        const started = clock(),
          signal = AbortSignal.any([cancel.signal, budget, AbortSignal.timeout(timeout)]);
        let counted = false;
        try {
          const response = await requestProvider({ p, model: x.model, chat, secret, signal, fetcher });
          if (!response.ok) {
            const status = response.status,
              rejection = await readProviderError(response, chat),
              retryAfter = response.headers.get('retry-after');
            store.finish(p.id, status, clock() - started, undefined, retryAfter);
            counted = true;
            last = fail(
              status === 429 ? 429 : status >= 500 ? 502 : status,
              rejection?.message ??
                (status === 429 ? 'Provider rate limit reached' : 'Provider rejected request'),
              rejection?.code ?? (status === 429 ? 'rate_limit_error' : 'upstream_error'),
            );
            lastRetryAfter = retryAfter;
            const failover = p.free && (status === 429 || status >= 500);
            log.warn('provider rejected request', {
              id,
              provider: p.id,
              model: x.model,
              status,
              ms: clock() - started,
              failover,
            });
            if (failover) continue;
            return errorResponse(last, dialect, retryAfter);
          }
          const headers: Record<string, string> = { 'x-gateway-model': x.id };
          if (p.type === 'opencode') headers['x-gateway-compatibility'] = 'text-approximate';
          if (chat.stream) {
            if (!response.body || !response.headers.get('content-type')?.includes('text/event-stream')) {
              await response.body?.cancel();
              throw upstream('Expected upstream SSE');
            }
            const upstreamBody = response.body;
            const stream = new TransformStream<Uint8Array, Uint8Array>(),
              writer = stream.writable.getWriter();
            const streamLease = release;
            release = undefined;
            streaming = true;
            const finish = () => {
              req.signal.removeEventListener('abort', abort);
              streamLease?.();
            };
            const stop = () => {
              cancel.abort();
              void writer.abort(signal.reason).catch(() => {});
            };
            signal.addEventListener('abort', stop, { once: true });
            if (signal.aborted) stop();
            void writer.closed.catch(() => cancel.abort());
            void (async () => {
              try {
                const usage = anthropic
                  ? await bridgeAnthropic(upstreamBody, chat.model, (s) =>
                      writer.write(new TextEncoder().encode(s)),
                    )
                  : await relayOpenAI(upstreamBody, (b) => writer.write(b));
                await writer.close();
                store.finish(p.id, 200, clock() - started, usage);
                log.debug('stream finished', { id, provider: p.id, ms: clock() - started });
              } catch {
                store.finish(p.id, 502, clock() - started);
                if (!signal.aborted) log.warn('upstream stream interrupted', { id, provider: p.id });
                if (anthropic && !signal.aborted) {
                  try {
                    await writer.write(
                      new TextEncoder().encode(
                        event('error', {
                          error: { type: 'api_error', message: 'Upstream stream interrupted' },
                        }),
                      ),
                    );
                    await writer.close();
                  } catch {}
                } else {
                  try {
                    await writer.abort();
                  } catch {}
                }
              } finally {
                signal.removeEventListener('abort', stop);
                finish();
              }
            })();
            return new Response(stream.readable, {
              headers: {
                ...headers,
                'content-type': 'text/event-stream',
                'cache-control': 'no-cache',
                'x-accel-buffering': 'no',
                ...(anthropic ? { 'x-gateway-usage': 'zero-if-unavailable' } : {}),
              },
            });
          }
          const data = validateCompletion(await readJSON(response));
          if (chat.response_format?.type === 'json_object' || chat.response_format?.type === 'json_schema') {
            try {
              const text = data.choices[0].message.content;
              if (typeof text !== 'string') throw Error('missing text');
              const value: unknown = JSON.parse(text);
              if (chat.response_format.type === 'json_object' && !record(value)) throw Error('not object');
            } catch {
              throw upstream('Provider returned invalid structured JSON');
            }
          }
          const output = anthropic ? anthropicOut(data, chat.model) : data;
          if (anthropic && !data.usage) headers['x-gateway-usage'] = 'unknown';
          store.finish(p.id, 200, clock() - started, data.usage);
          counted = true;
          return json(200, output, headers);
        } catch (e) {
          if (!counted) store.finish(p.id, e instanceof GatewayError ? e.status : 502, clock() - started);
          last = e instanceof GatewayError ? e : upstream('Provider connection failed');
          if (!cancel.signal.aborted)
            log.warn('provider attempt failed', {
              id,
              provider: p.id,
              status: last.status,
              error: last.message,
            });
          if (cancel.signal.aborted || budget.aborted) break;
          if (!p.free || [400, 401, 403, 404, 422].includes(last.status)) throw last;
        }
      }
      if (budget.aborted && !cancel.signal.aborted)
        throw fail(504, 'Gateway request deadline exceeded', 'upstream_error');
      return errorResponse(last, dialect, lastRetryAfter);
    } finally {
      if (!streaming) clean();
    }
  };
}
