import { Database } from 'bun:sqlite';
import { existsSync, mkdirSync, readFileSync } from 'node:fs';
import { dirname } from 'node:path';
import { z } from 'zod';
import {
  fail,
  loopback,
  type ProviderConfig,
  type PublicConfig,
  type RoutingRequest,
  type TokenUsage,
} from './contracts.ts';
export { fail, loopback } from './contracts.ts';

const count = z.number().int().min(0).max(Number.MAX_SAFE_INTEGER);
const rowSchema = z.object({
  attempts: count,
  success: count,
  failures: count,
  day: z.string(),
  daily: count,
  totalLatencyMs: count,
  promptTokens: count,
  completionTokens: count,
  measuredResponses: count,
  lastStatus: count.nullable().optional().default(null),
  cooldownUntil: count,
  minute: count.optional().default(0),
  minuteCount: count.optional().default(0),
});
type UsageRow = z.infer<typeof rowSchema>;
const empty = (): UsageRow => ({
  attempts: 0,
  success: 0,
  failures: 0,
  day: '',
  daily: 0,
  totalLatencyMs: 0,
  promptTokens: 0,
  completionTokens: 0,
  measuredResponses: 0,
  lastStatus: null,
  cooldownUntil: 0,
  minute: 0,
  minuteCount: 0,
});
const legacySchema = z.object({ version: z.literal(1), providers: z.record(z.string(), rowSchema) });
interface UsageOptions {
  path?: string;
  legacyPath?: string;
  clock?: () => number;
}
type Budget = Pick<ProviderConfig, 'id' | 'dailyLimit' | 'minuteLimit'>;
export class UsageStore {
  readonly clock: () => number;
  readonly rows = new Map<string, UsageRow>();
  readonly db: Database;
  metricsWriteFailed = false;
  constructor(ids: string[], { path, legacyPath, clock = Date.now }: UsageOptions = {}) {
    this.clock = clock;
    if (path) mkdirSync(dirname(path), { recursive: true });
    const alreadyExists = path ? existsSync(path) : false;
    if (!alreadyExists && legacyPath && existsSync(legacyPath)) {
      legacySchema.parse(JSON.parse(readFileSync(legacyPath, 'utf8')));
    }
    try {
      this.db = new Database(path ?? ':memory:', { create: true, strict: true });
    } catch (e) {
      throw Error('Usage state unreadable; refusing to reset quotas', { cause: e });
    }
    try {
      this.db.exec(
        'PRAGMA synchronous=FULL; CREATE TABLE IF NOT EXISTS usage (provider TEXT PRIMARY KEY, payload TEXT NOT NULL); CREATE TABLE IF NOT EXISTS metadata (key TEXT PRIMARY KEY, value TEXT NOT NULL);',
      );
      const imported = this.db
        .query<{ value: string }, [string]>('SELECT value FROM metadata WHERE key=?')
        .get('schema');
      if (!imported) {
        const data =
          legacyPath && existsSync(legacyPath)
            ? legacySchema.parse(JSON.parse(readFileSync(legacyPath, 'utf8'))).providers
            : {};
        this.db.transaction(() => {
          for (const [id, row] of Object.entries(data)) this.persist(id, row);
          this.db.query('INSERT INTO metadata(key,value) VALUES (?,?)').run('schema', '1');
        })();
      } else if (imported.value !== '1') throw Error('Unsupported usage database version');
      for (const row of this.db
        .query<{ provider: string; payload: string }, []>('SELECT provider,payload FROM usage')
        .all()) {
        const value = rowSchema.parse(JSON.parse(row.payload));
        if (ids.includes(row.provider)) this.rows.set(row.provider, value);
      }
      for (const id of ids) if (!this.rows.has(id)) this.rows.set(id, empty());
    } catch (e) {
      this.db.close();
      throw Error('Usage state unreadable; refusing to reset quotas', { cause: e });
    }
  }
  private persist(id: string, row: UsageRow) {
    this.db
      .query(
        'INSERT INTO usage(provider,payload) VALUES (?,?) ON CONFLICT(provider) DO UPDATE SET payload=excluded.payload',
      )
      .run(id, JSON.stringify(row));
  }
  close() {
    this.db.close();
  }
  row(id: string): UsageRow {
    const s = this.rows.get(id);
    if (!s) throw Error('Unknown usage provider');
    const now = this.clock(),
      today = new Date(now).toISOString().slice(0, 10),
      minute = Math.floor(now / 60000);
    if (s.day !== today) {
      s.day = today;
      s.daily = 0;
    }
    if (s.minute !== minute) {
      s.minute = minute;
      s.minuteCount = 0;
    }
    return s;
  }
  available(p: Budget) {
    const s = this.row(p.id);
    return (
      !(p.dailyLimit && s.daily >= p.dailyLimit) &&
      !(p.minuteLimit && s.minuteCount >= p.minuteLimit) &&
      s.cooldownUntil <= this.clock()
    );
  }
  reserve(p: Budget) {
    if (!this.available(p)) return false;
    const s = this.row(p.id);
    s.attempts++;
    s.daily++;
    s.minuteCount++;
    try {
      this.persist(p.id, s);
    } catch {
      s.attempts--;
      s.daily--;
      s.minuteCount--;
      throw fail(503, 'Usage state unavailable', 'upstream_error');
    }
    return true;
  }
  finish(id: string, status: number, latency: number, usage?: TokenUsage | null, retryAfter?: string | null) {
    const s = this.rows.get(id);
    if (!s) throw Error('Unknown usage provider');
    s.lastStatus = status;
    if (status === 200) {
      s.success++;
      const a = usage?.prompt_tokens,
        b = usage?.completion_tokens;
      if (
        typeof a === 'number' &&
        Number.isSafeInteger(a) &&
        a >= 0 &&
        typeof b === 'number' &&
        Number.isSafeInteger(b) &&
        b >= 0
      ) {
        s.promptTokens += a;
        s.completionTokens += b;
        s.measuredResponses++;
      }
    } else s.failures++;
    s.totalLatencyMs += Math.max(0, Math.round(latency));
    if (status === 429) {
      const seconds = retryAfter == null ? NaN : Number(retryAfter);
      const delay =
        retryAfter == null
          ? 5000
          : Number.isFinite(seconds)
            ? seconds * 1000
            : Date.parse(retryAfter) - this.clock();
      if (Number.isFinite(delay) && delay > 0)
        s.cooldownUntil = Math.max(s.cooldownUntil, this.clock() + Math.min(delay, 86400000));
    }
    try {
      this.persist(id, s);
    } catch {
      this.metricsWriteFailed = true;
    }
  }
  snapshot() {
    return [...this.rows.keys()].map((id) => ({ id, ...this.row(id) }));
  }
}
type Release = () => void;
type QueueEntry = { resolve: (lease: Release) => void; cleanup: () => void };
type QueueSettings = Pick<PublicConfig, 'maxConcurrent' | 'maxQueue' | 'queueTimeoutMs'>;
const integer = (v: number, min: number, max: number) => Number.isInteger(v) && v >= min && v <= max;
export class Scheduler {
  readonly limit: number;
  readonly maximum: number;
  readonly timeout: number;
  active = 0;
  private queue: QueueEntry[] = [];
  constructor({ maxConcurrent = 2, maxQueue = 12, queueTimeoutMs = 10000 }: QueueSettings = {}) {
    if (!integer(maxConcurrent, 1, 32) || !integer(maxQueue, 0, 256) || !integer(queueTimeoutMs, 100, 300000))
      throw Error('Invalid scheduler settings');
    this.limit = maxConcurrent;
    this.maximum = maxQueue;
    this.timeout = queueTimeoutMs;
  }
  acquire(signal?: AbortSignal): Promise<Release> {
    if (signal?.aborted) return Promise.reject(fail(499, 'Client cancelled'));
    if (this.active < this.limit && !this.queue.length) {
      this.active++;
      return Promise.resolve(this.lease());
    }
    if (this.queue.length >= this.maximum)
      return Promise.reject(fail(429, 'Gateway queue full', 'rate_limit_error'));
    return new Promise((resolve, reject) => {
      const remove = (error: Error) => {
        const i = this.queue.indexOf(item);
        if (i < 0) return;
        this.queue.splice(i, 1);
        item.cleanup();
        reject(error);
      };
      const onAbort = () => remove(fail(499, 'Client cancelled'));
      const timer = setTimeout(
        () => remove(fail(429, 'Gateway queue timeout', 'rate_limit_error')),
        this.timeout,
      );
      const item: QueueEntry = {
        resolve,
        cleanup: () => {
          clearTimeout(timer);
          signal?.removeEventListener('abort', onAbort);
        },
      };
      this.queue.push(item);
      signal?.addEventListener('abort', onAbort, { once: true });
      if (signal?.aborted) onAbort();
    });
  }
  private lease(): Release {
    let released = false;
    return () => {
      if (released) return;
      released = true;
      const next = this.queue.shift();
      if (next) {
        next.cleanup();
        next.resolve(this.lease());
      } else this.active--;
    };
  }
  snapshot() {
    return {
      active: this.active,
      queued: this.queue.length,
      maxConcurrent: this.limit,
      maxQueue: this.maximum,
    };
  }
}
export interface Candidate {
  id: string;
  model: string;
  p: ProviderConfig;
}
export function registry(config: Pick<PublicConfig, 'providers' | 'routes' | 'allowCloudFallback'>) {
  const models: Candidate[] = config.providers.flatMap((p) =>
    p.models.map((model) => ({ id: p.id + '/' + model, model, p })),
  );
  const ids = new Set<string>();
  for (const m of models) {
    if (ids.has(m.id)) throw Error('Duplicate model ID');
    ids.add(m.id);
  }
  const aliases = new Map<string, Candidate[]>();
  const free = models.filter((x) => x.p.free),
    local = free.filter((x) => x.p.localInference !== false && loopback(x.p.baseUrl));
  const routable = config.allowCloudFallback === true ? free : local;
  aliases.set('phaedra/free', routable);
  aliases.set('phaedra/local', local);
  const sort = (key: 'qualityRank' | 'latencyRank', dir = 1) =>
    [...routable].sort((a, b) => {
      const av = a.p[key],
        bv = b.p[key];
      if (av === undefined) return bv === undefined ? 0 : 1;
      if (bv === undefined) return -1;
      return dir * (av - bv);
    });
  aliases.set('phaedra/fast', sort('latencyRank'));
  aliases.set('phaedra/smart', sort('qualityRank', -1));
  aliases.set('phaedra/balanced', routable);
  aliases.set(
    'phaedra/structured',
    routable.filter((x) => x.p.capabilities?.jsonSchema === true),
  );
  for (const [name, list] of Object.entries(config.routes ?? {})) {
    if (
      !/^phaedra\/[a-z0-9_-]+$/.test(name) ||
      !Array.isArray(list) ||
      !list.length ||
      ['phaedra/free', 'phaedra/local'].includes(name)
    )
      throw Error('Invalid or protected route');
    const selected = list.map((id) => {
      const x = models.find((m) => m.id === id);
      if (!x) throw Error('Unknown route model: ' + id);
      if (!x.p.free) throw Error('Virtual routes cannot include paid models');
      if (config.allowCloudFallback !== true && !local.includes(x))
        throw Error('Cloud fallback requires explicit opt-in');
      return x;
    });
    if (new Set(list).size !== list.length) throw Error('Duplicate route model');
    aliases.set(name, selected);
  }
  return { models, aliases, ids: [...ids, ...[...aliases].filter(([, v]) => v.length).map(([k]) => k)] };
}
export function eligible(chat: RoutingRequest, candidates: Candidate[]) {
  return candidates.filter(({ p }) => {
    const cap = p.capabilities;
    if (!cap) return true;
    if (chat.stream && cap.streaming === false) return false;
    if (
      (chat.tools?.length || chat.messages.some((m) => m.role === 'tool' || m.tool_calls?.length)) &&
      cap.tools === false
    )
      return false;
    if (chat.response_format?.type === 'json_schema' && cap.jsonSchema === false) return false;
    if (chat.response_format?.type === 'json_object' && cap.jsonObject === false) return false;
    if (
      chat.messages.some((m) => Array.isArray(m.content) && m.content.some((x) => x.type !== 'text')) &&
      cap.multimodal === false
    )
      return false;
    if (cap.maxOutputTokens && (chat.max_tokens ?? chat.max_completion_tokens ?? 0) > cap.maxOutputTokens)
      return false;
    return true;
  });
}
