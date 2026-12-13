import { useState } from 'react';
import { Button, Empty, Icon, Panel, Search, Segments } from './components.tsx';
import { duration, integer, latency, recent, time, usageLabel } from './measure.ts';
import type { Context, Selection } from './views.tsx';
import type { ConsoleState } from './use-console.ts';

type Row = {
  id: number;
  model: string;
  at: number;
  ms?: number;
  status?: number;
  pending: boolean;
  dialect: 'openai' | 'anthropic';
  stream: boolean;
  selection: Selection;
  resolved?: string;
};
function rowsOf(s: ConsoleState, gateway: boolean): Row[] {
  return gateway
    ? (s.gateway?.activity.entries ?? []).map((e) => ({
        id: e.seq,
        model: e.model ?? 'Unresolved',
        at: e.at,
        ms: e.durationMs,
        status: e.status,
        pending: false,
        dialect: e.dialect,
        stream: e.stream,
        selection: { kind: 'event', id: e.seq, event: e },
      }))
    : s.runs.map((r) => ({
        id: r.id,
        model: r.request.model,
        resolved: r.resolvedModel,
        at: r.startedAt,
        ms: r.duration,
        status: r.status,
        pending: r.phase === 'running',
        dialect: 'openai',
        stream: false,
        selection: { kind: 'run', id: r.id },
      }));
}
function failed(r: Row) {
  return !r.pending && (!r.status || r.status >= 400);
}
function status(r: Row) {
  return r.pending ? 'Running' : r.status ? 'HTTP ' + r.status : 'Failed';
}
function Score({ row: r }: { row: Row }) {
  return (
    <span className={'status ' + (failed(r) ? 'negative' : r.pending ? 'warning' : 'positive')}>
      <i />
      {status(r)}
    </span>
  );
}
function activityHint(s: ConsoleState) {
  return s.fallback === 404
    ? 'This gateway version does not expose request metadata. Browser requests are still available.'
    : s.fallback === 413
      ? 'The workspace exceeded the gateway response limit. Only the legacy snapshots are available.'
      : 'To inspect requests from all clients, set captureRequestMetadata to true in gateway.json and restart. No prompts or answers are recorded in the gateway feed.';
}
function Stats({ rows }: { rows: Row[] }) {
  const times = rows.flatMap((r) => (r.ms === undefined ? [] : [r.ms])).sort((a, b) => a - b);
  const quantile = (p: number) => duration(times[Math.ceil(times.length * p) - 1]);
  return (
    <div className="chart-stats">
      <span>
        p50 <b>{quantile(0.5)}</b>
      </span>
      <span>
        p95 <b>{quantile(0.95)}</b>
      </span>
    </div>
  );
}

// Equally spaced, newest on the right. The horizontal dimension is response order, not elapsed time.
function Signals({ rows, inspect }: { rows: Row[]; inspect: Context['inspect'] }) {
  const [focus, setFocus] = useState<number | null>(null);
  const chosen = rows.find((r) => r.id === focus);
  const peak = Math.max(...rows.map((r) => r.ms ?? 0));
  const step = 10 ** Math.floor(Math.log10(peak || 1));
  const max = Math.max(2, Math.ceil(peak / step) * step);
  return (
    <div className="signals">
      <div className="signal-data">
        {chosen ? (
          <span>
            <code>{chosen.model}</code> · {status(chosen)} · {duration(chosen.ms)}
          </span>
        ) : (
          <span>
            {rows.length} request{rows.length === 1 ? '' : 's'} · newest on right
          </span>
        )}
        <Stats rows={rows} />
      </div>
      <div className="plot">
        <div className="scale">
          <span>{duration(max)}</span>
          <span>{duration(max / 2)}</span>
          <span>0</span>
        </div>
        <div className="pulses" role="group" aria-label="Request timings in sequence">
          {rows
            .slice()
            .reverse()
            .map((r) => {
              const desc = '#' + r.id + ' · ' + r.model + ' · ' + status(r) + ' · ' + duration(r.ms);
              const y = r.ms === undefined ? 0 : (100 * r.ms) / max;
              return (
                <button
                  key={r.id}
                  type="button"
                  title={desc}
                  aria-label={desc}
                  className={failed(r) ? 'failed' : ''}
                  onFocus={() => setFocus(r.id)}
                  onBlur={() => setFocus(null)}
                  onPointerEnter={() => setFocus(r.id)}
                  onPointerLeave={() => setFocus(null)}
                  onClick={() => inspect(r.selection)}
                >
                  <svg viewBox="0 0 10 100" preserveAspectRatio="none" aria-hidden="true">
                    <rect x="0" y={100 - y} width="10" height={y} rx="0.75" />
                    <path d={'M0 ' + (100 - y) + ' h10'} />
                  </svg>
                </button>
              );
            })}
        </div>
      </div>
      <div className="chart-note">
        <span>
          <i />
          Response
        </span>
        <span>
          <i />
          Error
        </span>
        <span>
          {rows.some((r) => r.stream) ? 'Streams measured to response start' : 'Duration in milliseconds'}
        </span>
      </div>
    </div>
  );
}
function Capacity({ name, used, max }: { name: string; used: number; max: number }) {
  return (
    <div className="capacity">
      <div>
        <span>{name}</span>
        <span>
          {max ? (
            <>
              <b>{used}</b> / {max}
            </>
          ) : (
            'Disabled'
          )}
        </span>
      </div>
      {max > 0 && <progress aria-label={name} value={used} max={max} />}
    </div>
  );
}
export function Operations({ state: s, inspect, go }: Context) {
  const m = s.metrics;
  if (!m || !s.catalog) return null;
  const gateway = !!s.gateway?.activity.enabled;
  const rows = rowsOf(s, gateway);
  const scope = gateway ? 'Gateway' : 'Browser';
  const sum = (k: 'attempts' | 'success' | 'failures' | 'daily' | 'promptTokens' | 'completionTokens') =>
    m.providers.reduce((n, p) => n + p[k], 0);
  const ok = sum('success'),
    errors = sum('failures'),
    total = ok + errors;
  const measured = m.providers.some((p) => !['Not reported', 'Unknown'].includes(usageLabel(p)));
  const scheduler = m.scheduler;
  const local = s.catalog.models.filter((m) => m.localInference).length;
  const providers = m.providers
    .slice()
    .sort((a, b) => b.attempts - a.attempts)
    .slice(0, 5);
  const oldest = rows.at(-1);
  return (
    <div className="operations">
      <div className="dispatch">
        <section className="chart-panel">
          <div className="panel-head">
            <h2>
              <Icon name="pulse" />
              Request timings
            </h2>
            <Button className="ghost trailing" icon="next" onClick={() => go('Traffic', scope)}>
              {scope} traffic
            </Button>
          </div>
          {rows.length ? (
            <Signals key={scope} rows={rows} inspect={inspect} />
          ) : (
            <Empty
              icon="pulse"
              title={
                gateway
                  ? 'Waiting for the first request'
                  : s.fallback
                    ? 'Gateway feed unavailable'
                    : 'Gateway capture is off'
              }
              text={
                gateway ? 'Send a request from a client, then refresh or follow updates.' : activityHint(s)
              }
              action={
                <Button
                  icon={gateway ? 'flask' : 'sliders'}
                  onClick={() => go(gateway ? 'Request Lab' : 'Settings')}
                >
                  {gateway ? 'Open Request Lab' : 'Inspect settings'}
                </Button>
              }
            />
          )}
        </section>
        <section className="scheduler">
          <div className="panel-head">
            <h2>
              <Icon name="activity" />
              Scheduler
            </h2>
            <span className="muted">
              {scheduler.active ? (scheduler.queued ? 'Queueing' : 'Active') : 'Idle'}
            </span>
          </div>
          <Capacity name="Active requests" used={scheduler.active} max={scheduler.maxConcurrent} />
          <Capacity name="Queued requests" used={scheduler.queued} max={scheduler.maxQueue} />
          <button type="button" className="route-cta" onClick={() => go('Routing')}>
            <Icon name="route" />
            <div>
              <strong>
                {s.catalog.models.length} models · {s.catalog.routes.length} routes
              </strong>
              <small>
                {local} local · {s.catalog.models.length - local} cloud or relay
              </small>
            </div>
            <Icon name="arrow" />
          </button>
        </section>
      </div>
      <div className="inspect-grid">
        <section>
          <div className="panel-head">
            <h2>
              <Icon name="providers" />
              Provider ledger
            </h2>
            <Button className="ghost trailing" icon="next" onClick={() => go('Providers')}>
              All providers ({m.providers.length})
            </Button>
          </div>
          <div className="metrics">
            <div>
              <span>Attempts</span>
              <b>{integer(sum('attempts'))}</b>
              <small>{integer(sum('daily'))} today · UTC</small>
            </div>
            <div>
              <span>Success rate</span>
              <b>{total ? ((100 * ok) / total).toFixed(1) + '%' : '–'}</b>
              <small>{integer(ok)} successful</small>
            </div>
            <div>
              <span>Failures</span>
              <b>{integer(errors)}</b>
              <small>{integer(total)} completed</small>
            </div>
            <div>
              <span>Reported tokens</span>
              <b>{measured ? integer(sum('promptTokens') + sum('completionTokens')) : '–'}</b>
              <small>
                {measured
                  ? integer(sum('promptTokens')) + ' in · ' + integer(sum('completionTokens')) + ' out'
                  : 'No usage data'}
              </small>
            </div>
          </div>
          {providers.length ? (
            <table className="data-table compact">
              <thead>
                <tr>
                  <th>Provider</th>
                  <th>Attempts</th>
                  <th>Avg. latency</th>
                  <th>Last result</th>
                </tr>
              </thead>
              <tbody>
                {providers.map((p) => {
                  const last = recent(p, s.gateway?.observedAt ?? s.updated ?? 0);
                  return (
                    <tr key={p.id}>
                      <td>
                        <button className="entry" onClick={() => inspect({ kind: 'provider', id: p.id })}>
                          <Icon
                            name={
                              s.catalog?.models.find((m) => m.provider === p.id)?.localInference
                                ? 'local'
                                : 'cloud'
                            }
                          />
                          {p.id}
                        </button>
                      </td>
                      <td data-label="Attempts">{integer(p.attempts)}</td>
                      <td data-label="Avg. latency">{latency(p)}</td>
                      <td data-label="Last result">
                        <span className={'status ' + last.tone}>
                          <i />
                          {last.label}
                        </span>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          ) : (
            <Empty title="No configured providers" />
          )}
        </section>
        <section className="latest">
          <div className="panel-head">
            <h2>
              <Icon name="clock" />
              Latest requests
            </h2>
            <Button className="ghost trailing" icon="next" onClick={() => go('Traffic', scope)}>
              {scope} ({rows.length})
            </Button>
          </div>
          {oldest ? (
            <div className="rows">
              {rows.slice(0, 5).map((r) => (
                <button className="latest-row" key={r.id} onClick={() => inspect(r.selection)}>
                  <Score row={r} />
                  <span>
                    <code>{r.model}</code>
                    <small>
                      {time(r.at)} · {r.dialect === 'openai' ? 'OpenAI' : 'Anthropic'}
                      {r.stream ? ' · stream' : ''}
                    </small>
                  </span>
                  <span>{duration(r.ms)}</span>
                  <Icon name="arrow" />
                </button>
              ))}
            </div>
          ) : (
            <Empty
              title={gateway ? 'No captured traffic' : 'No requests in this tab'}
              text={
                gateway
                  ? 'Only authenticated inference traffic appears here.'
                  : 'Run a test from Request Lab to see it here.'
              }
            />
          )}
        </section>
      </div>
    </div>
  );
}

export function Traffic({ state: s, inspect, target, go }: Context) {
  const [scope, setScope] = useState<'Gateway' | 'Browser'>(target === 'Browser' ? 'Browser' : 'Gateway');
  const [filter, change] = useState<'All' | 'Success' | 'Errors'>('All');
  const [dialect, protocol] = useState('all');
  const [q, search] = useState(target?.endsWith('/') ? target : '');
  const isGateway = scope === 'Gateway';
  const source = rowsOf(s, isGateway);
  const rows = source.filter(
    (r) =>
      (filter === 'All' || (filter === 'Errors' ? failed(r) : !failed(r) && !r.pending)) &&
      (dialect === 'all' || r.dialect === dialect || (dialect === 'stream' && r.stream)) &&
      [r.model, r.resolved, r.status, '#' + r.id].join(' ').toLowerCase().includes(q.trim().toLowerCase()),
  );
  const activity = s.gateway?.activity;
  const enabled = !isGateway || activity?.enabled;
  return (
    <div className="traffic">
      <div className="toolbar">
        <Segments
          name="Traffic source"
          options={['Gateway', 'Browser']}
          value={scope}
          update={(v) => {
            setScope(v);
            protocol('all');
            search('');
            change('All');
          }}
        />
        {enabled && (
          <>
            <Search name="Filter ID, model or status" value={q} update={search} />
            {isGateway && (
              <select value={dialect} onChange={(e) => protocol(e.target.value)} aria-label="Protocol">
                <option value="all">All protocols</option>
                <option value="openai">OpenAI</option>
                <option value="anthropic">Anthropic</option>
                <option value="stream">Streams only</option>
              </select>
            )}
            <Segments
              name="Request status"
              options={['All', 'Success', 'Errors']}
              value={filter}
              update={change}
            />
          </>
        )}
      </div>
      {!enabled ? (
        <Empty
          title={s.fallback ? 'Gateway feed unavailable' : 'Gateway capture is off'}
          text={activityHint(s)}
          action={
            <div className="actions">
              <Button icon="clock" onClick={() => setScope('Browser')}>
                Browser history
              </Button>
              {!s.fallback && (
                <Button icon="sliders" onClick={() => go('Settings')}>
                  Inspect settings
                </Button>
              )}
            </div>
          }
        />
      ) : (
        <>
          <p className="traffic-source inline-note">
            <Icon name="lock" />
            {isGateway
              ? 'Last ' +
                activity?.capacity +
                ' authenticated requests in gateway memory, including Request Lab. No prompts or outputs. Streams stop timing at response start.'
              : 'Last 20 Request Lab runs in this tab only. Disconnecting or reloading clears prompts and responses.'}
          </p>
          <Panel
            icon="pulse"
            title={isGateway ? 'Gateway requests' : 'Browser requests'}
            action={
              <span className="muted">
                {rows.length} of {source.length}
              </span>
            }
          >
            {rows.length ? (
              <>
                <Signals rows={rows} inspect={inspect} />
                <table className="data-table calls">
                  <thead>
                    <tr>
                      {[
                        'Sequence',
                        'Time',
                        'Protocol',
                        isGateway ? 'Resolved model' : 'Requested model',
                        'Status',
                        'Duration',
                        'Inspect',
                      ].map((h) => (
                        <th key={h}>{h}</th>
                      ))}
                    </tr>
                  </thead>
                  <tbody>
                    {rows.map((r) => (
                      <tr key={r.id}>
                        <td>
                          <button className="entry mono" onClick={() => inspect(r.selection)}>
                            #{r.id}
                          </button>
                        </td>
                        <td data-label="Time" title={new Date(r.at).toLocaleString()}>
                          {time(r.at)}
                        </td>
                        <td data-label="Protocol">
                          {r.dialect === 'openai' ? 'OpenAI' : 'Anthropic'}
                          {r.stream ? ' · SSE' : ''}
                        </td>
                        <td data-label="Model">
                          <code>{r.model}</code>
                        </td>
                        <td data-label="Status">
                          <Score row={r} />
                        </td>
                        <td data-label="Duration">{duration(r.ms)}</td>
                        <td>
                          <Button
                            className="ghost"
                            icon="arrow"
                            aria-label={'Inspect request ' + r.id}
                            onClick={() => inspect(r.selection)}
                          />
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </>
            ) : (
              <Empty
                title={source.length ? 'No matching requests' : 'No requests yet'}
                action={
                  source.length ? (
                    <Button
                      onClick={() => {
                        change('All');
                        search('');
                        protocol('all');
                      }}
                    >
                      Clear filters
                    </Button>
                  ) : (
                    <Button icon="flask" onClick={() => go('Request Lab')}>
                      Open Request Lab
                    </Button>
                  )
                }
              />
            )}
          </Panel>
        </>
      )}
    </div>
  );
}
