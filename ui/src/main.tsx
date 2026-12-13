import { StrictMode, useEffect, useRef, useState, useLayoutEffect } from 'react';
import { createRoot } from 'react-dom/client';
import { Brand, Mark, Button, CopyButton, Icon, baseUrl } from './components.tsx';
import { useConsole, type ConsoleState } from './use-console.ts';
import { Operations, Traffic } from './activity.tsx';
import { Providers, Routing, type Page, type Selection, type Context } from './views.tsx';
import { Lab, Settings, SelectionInspector } from './workbench.tsx';
import { time } from './measure.ts';
import './styles.css';
import './surfaces.css';
import './responsive.css';

const pages = [
  { name: 'Operations', icon: 'overview' },
  { name: 'Traffic', icon: 'pulse' },
  { name: 'Routing', icon: 'route' },
  { name: 'Providers', icon: 'providers' },
  { name: 'Request Lab', icon: 'flask' },
  { name: 'Settings', icon: 'sliders' },
] as const;
function References() {
  return (
    <div className="refs">
      <a href="/docs" target="_blank" rel="noreferrer" title="API reference" aria-label="API reference">
        <Icon name="book" />
        <span>API reference</span>
      </a>
      <a
        href="https://github.com/Nxkoo/Phaedra"
        rel="noreferrer"
        target="_blank"
        title="Documentation"
        aria-label="Documentation"
      >
        <Icon name="external" />
        <span>Documentation</span>
      </a>
    </div>
  );
}
function Connection({ state: s }: { state: ConsoleState }) {
  return (
    <div className="login">
      <header>
        <Brand />
        <References />
      </header>
      <main className="pair">
        <section>
          <div className="stamp">
            <Mark />
          </div>
          <h1>Connect to gateway</h1>
          <p className="target">
            <Icon name="server" />
            <code>{baseUrl}</code>
            <CopyButton label="Copy API URL" value={baseUrl + '/v1'} compact />
          </p>
          <form
            onSubmit={(e) => {
              e.preventDefault();
              void s.connect();
            }}
          >
            <label>
              Gateway token
              <input
                type="password"
                value={s.key}
                autoComplete="off"
                spellCheck={false}
                onChange={(e) => s.setKey(e.target.value)}
                disabled={s.connecting}
                placeholder="Paste your local token"
              />
            </label>
            {s.notice && (
              <p className="alert" role="alert">
                {s.notice}
              </p>
            )}
            <Button icon="next" type="submit" primary disabled={!s.key.trim() || s.connecting}>
              {s.connecting ? 'Connecting…' : 'Connect'}
            </Button>
          </form>
          <div className="help">
            <p>Get the token in your project directory:</p>
            <div className="command">
              <code>bun run --silent token</code>
              <CopyButton compact label="Copy command" value="bun run --silent token" />
            </div>
            <p className="inline-note">
              <Icon name="lock" />
              Your token stays in memory until you disconnect or reload.
            </p>
          </div>
        </section>
      </main>
    </div>
  );
}
function Palette({ ctx, close }: { ctx: Context; close: () => void }) {
  const { state: s, go, inspect } = ctx;
  const [query, setQuery] = useState('');
  const [active, setActive] = useState(0);
  const dialog = useRef<HTMLDialogElement>(null);
  const entry = useRef<HTMLInputElement>(null);
  const clean = query.toLowerCase().trim();
  const matches = (target: string) => target.toLowerCase().includes(clean);
  const commands = [
    ...pages
      .filter((p) => matches(p.name))
      .map((p) => ({ name: p.name, kind: 'Workspace', action: () => go(p.name) })),
    { name: 'Refresh snapshot', kind: 'Command', action: () => void s.refresh() },
    {
      name: s.following ? 'Pause updates' : 'Follow updates',
      kind: 'Command',
      action: () => s.setFollowing(!s.following),
    },
    ...(s.metrics?.providers ?? [])
      .filter((p) => matches(p.id))
      .map((p) => ({ name: p.id, kind: 'Provider', action: () => inspect({ kind: 'provider', id: p.id }) })),
    ...(s.catalog?.routes ?? [])
      .filter((r) => matches(r.id))
      .slice(0, 30)
      .map((r) => ({ name: r.id, kind: 'Route', action: () => go('Routing', r.id) })),
    ...(s.catalog?.models ?? [])
      .filter((m) => matches(m.id))
      .slice(0, 50)
      .map((m) => ({ name: m.id, kind: 'Model', action: () => inspect({ kind: 'model', id: m.id }) })),
  ].filter((c) => matches(c.name));
  const position = Math.min(active, commands.length - 1);
  function choose(i: number) {
    if (!commands[i]) return;
    close();
    commands[i].action();
  }
  useLayoutEffect(() => {
    const el = dialog.current;
    el?.showModal();
    entry.current?.focus();
    return () => {
      el?.close();
    };
  }, []);
  useEffect(() => {
    dialog.current?.querySelector('[aria-selected=true]')?.scrollIntoView({ block: 'nearest' });
  }, [position]);
  return (
    <dialog
      ref={dialog}
      className="palette"
      aria-label="Quick switch"
      onCancel={close}
      onClick={(e) => {
        if (e.target === e.currentTarget) close();
      }}
    >
      <div>
        <div className="quick-search">
          <Icon name="search" />
          <input
            role="combobox"
            aria-label="Search commands and catalog"
            aria-expanded
            aria-controls="matches"
            aria-activedescendant={position >= 0 ? 'item-' + position : undefined}
            ref={entry}
            autoComplete="off"
            placeholder="Find a workspace, model, route or provider…"
            value={query}
            onChange={(e) => {
              setActive(0);
              setQuery(e.target.value);
            }}
            onKeyDown={(e) => {
              if (e.key === 'Enter') {
                e.preventDefault();
                choose(position);
              }
              if ((e.key === 'ArrowUp' || e.key === 'ArrowDown') && commands.length) {
                e.preventDefault();
                setActive((position + (e.key === 'ArrowDown' ? 1 : -1) + commands.length) % commands.length);
              }
            }}
          />
          <Button icon="close" aria-label="Close search" onClick={close} className="ghost" />
        </div>
        <div id="matches" role="listbox" aria-label="Matches">
          {commands.map((c, i) => (
            <button
              type="button"
              role="option"
              tabIndex={-1}
              key={c.kind + c.name}
              id={'item-' + i}
              aria-selected={i === position}
              onClick={() => choose(i)}
            >
              <span>{c.name}</span>
              <span>{c.kind}</span>
            </button>
          ))}
          {!commands.length && <p>No matches. Try a model ID or a page name.</p>}
        </div>
        <div className="inline-note">
          <kbd>↑</kbd>
          <kbd>↓</kbd> Select <kbd>Enter</kbd> Open <kbd>Esc</kbd> Close
        </div>
      </div>
    </dialog>
  );
}

function Desktop({ state: s }: { state: ConsoleState }) {
  const [place, setPlace] = useState<{ page: Page; target?: string }>({ page: 'Operations' });
  const [selection, inspect] = useState<Selection | null>(null);
  const [quick, open] = useState(false);
  const [offline, offlineMode] = useState(!navigator.onLine);
  const area = useRef<HTMLElement>(null);
  const { page, target } = place;
  function go(page: Page, target?: string) {
    inspect(null);
    open(false);
    setPlace({ page, target });
    area.current?.focus({ preventScroll: true });
    window.scrollTo(0, 0);
  }
  useEffect(() => {
    function shortcut(e: KeyboardEvent) {
      if (e.defaultPrevented || document.querySelector('dialog[open]')) return;
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        open(true);
      }
      const item = pages[Number(e.key) - 1];
      if (e.altKey && item) {
        e.preventDefault();
        go(item.name);
      }
    }
    const update = () => offlineMode(!navigator.onLine);
    document.addEventListener('keydown', shortcut);
    window.addEventListener('online', update);
    window.addEventListener('offline', update);
    return () => {
      document.removeEventListener('keydown', shortcut);
      window.removeEventListener('online', update);
      window.removeEventListener('offline', update);
    };
  }, []);
  const ctx: Context = {
    state: s,
    go,
    inspect,
    target,
    tryModel: (id) => {
      s.chooseModel(id);
      go('Request Lab');
    },
  };
  const stale = !!s.notice;
  const version = s.gateway?.version;
  return (
    <div className="app">
      <a className="skip" href="#workspace">
        Skip to main content
      </a>
      <header className="masthead">
        <div className="wrap mast">
          <Brand />
          <nav aria-label="Console">
            {pages.map((p, i) => (
              <button
                key={p.name}
                title={p.name + ' · Alt+' + (i + 1)}
                aria-current={page === p.name ? 'page' : undefined}
                onClick={() => go(p.name)}
              >
                <Icon name={p.icon} />
                {p.name}
              </button>
            ))}
          </nav>
          <div className="utilities">
            <Button
              icon="search"
              aria-label="Quick switch"
              title="Quick switch (Ctrl+K)"
              onClick={() => open(true)}
              className="shortcut"
            >
              <kbd>Ctrl K</kbd>
            </Button>
            <Button
              icon="disconnect"
              aria-label="Disconnect"
              title="Disconnect"
              onClick={s.disconnect}
              className="ghost"
            />
          </div>
        </div>
      </header>
      <main id="workspace" tabIndex={-1} ref={area} className="wrap">
        <div className="headline">
          <h1>{page}</h1>
          <div className="tools">
            <span className="updated" title={s.updated ? new Date(s.updated).toLocaleString() : undefined}>
              {stale ? 'Last good' : 'Snapshot'} {s.updated ? time(s.updated) : '—'}
            </span>
            <div className="duo">
              <Button
                icon={s.following ? 'pause' : 'activity'}
                aria-pressed={s.following}
                onClick={() => {
                  if (!s.following && !s.refreshing) void s.refresh();
                  s.setFollowing(!s.following);
                }}
                title="Refresh gateway data every 5 seconds while visible"
              >
                {s.following ? 'Pause · 5s' : 'Follow'}
              </Button>
              <Button
                icon="refresh"
                aria-label="Refresh snapshot"
                title="Refresh snapshot"
                className={s.refreshing ? 'spinning' : ''}
                disabled={s.refreshing}
                onClick={() => void s.refresh()}
              />
            </div>
            {page === 'Operations' && (
              <Button primary icon="add" onClick={() => go('Request Lab')}>
                New request
              </Button>
            )}
          </div>
        </div>
        {stale && (
          <p className="alert" role="alert">
            Showing stale data. {s.notice}
          </p>
        )}
        {offline && (
          <p className="alert">
            Browser offline. Automatic updates paused. You can still refresh a local gateway manually.
          </p>
        )}
        {s.metrics?.metricsWriteFailed && (
          <p role="alert" className="alert">
            Metrics could not be saved. Check local state before relying on counters.
          </p>
        )}
        {page === 'Operations' && <Operations {...ctx} />}
        {page === 'Traffic' && <Traffic key={target} {...ctx} />}
        {page === 'Routing' && <Routing key={target} {...ctx} />}
        {page === 'Providers' && <Providers {...ctx} />}
        {page === 'Request Lab' && <Lab {...ctx} />}
        {page === 'Settings' && <Settings state={s} />}
      </main>
      <footer>
        <div className="wrap statusline">
          <div>
            <span className={'status ' + (stale ? 'warning' : 'positive')}>
              <i />
              {stale ? 'Stale' : 'Connected'}
            </span>
            <code>{new URL(baseUrl).host}/v1</code>
            <CopyButton label="Copy API URL" value={baseUrl + '/v1'} compact />
            {version && <span className="version">{version}</span>}
          </div>
          <References />
        </div>
      </footer>
      {quick && <Palette ctx={ctx} close={() => open(false)} />}
      {selection && (
        <SelectionInspector
          key={selection.kind + selection.id}
          state={s}
          selection={selection}
          close={() => inspect(null)}
          tryModel={ctx.tryModel}
        />
      )}
    </div>
  );
}
function App() {
  const state = useConsole();
  return state.connected ? <Desktop state={state} /> : <Connection state={state} />;
}
const root = document.getElementById('root');
if (!root) throw Error('Missing dashboard root');
createRoot(root).render(
  <StrictMode>
    <App />
  </StrictMode>,
);
