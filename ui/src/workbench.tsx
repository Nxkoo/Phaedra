import { useState } from 'react';
import {
  Button,
  CodeTabs,
  CopyButton,
  Detail,
  Empty,
  Icon,
  Segments,
  Inspector,
  Panel,
  RunStatus,
} from './components.tsx';
import { duration, integer, latency, limits, recent, responseText, time, usageLabel } from './measure.ts';
import type { ConsoleState, Run } from './use-console.ts';
import type { Context, Selection } from './views.tsx';

function RunDetails({ run }: { run: Run }) {
  return (
    <dl className="details">
      <Detail label="Duration">{duration(run.duration)}</Detail>
      <Detail label="HTTP status">{run.status ?? '—'}</Detail>
      <Detail label="Resolved model">{run.resolvedModel ?? '—'}</Detail>
      <Detail label="Upstream model">{run.upstreamModel ?? '—'}</Detail>
      <Detail label="Compatibility">{run.compatibility ?? '—'}</Detail>
      <Detail label="Finish reason">{run.finishReason ?? '—'}</Detail>
    </dl>
  );
}

export function Lab({ state, inspect, go }: Context) {
  const [tab, selectTab] = useState<'Output' | 'Code' | 'Usage'>('Output');
  const [pin, setPin] = useState<number | null>(null);
  const first = state.runs[0];
  const previous = state.runs.find((r) => r.id === pin && r !== first);
  const models = state.catalog?.models ?? [];
  const model = models.find((m) => m.id === state.model);
  const route = state.catalog?.routes.find((r) => r.id === state.model);
  const validModel = !!model || !!route;
  const target = model
    ? (model.localInference ? 'Local' : 'Cloud / relay') + (model.free ? ' · Declared free' : ' · Paid')
    : route
      ? 'Virtual route · ' + route.candidates.length + ' candidates'
      : 'Choose a model or a virtual route.';
  const supportedHint = model?.type === 'opencode' && !limits(state.config, model.provider).approximate;
  return (
    <>
      <div className="lab">
        <Panel
          title="Compose"
          icon="playground"
          action={<code className="muted small">POST /v1/chat/completions</code>}
        >
          <div className="form">
            <div className="inputs">
              <label>
                Model
                <select
                  className="field"
                  value={state.model}
                  onChange={(e) => state.chooseModel(e.target.value)}
                  disabled={state.busy}
                >
                  <option value="">Select a model</option>
                  {models.map((m) => (
                    <option key={m.id} value={m.id}>
                      {m.id}
                      {m.free ? '' : ' (paid)'}
                    </option>
                  ))}
                  {state.catalog?.routes.map((r) => (
                    <option key={r.id} value={r.id}>
                      {r.id} (route)
                    </option>
                  ))}
                </select>
              </label>
              <label>
                Max output tokens
                <input
                  className="field"
                  type="number"
                  min={1}
                  max={131072}
                  step={1}
                  value={state.maxTokens}
                  onChange={(e) => state.changeMaxTokens(e.target.value)}
                  aria-invalid={!state.validTokenLimit}
                  disabled={state.busy}
                />
              </label>
            </div>
            <p className={'model-hint ' + (model && !model.free ? 'warning' : '')}>{target}</p>
            {!state.validTokenLimit && (
              <p role="alert" className="alert">
                Use a whole number between 1 and 131,072.
              </p>
            )}
            {supportedHint && (
              <p className="alert">
                OpenCode V2 is a text approximation and may reject this request. Its output limit requires
                approximate mode.
              </p>
            )}
            <label>
              Prompt
              <textarea
                className="field prompt"
                rows={8}
                maxLength={16000}
                value={state.prompt}
                onChange={(e) => state.changePrompt(e.target.value)}
                disabled={state.busy}
              />
            </label>
            {model &&
              typeof model.capabilities.maxOutputTokens === 'number' &&
              Number(state.maxTokens) > model.capabilities.maxOutputTokens && (
                <p className="alert">
                  This exceeds the declared output limit of {integer(model.capabilities.maxOutputTokens)}.
                </p>
              )}
            <label className="consent">
              <input
                type="checkbox"
                checked={state.consent}
                onChange={(e) => state.setConsent(e.target.checked)}
                disabled={state.busy}
              />
              <span>Authorize one request, including provider costs and data transfer.</span>
            </label>
            <Button
              icon="playground"
              primary
              disabled={
                !validModel || !state.prompt.trim() || !state.validTokenLimit || !state.consent || state.busy
              }
              onClick={() => void state.benchmark()}
            >
              {state.busy ? 'Running request…' : 'Run inference'}
            </Button>
          </div>
        </Panel>

        <Panel title="Result" icon="terminal" className="result" action={first && <RunStatus run={first} />}>
          <div className="tabs">
            <Segments
              name="Result view"
              options={['Output', 'Code', 'Usage']}
              value={tab}
              update={selectTab}
            />
            {first && <span>Run #{first.id}</span>}
          </div>
          {first ? (
            <div className="response">
              {tab === 'Output' ? (
                <pre aria-live="polite" className={'output ' + (first.phase === 'error' ? 'negative' : '')}>
                  {responseText(first)}
                </pre>
              ) : tab === 'Code' ? (
                <CodeTabs request={first.request} />
              ) : (
                <pre className="output">{JSON.stringify(first.usage ?? 'Usage not reported.', null, 2)}</pre>
              )}
              <RunDetails run={first} />
              <div className="actions">
                <Button onClick={() => inspect({ kind: 'run', id: first.id })} icon="search">
                  Inspect request
                </Button>
                {first.answer && <CopyButton value={first.answer} label="Copy output" />}
              </div>
            </div>
          ) : (
            <Empty
              icon="terminal"
              title="Ready for a request"
              text="Choose a model and authorize a single nonstreaming call. Its response and code samples appear here."
            />
          )}
        </Panel>
      </div>
      <Panel
        title="Compare runs"
        icon="clock"
        className="compare"
        action={
          <Button icon="next" className="ghost trailing" onClick={() => go('Traffic', 'Browser')}>
            Browser history ({state.runs.length}/20)
          </Button>
        }
      >
        {state.runs.length ? (
          <div className="comparisons">
            <div className="run-choices">
              {state.runs.map((r, i) => (
                <button
                  key={r.id}
                  type="button"
                  aria-pressed={previous === r}
                  disabled={!i}
                  onClick={() => setPin(r === previous ? null : r.id)}
                >
                  <code>
                    #{r.id} {r.request.model}
                  </code>
                  <span>{time(r.startedAt)}</span>
                  <RunStatus run={r} />
                  <span>{duration(r.duration)}</span>
                </button>
              ))}
            </div>
            {previous && first ? (
              <div className="contrast">
                <div className="panel-head">
                  <h3>
                    #{previous.id} compared with #{first.id}
                  </h3>
                  <Button
                    className="ghost"
                    aria-label="Clear comparison"
                    icon="close"
                    onClick={() => setPin(null)}
                  />
                </div>
                <div>
                  {[previous, first].map((r) => (
                    <div key={r.id}>
                      <button className="entry mono" onClick={() => inspect({ kind: 'run', id: r.id })}>
                        #{r.id} · {r.request.model}
                      </button>
                      <p>
                        {duration(r.duration)} · {r.finishReason ?? r.phase}
                      </p>
                      <pre>{responseText(r)}</pre>
                    </div>
                  ))}
                </div>
              </div>
            ) : (
              <Empty
                title="Choose an earlier run"
                text="Compare its output and duration with your most recent request. No requests are replayed."
                icon="clock"
              />
            )}
          </div>
        ) : (
          <Empty
            title="No requests in this tab"
            text="Your last 20 runs stay in memory here until you disconnect or reload."
          />
        )}
      </Panel>
    </>
  );
}
function changes(source: unknown, draft: string) {
  try {
    const parsed = JSON.parse(draft);
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return null;
    const original = source && typeof source === 'object' ? (source as Record<string, unknown>) : {};
    const keys = new Set([...Object.keys(original), ...Object.keys(parsed)]);
    return [...keys]
      .filter((k) => JSON.stringify(original[k]) !== JSON.stringify(parsed[k]))
      .map((k) => ({
        name: k,
        kind: !Object.hasOwn(original, k) ? 'Added' : !Object.hasOwn(parsed, k) ? 'Removed' : 'Edited',
      }));
  } catch {
    return null;
  }
}
export function Settings({ state: s }: { state: ConsoleState }) {
  const [tab, select] = useState<'Draft' | 'Running' | 'Export'>('Draft');
  const diff = changes(s.config, s.draft);
  const json = tab === 'Running' ? s.config : s.validated;
  function prepareCapture() {
    if (!diff) return;
    s.editDraft(
      JSON.stringify(
        { ...JSON.parse(s.draft), captureRequestMetadata: !s.gateway?.activity.enabled },
        null,
        2,
      ),
    );
    select('Draft');
  }
  return (
    <div className="settings">
      <Panel
        icon="config"
        title="gateway.json"
        className="editor-panel"
        action={
          <Segments
            name="Configuration view"
            options={['Draft', 'Running', 'Export']}
            value={tab}
            update={select}
          />
        }
      >
        {tab === 'Draft' ? (
          <textarea
            aria-label="Configuration JSON"
            className="editor"
            spellCheck={false}
            autoComplete="off"
            value={s.draft}
            onChange={(e) => s.editDraft(e.target.value)}
          />
        ) : json ? (
          <pre className="editor">{JSON.stringify(json, null, 2)}</pre>
        ) : (
          <Empty title="No export yet" text="Validate the current draft to review its sanitized JSON." />
        )}
        <div className="editor-foot">
          <span>
            {tab === 'Draft'
              ? integer(s.draft.split('\n').length) + ' lines'
              : tab === 'Running'
                ? 'Running settings · read only'
                : 'Sanitized JSON · read only'}
          </span>
          <Button
            icon="refresh"
            onClick={() => {
              s.loadDraft();
              select('Draft');
            }}
          >
            Load current
          </Button>
        </div>
      </Panel>
      <div className="workflow">
        <section>
          <h2>Review draft</h2>
          {diff === null ? (
            <p role="alert" className="negative">
              Expected a valid JSON object.
            </p>
          ) : diff.length ? (
            <div className="changes">
              {diff.map(({ name, kind }) => (
                <div key={name}>
                  <code>{name}</code>
                  <span>{kind}</span>
                </div>
              ))}
            </div>
          ) : (
            <p>No changes from the running configuration.</p>
          )}
          <div role="status" className={'validation ' + (s.validated ? 'positive' : '')}>
            <Icon name={s.validated ? 'check' : 'info'} />
            {s.validation}
          </div>
          <div className="actions">
            <Button
              primary={!s.validated}
              icon="check"
              disabled={!s.draft.trim() || s.validating}
              onClick={() => void s.validate()}
            >
              {s.validating ? 'Validating…' : 'Validate'}
            </Button>
            <Button primary={!!s.validated} icon="download" disabled={!s.validated} onClick={s.download}>
              Export JSON
            </Button>
          </div>
        </section>
        <section>
          <h2>Request metadata</h2>
          {s.gateway ? (
            <>
              <p>
                Running: <b>{s.gateway.activity.enabled ? 'enabled' : 'disabled'}</b>. The gateway keeps up to{' '}
                {s.gateway.activity.capacity} records in memory. No prompts or answers.
              </p>
              <Button disabled={!diff} onClick={prepareCapture} icon="pulse">
                {s.gateway.activity.enabled ? 'Disable in draft' : 'Enable in draft'}
              </Button>
            </>
          ) : (
            <p>Activity is unavailable in this snapshot. Capture cannot be staged here.</p>
          )}
        </section>
        <section>
          <h2>Apply locally</h2>
          <p>
            Nothing on this page updates the gateway. Validate and export your draft, then merge the changes
            into a backed-up <code>gateway.json</code> and restart.
          </p>
          <p className="inline-note">
            <Icon name="lock" />
            Keep secrets and state paths outside the draft. They are not exported.
          </p>
        </section>
      </div>
    </div>
  );
}
export function SelectionInspector({
  state,
  selection,
  close,
  tryModel,
}: {
  state: ConsoleState;
  selection: Selection;
  close: () => void;
  tryModel: (id: string) => void;
}) {
  if (selection.kind === 'event') {
    const e = selection.event;
    return (
      <Inspector
        title={e.model ?? 'Unresolved model'}
        subtitle={'Gateway · #' + e.seq}
        close={close}
        badge={<span className={e.status >= 400 ? 'negative' : 'positive'}>HTTP {e.status}</span>}
      >
        <dl className="details">
          <Detail label="Observed">{new Date(e.at).toLocaleString()}</Detail>
          <Detail label="Duration">{duration(e.durationMs)}</Detail>
          <Detail label="Protocol">{e.dialect === 'openai' ? 'OpenAI' : 'Anthropic'}</Detail>
          <Detail label="Streaming">{e.stream ? 'Opened' : 'No'}</Detail>
        </dl>
        <p>
          Metadata only. No prompts or responses are stored in this gateway feed.
          {e.stream ? ' The duration ends at the HTTP response, not the last stream event.' : ''}
        </p>
        {e.model && state.catalog?.models.some((m) => m.id === e.model) && (
          <div className="actions">
            <Button icon="flask" onClick={() => tryModel(e.model as string)}>
              Open in Request Lab
            </Button>
            <CopyButton label="Copy model ID" value={e.model} />
          </div>
        )}
      </Inspector>
    );
  }
  if (selection.kind === 'run') {
    const run = state.runs.find((r) => r.id === selection.id);
    if (!run) return null;
    return (
      <Inspector
        title={run.request.model}
        subtitle={'Request ' + run.id + ' · ' + new Date(run.startedAt).toLocaleString()}
        close={close}
        badge={<RunStatus run={run} />}
      >
        <RunDetails run={run} />
        {run.requestId && (
          <section>
            <h3>Request ID</h3>
            <div className="id-row">
              <code>{run.requestId}</code>
              <CopyButton label="Copy request ID" value={run.requestId} compact />
            </div>
          </section>
        )}
        <section>
          <h3>Request</h3>
          <CodeTabs request={run.request} />
        </section>
        <section>
          <h3>Response</h3>
          <pre>{responseText(run)}</pre>
        </section>
        <section>
          <h3>Reported usage</h3>
          <pre>{JSON.stringify(run.usage ?? 'Unavailable', null, 2)}</pre>
        </section>
      </Inspector>
    );
  }
  if (selection.kind === 'model') {
    const model = state.catalog?.models.find((m) => m.id === selection.id);
    if (!model) return null;
    return (
      <Inspector
        title={model.id}
        subtitle="Model"
        badge={<span className="badge">{model.localInference ? 'Local' : 'Cloud / relay'}</span>}
        close={close}
      >
        <dl className="details">
          <Detail label="Provider">{model.provider}</Detail>
          <Detail label="Adapter">{model.type}</Detail>
          <Detail label="Cost policy">{model.free ? 'Declared free' : 'Paid'}</Detail>
          <Detail label="Model ID">{model.id}</Detail>
        </dl>
        <div className="actions">
          <Button primary icon="playground" onClick={() => tryModel(model.id)}>
            Open in Request Lab
          </Button>
          <CopyButton label="Copy model ID" value={model.id} />
        </div>
        <section>
          <h3>Declared capabilities</h3>
          {Object.keys(model.capabilities).length ? (
            <pre>{JSON.stringify(model.capabilities, null, 2)}</pre>
          ) : (
            <p>No capability declarations in this configuration.</p>
          )}
        </section>
      </Inspector>
    );
  }
  const p = state.metrics?.providers.find((p) => p.id === selection.id);
  if (!p) return null;
  const models = state.catalog?.models.filter((m) => m.provider === p.id) ?? [];
  const policy = limits(state.config, p.id);
  const last = recent(p, state.gateway?.observedAt ?? state.updated ?? 0);
  return (
    <Inspector
      title={p.id}
      subtitle="Provider"
      badge={<span className="badge">{p.free ? 'Declared free' : 'Paid'}</span>}
      close={close}
    >
      <dl className="details">
        <Detail label="Attempts">{integer(p.attempts)}</Detail>
        <Detail label="Success / failures">
          {integer(p.success)} / {integer(p.failures)}
        </Detail>
        <Detail label="Daily attempts (UTC)">
          {integer(p.daily)}
          {policy.day ? ' / ' + integer(policy.day) : ''}
        </Detail>
        <Detail label="Minute attempts">
          {p.minuteCount ?? '—'}
          {policy.minute ? ' / ' + integer(policy.minute) : ''}
        </Detail>
        <Detail label="Average latency">{latency(p)}</Detail>
        <Detail label="Last HTTP status">
          <span className={last.tone}>{p.lastStatus ?? 'No result'}</span>
        </Detail>
        <Detail label="Input tokens">
          {p.measuredResponses === 0 ? 'Not reported' : integer(p.promptTokens)}
        </Detail>
        <Detail label="Output tokens">
          {p.measuredResponses === 0 ? 'Not reported' : integer(p.completionTokens)}
        </Detail>
        <Detail label="Measured tokens">{usageLabel(p)}</Detail>
        <Detail label="Cooldown until">
          {p.cooldownUntil > (state.gateway?.observedAt ?? state.updated ?? Date.now())
            ? new Date(p.cooldownUntil).toLocaleString()
            : 'None'}
        </Detail>
      </dl>
      <section>
        <h3>Configured models · {models.length}</h3>
        {models.length ? (
          models.map((m) => (
            <div key={m.id} className="id-row">
              <code>{m.id}</code>
              <Button icon="playground" onClick={() => tryModel(m.id)}>
                Try
              </Button>
            </div>
          ))
        ) : (
          <p>No configured models.</p>
        )}
      </section>
      <p className="small muted">Counters reflect local usage, not upstream balances.</p>
    </Inspector>
  );
}
