import type { FetchLike, GatewayConfig } from '../contracts.ts';
import type { Logger } from '../logger.ts';
import type { Candidate, Scheduler, UsageStore } from '../runtime.ts';
import type { HttpMetrics } from './metrics.ts';
import type { RequestActivity } from './activity.ts';

/** Hono environment shared by the app and its route modules. */
export type AppEnv = { Variables: { requestId: string } };

/** Everything a route module needs, built once per gateway instance in `createGateway`. */
export interface GatewayContext {
  config: GatewayConfig;
  models: Candidate[];
  aliases: Map<string, Candidate[]>;
  ids: string[];
  store: UsageStore;
  scheduler: Scheduler;
  fetcher: FetchLike;
  clock: () => number;
  startedAt: number;
  activity: RequestActivity;
  dashboardRoot: string;
  log: Logger;
  metrics: HttpMetrics;
}
