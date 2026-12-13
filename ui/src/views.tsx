import { useState } from 'react';
import { Button, CopyButton, Empty, Icon, Panel, Search, Segments } from './components.tsx';
import type { ConsoleState } from './use-console.ts';
import type { Catalog, Event } from './api.ts';
import { integer, latency, limits, recent, usageLabel, type Provider } from './measure.ts';

export type Page = 'Operations' | 'Routing' | 'Providers' | 'Traffic' | 'Request Lab' | 'Settings';
export type Selection =
  | { kind: 'provider' | 'model'; id: string }
  | { kind: 'run'; id: number }
  | { kind: 'event'; id: number; event: Event };
export type Context = {
  state: ConsoleState;
  inspect: (selection: Selection) => void;
  go: (page: Page, target?: string) => void;
  target?: string;
  tryModel: (id: string) => void;
};
type Model = Catalog['models'][number];
const features = {
  streaming: 'Stream',
  tools: 'Tools',
  jsonSchema: 'Schema',
  jsonObject: 'JSON',
  multimodal: 'Vision',
};
type Feature = keyof typeof features;
const ids = Object.keys(features) as Feature[];
function Glyph({ value }: { value: unknown }) {
  const accessible = value === true ? 'Declared' : value === false ? 'Unsupported' : 'Unknown';
  return (
    <span
      title={accessible}
      className={'glyph ' + (value === true ? 'positive' : value === false ? 'negative' : 'muted')}
    >
      <span aria-hidden="true">{value === true ? '✓' : value === false ? '×' : '–'}</span>
      <span className="sr-only">{accessible}</span>
    </span>
  );
}
function pageSlice<T>(all: T[], requested: number, size: number) {
  const last = Math.max(0, Math.ceil(all.length / size) - 1);
  const page = Math.min(requested, last);
  return { rows: all.slice(page * size, (page + 1) * size), page, last };
}
export function Routing({ state: s, inspect, target, tryModel }: Context) {
  const [query, search] = useState('');
  const [routeId, select] = useState(target ?? '');
  const [location, locate] = useState<'All' | 'Local' | 'Cloud'>('All');
  const [required, require] = useState<Feature[]>([]);
  const [index, paginate] = useState(0);
  if (!s.catalog) return null;
  const { models, routes } = s.catalog;
  const lookup = new Map(models.map((m) => [m.id, m]));
  const route = routes.find((r) => r.id === routeId);
  const pool = route ? route.candidates.map((id) => lookup.get(id)).filter((m): m is Model => !!m) : models;
  const matched = pool.filter(
    (m) =>
      (location === 'All' || m.localInference === (location === 'Local')) &&
      m.id.toLowerCase().includes(query.trim().toLowerCase()) &&
      required.every((k) => m.capabilities[k] === true),
  );
  const { rows, page, last } = pageSlice(matched, index, 50);
  function reset() {
    locate('All');
    search('');
    require([]);
    paginate(0);
  }
  return (
    <div className="directory">
      <section className="route-picker">
        <div className="panel-head">
          <h2>
            <Icon name="route" />
            Virtual routes
          </h2>
          <span className="muted">{routes.length}</span>
        </div>
        <div className="paths">
          <button
            className="path"
            aria-pressed={!routeId}
            onClick={() => {
              select('');
              reset();
            }}
          >
            <Icon name="models" />
            <span>All models</span>
            <span>{models.length}</span>
          </button>
          {routes.map((r) => (
            <button
              key={r.id}
              className="path"
              aria-label={r.id}
              aria-pressed={routeId === r.id}
              onClick={() => {
                select(r.id);
                reset();
              }}
            >
              <Icon name="route" />
              <code>{r.id}</code>
              <span>{r.candidates.length}</span>
            </button>
          ))}
        </div>
        {!routes.length && (
          <p className="panel-note">No routes. Virtual routing requires eligible models declared free.</p>
        )}
        <div className="route-policy">
          <h3>Fallback policy</h3>
          <p>
            <Icon name={s.config?.allowCloudFallback === true ? 'cloud' : 'lock'} />
            {s.config?.allowCloudFallback === true ? 'Cloud fallback allowed' : 'Local candidates only'}
          </p>
          <p>Virtual routes exclude paid models. Direct calls use the selected model.</p>
        </div>
      </section>
      <section className="catalog">
        <div className="catalog-title">
          <div>
            <h2>{route ? <code>{route.id}</code> : 'Model catalog'}</h2>
            <p>
              {route ? 'Candidate order, before request checks' : 'Exact model IDs and declared capabilities'}
            </p>
          </div>
          {route && (
            <div className="actions">
              <CopyButton value={route.id} label="Copy route" />
              <Button primary icon="flask" onClick={() => tryModel(route.id)}>
                Test route
              </Button>
            </div>
          )}
        </div>
        {routeId && !route && (
          <p className="alert">This route is no longer in the snapshot. Showing all models.</p>
        )}
        <div className="toolbar">
          <Search
            name="Search models"
            value={query}
            update={(q) => {
              search(q);
              paginate(0);
            }}
          />
          <Segments
            name="Model location"
            options={['All', 'Local', 'Cloud']}
            value={location}
            update={(v) => {
              locate(v);
              paginate(0);
            }}
          />
        </div>
        <div className="features" role="group" aria-label="Required declarations">
          <span>Requires</span>
          {ids.map((k) => (
            <button
              key={k}
              aria-pressed={required.includes(k)}
              onClick={() => {
                require(required.includes(k) ? required.filter((v) => v !== k) : [...required, k]);
                paginate(0);
              }}
            >
              {features[k]}
            </button>
          ))}
          <span>
            {matched.length} / {pool.length}
          </span>
        </div>
        {rows.length ? (
          <table className="data-table matrix">
            <thead>
              <tr>
                <th>{route ? 'Order · ' : ''}Model ID</th>
                <th>Policy</th>
                {ids.map((k) => (
                  <th key={k}>{features[k]}</th>
                ))}
                <th>Max out</th>
                <th>
                  <span className="sr-only">Test</span>
                </th>
              </tr>
            </thead>
            <tbody>
              {rows.map((m) => (
                <tr key={m.id}>
                  <td>
                    <div className="path-id">
                      {route && <span className="rank">{route.candidates.indexOf(m.id) + 1}</span>}
                      <div>
                        <button className="entry mono" onClick={() => inspect({ kind: 'model', id: m.id })}>
                          {m.id}
                        </button>
                        <small>
                          {m.localInference ? 'Local' : 'Cloud / relay'} · {m.type}
                        </small>
                      </div>
                    </div>
                  </td>
                  <td data-label="Policy">{m.free ? 'Declared free' : 'Paid'}</td>
                  {ids.map((k) => (
                    <td key={k} data-label={features[k]}>
                      <Glyph value={m.capabilities[k]} />
                    </td>
                  ))}
                  <td data-label="Max out">
                    {typeof m.capabilities.maxOutputTokens === 'number'
                      ? integer(m.capabilities.maxOutputTokens)
                      : '–'}
                  </td>
                  <td>
                    <Button icon="flask" className="ghost" onClick={() => tryModel(m.id)}>
                      Try
                    </Button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        ) : (
          <Empty
            title={pool.length ? 'No matching models' : 'No configured models'}
            icon="models"
            action={pool.length ? <Button onClick={reset}>Clear filters</Button> : undefined}
          />
        )}
        {last > 0 && (
          <div className="pager">
            <Button disabled={!page} onClick={() => paginate(page - 1)}>
              Previous
            </Button>
            {page + 1} of {last + 1}
            <Button disabled={page === last} onClick={() => paginate(page + 1)}>
              Next
            </Button>
          </div>
        )}
        <p className="panel-note">
          ✓ Declared support · × Unsupported · – Unknown. Filters require explicit support. Actual routing
          also checks availability and limits.
        </p>
      </section>
    </div>
  );
}
export function Budget({ used, max }: { used?: number; max?: number }) {
  return (
    <div className="budget">
      <span>
        {used !== undefined ? integer(used) : '–'}
        {max !== undefined ? ' / ' + integer(max) : ''}
      </span>
      {max && used !== undefined ? <progress aria-label="Quota consumed" max={max} value={used} /> : null}
    </div>
  );
}
export function Providers({ state: s, inspect, go }: Context) {
  const [q, setQ] = useState('');
  const [filter, change] = useState<'All' | 'Attention' | 'No result'>('All');
  const [sort, order] = useState('configured');
  const ps = s.metrics?.providers ?? [];
  const attention = (p: Provider) =>
    p.cooldownUntil > (s.gateway?.observedAt ?? s.updated ?? 0) || (p.lastStatus ?? 0) >= 400;
  const displayed = ps.filter(
    (p) =>
      p.id.toLowerCase().includes(q.trim().toLowerCase()) &&
      (filter === 'All' || (filter === 'Attention' ? attention(p) : p.lastStatus === null)),
  );
  const mean = (p: Provider) => p.totalLatencyMs / (p.success + p.failures || 1);
  if (sort !== 'configured')
    displayed.sort((a, b) =>
      sort === 'attempts'
        ? b.attempts - a.attempts
        : sort === 'failures'
          ? b.failures - a.failures
          : mean(b) - mean(a),
    );
  return (
    <div className="provider-work">
      <div className="toolbar">
        <Search name="Search providers" value={q} update={setQ} />
        <Segments
          name="Provider state"
          options={['All', 'Attention', 'No result']}
          value={filter}
          update={change}
        />
        <select aria-label="Sort by" value={sort} onChange={(e) => order(e.target.value)}>
          <option value="configured">Configured order</option>
          <option value="attempts">Most attempts</option>
          <option value="failures">Most failures</option>
          <option value="latency">Highest latency</option>
        </select>
      </div>
      <Panel
        title="Provider ledger"
        icon="providers"
        action={
          <span className="muted">
            {displayed.length} of {ps.length}
          </span>
        }
      >
        {displayed.length ? (
          <table className="data-table ledger">
            <thead>
              <tr>
                {[
                  'Provider',
                  'Last result',
                  'Attempts',
                  'Success',
                  'Failures',
                  'Avg. latency',
                  'Tokens',
                  'Minute',
                  'Day (UTC)',
                ].map((h) => (
                  <th key={h}>{h}</th>
                ))}
                <th>
                  <span className="sr-only">Traffic</span>
                </th>
              </tr>
            </thead>
            <tbody>
              {displayed.map((p) => {
                const status = recent(p, s.gateway?.observedAt ?? s.updated ?? 0);
                const policy = limits(s.config, p.id);
                const models = s.catalog?.models.filter((m) => m.provider === p.id) ?? [];
                return (
                  <tr key={p.id}>
                    <td>
                      <button className="entry" onClick={() => inspect({ kind: 'provider', id: p.id })}>
                        {p.id}
                      </button>
                      <small>
                        {models[0] ? (models[0].localInference ? 'Local' : 'Cloud / relay') : 'Unknown'} ·{' '}
                        {p.free ? 'Declared free' : 'Paid'} · {models.length} model
                        {models.length !== 1 ? 's' : ''}
                      </small>
                    </td>
                    <td data-label="Last result">
                      <span className={'status ' + status.tone}>
                        <i />
                        {status.label}
                      </span>
                    </td>
                    <td data-label="Attempts">{integer(p.attempts)}</td>
                    <td data-label="Success">{integer(p.success)}</td>
                    <td className={p.failures ? 'negative' : ''} data-label="Failures">
                      {integer(p.failures)}
                    </td>
                    <td data-label="Avg. latency">{latency(p)}</td>
                    <td data-label="Tokens">{usageLabel(p)}</td>
                    <td data-label="Minute">
                      <Budget used={p.minuteCount} max={policy.minute} />
                    </td>
                    <td data-label="Day (UTC)">
                      <Budget used={p.daily} max={policy.day} />
                    </td>
                    <td>
                      <Button
                        className="ghost"
                        icon="pulse"
                        title={'Inspect traffic for ' + p.id}
                        aria-label={'Inspect traffic for ' + p.id}
                        onClick={() => go('Traffic', p.id + '/')}
                      />
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        ) : (
          <Empty
            title={ps.length ? 'No matching providers' : 'No providers configured'}
            action={
              ps.length ? (
                <Button
                  onClick={() => {
                    change('All');
                    setQ('');
                  }}
                >
                  Clear filters
                </Button>
              ) : undefined
            }
          />
        )}
        <p className="panel-note">
          Select a provider for IDs, cooldown and usage. Attention includes active cooldowns and the last HTTP
          error, not a health probe.
        </p>
      </Panel>
      <div className="hints">
        <div>
          <Icon name="meter" />
          <div>
            <h3>Attempt limits</h3>
            <p>
              Local reservations count toward quotas before the provider responds. Daily limits reset at UTC
              midnight.
            </p>
          </div>
        </div>
        <div>
          <Icon name="clock" />
          <div>
            <h3>Completed outcomes</h3>
            <p>
              Average latency uses successful and failed attempts. Ongoing work is excluded from the
              denominator.
            </p>
          </div>
        </div>
        <div>
          <Icon name="info" />
          <div>
            <h3>Reported usage</h3>
            <p>
              Token totals can be partial. Missing usage is not zero, and no counter is an upstream balance.
            </p>
          </div>
        </div>
      </div>
    </div>
  );
}
