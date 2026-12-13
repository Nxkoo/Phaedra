import { Hono } from 'hono';
import type { AppEnv, GatewayContext } from '../context.ts';
import { createCompletion } from '../completion.ts';
import { json } from '../respond.ts';

/** The OpenAI- and Anthropic-compatible inference surface under `/v1`. */
export function inferenceRoutes(gw: GatewayContext) {
  const completion = createCompletion(gw);
  return new Hono<AppEnv>()
    .get('/models', () =>
      json(200, {
        object: 'list',
        data: gw.ids.map((id) => ({ id, object: 'model', created: 0, owned_by: 'phaedra' })),
      }),
    )
    .post('/chat/completions', gw.activity.capture('openai'), (ctx) =>
      completion(ctx.req.raw, 'openai', ctx.get('requestId')),
    )
    .post('/messages', gw.activity.capture('anthropic'), (ctx) =>
      completion(ctx.req.raw, 'anthropic', ctx.get('requestId')),
    );
}
