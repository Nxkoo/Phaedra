import { StrictMode, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { Brand, Button, CopyButton, Icon, type IconName, Pill } from './components.tsx';
import { useConsole } from './use-console.ts';
import {
  Overview,
  Providers,
  Models,
  Playground,
  Configuration,
  SelectionInspector,
  type Selection,
} from './views.tsx';
import './styles.css';

const pages = [
  { id: 'overview', name: 'Overview', icon: 'overview' },
  { id: 'providers', name: 'Providers', icon: 'providers' },
  { id: 'models', name: 'Models', icon: 'models' },
  { id: 'playground', name: 'Playground', icon: 'playground' },
  { id: 'config', name: 'Configuration', icon: 'config' },
] as const satisfies ReadonlyArray<{ id: string; name: string; icon: IconName }>;
type Page = (typeof pages)[number]['id'];

function App() {
  const state = useConsole();
  const [page, setPage] = useState<Page>('overview');
  const [selection, setSelection] = useState<Selection | null>(null);
  const currentPage = pages.find((p) => p.id === page) ?? pages[0];
  function navigate(next: Page) {
    setSelection(null);
    setPage(next);
  }
  function tryModel(id: string) {
    state.chooseModel(id);
    navigate('playground');
  }
  function disconnect() {
    setSelection(null);
    state.disconnect();
  }
  const baseUrl = window.location.port === '5173' ? 'http://127.0.0.1:8787' : window.location.origin;
  return (
    <div className="min-h-dvh min-w-0 w-full lg:grid lg:h-dvh lg:grid-cols-[224px_minmax(0,1fr)] lg:grid-rows-[minmax(0,1fr)] lg:overflow-hidden">
      <aside className="flex min-w-0 flex-col border-b border-line bg-[#131313] lg:min-h-0 lg:overflow-y-auto lg:border-r lg:border-b-0">
        <div className="shell-header flex shrink-0 items-center justify-between border-b border-line px-5 py-4">
          <Brand />
          <div className="lg:hidden">
            <Pill active={state.connected}>{state.connected ? 'Connected' : 'Local'}</Pill>
          </div>
        </div>
        <div className="min-w-0 shrink-0 px-3 pt-4">
          <p className="hidden px-3 pb-3 text-[10px] font-medium tracking-widest text-muted uppercase lg:block">
            Workspace
          </p>
          <nav
            aria-label="Console"
            className="grid grid-cols-2 gap-1 pb-3 sm:grid-cols-3 lg:flex lg:flex-col"
          >
            {pages.map((p) => (
              <button
                key={p.id}
                aria-current={page === p.id ? 'page' : undefined}
                className={'nav-link min-w-0 w-full ' + (page === p.id ? 'nav-active' : '')}
                onClick={() => navigate(p.id)}
              >
                <Icon name={p.icon} />
                <span>{p.name}</span>
                {page === p.id && <Icon name="arrow" className="ml-auto hidden size-3 text-muted lg:block" />}
              </button>
            ))}
          </nav>
        </div>
        <div className="mt-auto hidden shrink-0 space-y-4 p-4 lg:block">
          <div className="rounded-md border border-line bg-base p-3">
            <div className="flex items-center gap-2 text-xs">
              <span className={'connection-dot ' + (state.connected ? 'connected' : '')} />
              {state.connected ? 'Gateway connected' : 'Local gateway'}
            </div>
            <p className="mt-2 break-all font-mono text-[10px] text-muted">{baseUrl}</p>
          </div>
          <a
            href="https://github.com/Nxkoo/Phaedra"
            target="_blank"
            rel="noreferrer"
            className="flex items-center justify-between px-1 text-xs text-muted hover:text-ink"
          >
            Documentation <Icon name="external" className="size-3" />
          </a>
        </div>
      </aside>
      <div className="min-w-0 lg:flex lg:min-h-0 lg:flex-col">
        <header className="shell-header flex shrink-0 flex-wrap items-center justify-between gap-3 border-b border-line px-5 py-3 sm:px-6 xl:px-8">
          <div className="flex items-center gap-2 text-xs">
            <span className="text-muted">Workspace</span>
            <Icon name="arrow" className="size-3 text-muted" />
            <span className="text-ink">{currentPage.name}</span>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <span className="mr-1 hidden items-center gap-2 text-xs text-muted sm:flex">
              <span className={'connection-dot ' + (state.connected ? 'connected' : '')} />
              {state.connecting ? 'Connecting' : state.connected ? 'Connected' : 'Disconnected'}
            </span>
            <Button
              icon="refresh"
              aria-label="Refresh snapshot"
              title="Refresh snapshot"
              disabled={!state.connected || state.refreshing}
              onClick={() => void state.refresh()}
            >
              {state.refreshing ? 'Refreshing…' : 'Refresh'}
            </Button>
            {state.connected && (
              <Button icon="disconnect" onClick={disconnect}>
                Disconnect
              </Button>
            )}
          </div>
        </header>
        <main className="console-main flex w-full min-w-0 flex-col gap-4 py-4 lg:min-h-0 lg:flex-1 lg:overflow-y-auto">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h1 className="text-2xl font-medium tracking-[-0.04em]">{currentPage.name}</h1>
            </div>
            <CopyButton label="Copy API URL" value={baseUrl + '/v1'} />
          </div>
          {!state.connected && (
            <section className="panel overflow-hidden" aria-label="Connect to gateway">
              <div className="flex flex-wrap items-center justify-between gap-3 border-b border-line px-5 py-4">
                <div className="flex items-center gap-3">
                  <span className="flex size-9 items-center justify-center rounded-md border border-line bg-raised">
                    <Icon name="terminal" />
                  </span>
                  <div>
                    <h2 className="text-sm font-medium">Connect to gateway</h2>
                  </div>
                </div>
              </div>
              <form
                className="space-y-3 p-5"
                onSubmit={(e) => {
                  e.preventDefault();
                  void state.connect();
                }}
              >
                <label htmlFor="gateway-token" className="block text-xs text-muted">
                  Gateway token
                </label>
                <div className="flex flex-wrap gap-2 sm:flex-nowrap">
                  <input
                    id="gateway-token"
                    type="password"
                    autoComplete="off"
                    className="field flex-1"
                    placeholder="PHAEDRA_TOKEN"
                    value={state.key}
                    onChange={(e) => state.setKey(e.target.value)}
                    disabled={state.connecting}
                  />
                  <Button type="submit" primary disabled={!state.key.trim() || state.connecting}>
                    {state.connecting ? 'Connecting…' : 'Connect'}
                  </Button>
                </div>
                <p className="text-xs leading-relaxed text-muted">
                  Token: <code className="font-mono text-[#d0d0d0]">bun run --silent token</code>. Stored in
                  memory only.
                </p>
              </form>
            </section>
          )}
          {state.notice && (
            <div
              role="alert"
              className="flex items-start gap-3 rounded-md border border-[#555] bg-raised p-3 text-xs"
            >
              <Icon name="info" className="size-4 shrink-0" />
              {state.notice}
            </div>
          )}
          {state.metrics?.metricsWriteFailed && (
            <div
              role="alert"
              className="flex items-start gap-3 rounded-md border border-[#555] bg-raised p-3 text-xs"
            >
              <Icon name="info" className="size-4 shrink-0" />
              Metrics could not be saved. Check local state.
            </div>
          )}
          {page === 'overview' && <Overview state={state} inspect={setSelection} go={navigate} />}
          {page === 'providers' && <Providers state={state} inspect={setSelection} />}
          {page === 'models' && <Models state={state} inspect={setSelection} tryModel={tryModel} />}
          {page === 'playground' && <Playground state={state} inspect={setSelection} />}
          {page === 'config' && <Configuration state={state} />}
        </main>
      </div>
      {selection && state.connected && (
        <SelectionInspector
          key={selection.kind + selection.id}
          selection={selection}
          state={state}
          close={() => setSelection(null)}
          tryModel={tryModel}
        />
      )}
    </div>
  );
}
const root = document.getElementById('root');
if (!root) throw Error('Missing dashboard root');
createRoot(root).render(
  <StrictMode>
    <App />
  </StrictMode>,
);
