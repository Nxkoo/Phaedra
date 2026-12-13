import { useEffect, useRef, useState } from 'react';
import {
  api,
  ApiError,
  metricsSchema,
  catalogSchema,
  configViewSchema,
  validatedSchema,
  resultSchema,
  workspaceSchema,
  type Workspace,
  type ConfigView,
} from './api.ts';

type Session = { key: string; controller: AbortController };
export type InferenceRequest = {
  model: string;
  messages: Array<{ role: 'user'; content: string }>;
  max_tokens: number;
  stream: false;
};
export type Run = {
  id: number;
  request: InferenceRequest;
  startedAt: number;
  phase: 'running' | 'success' | 'error';
  duration?: number;
  status?: number;
  requestId?: string;
  resolvedModel?: string;
  upstreamModel?: string;
  finishReason?: string;
  compatibility?: string;
  usage?: unknown;
  answer?: string;
  error?: string;
};
function message(error: unknown) {
  if (error instanceof ApiError) return error.message;
  if (error instanceof TypeError) return 'Gateway unreachable. Check the local process and retry.';
  if (error instanceof DOMException && error.name === 'TimeoutError')
    return 'Gateway timed out. Check the local process and retry.';
  if (error instanceof SyntaxError) return 'Invalid JSON. Check punctuation and quotation marks.';
  return 'Unexpected response. Check the gateway version and retry.';
}
type Snapshot = Pick<Workspace, 'metrics' | 'catalog' | 'config'> & {
  gateway: Omit<Workspace, 'metrics' | 'catalog' | 'config'> | null;
  fallback?: 404 | 413;
};
async function snapshot(session: Session): Promise<Snapshot> {
  const signal = AbortSignal.any([session.controller.signal, AbortSignal.timeout(10000)]);
  let fallback: 404 | 413;
  try {
    const { data } = await api(session.key, '/gateway/workspace', workspaceSchema, undefined, signal);
    const { metrics, catalog, config, ...gateway } = data;
    return { metrics, catalog, config, gateway };
  } catch (error) {
    if (!(error instanceof ApiError) || (error.status !== 404 && error.status !== 413)) throw error;
    fallback = error.status;
  }
  const [metrics, catalog, config] = await Promise.all([
    api(session.key, '/gateway/metrics', metricsSchema, undefined, signal),
    api(session.key, '/gateway/catalog', catalogSchema, undefined, signal),
    api(session.key, '/gateway/config', configViewSchema, undefined, signal),
  ]);
  return { metrics: metrics.data, catalog: catalog.data, config: config.data, gateway: null, fallback };
}
export function useConsole() {
  const session = useRef<Session | null>(null);
  const draftVersion = useRef(0);
  const runId = useRef(0);
  const running = useRef(false);
  const refreshId = useRef(0);
  const [key, setKey] = useState('');
  const [connecting, setConnecting] = useState(false);
  const [refreshing, setRefreshing] = useState(false);
  const [notice, setNotice] = useState('');
  const [updated, setUpdated] = useState<number | null>(null);
  const [data, setSnapshot] = useState<Snapshot | null>(null);
  const { metrics = null, catalog = null, config = null, gateway = null, fallback } = data ?? {};
  const [following, setFollowing] = useState(false);
  const [draft, setDraft] = useState('');
  const [validated, setValidated] = useState<ConfigView | null>(null);
  const [validation, setValidation] = useState('Not validated.');
  const [validating, setValidating] = useState(false);
  const [model, setModel] = useState('');
  const [prompt, setPrompt] = useState('Reply with OK.');
  const [maxTokens, setMaxTokens] = useState('1024');
  const tokenLimit = Number(maxTokens);
  const validTokenLimit = Number.isInteger(tokenLimit) && tokenLimit >= 1 && tokenLimit <= 131072;
  const [consent, setConsent] = useState(false);
  const [runs, setRuns] = useState<Run[]>([]);
  const [busy, setBusy] = useState(false);

  useEffect(() => () => session.current?.controller.abort(), []);

  function reset() {
    session.current?.controller.abort();
    session.current = null;
    draftVersion.current++;
    refreshId.current++;
    running.current = false;
    setConnecting(false);
    setRefreshing(false);
    setNotice('');
    setUpdated(null);
    setSnapshot(null);
    setFollowing(false);
    setDraft('');
    setValidated(null);
    setValidation('Not validated.');
    setValidating(false);
    setModel('');
    setPrompt('Reply with OK.');
    setMaxTokens('1024');
    setConsent(false);
    setRuns([]);
    setBusy(false);
  }
  function disconnect() {
    reset();
    setKey('');
  }
  function apply(data: Awaited<ReturnType<typeof snapshot>>) {
    setSnapshot(data);
    if (config && JSON.stringify(data.config) !== JSON.stringify(config)) {
      setConsent(false);
      setValidated(null);
      draftVersion.current++;
      setValidating(false);
      setValidation('Server changed. Review this draft before validating again.');
    }
    setUpdated(Date.now());
    setNotice('');
  }
  async function connect() {
    if (!key.trim() || connecting) return;
    const current = { key: key.trim(), controller: new AbortController() };
    reset();
    session.current = current;
    setConnecting(true);
    try {
      const data = await snapshot(current);
      if (session.current !== current) return;
      apply(data);
      setDraft(JSON.stringify(data.config, null, 2));
      setKey('');
    } catch (error) {
      if (session.current === current) {
        reset();
        setNotice(message(error));
      }
    } finally {
      if (session.current === current) setConnecting(false);
    }
  }
  async function refresh() {
    const current = session.current;
    if (!current) return;
    const version = ++refreshId.current;
    setRefreshing(true);
    try {
      const data = await snapshot(current);
      if (session.current === current && version === refreshId.current) apply(data);
    } catch (error) {
      if (session.current === current && version === refreshId.current) {
        if (error instanceof ApiError && error.status === 401) {
          disconnect();
          setNotice('Session expired. Reconnect.');
        } else {
          setNotice('Refresh failed: ' + message(error));
        }
      }
    } finally {
      if (session.current === current && version === refreshId.current) setRefreshing(false);
    }
  }
  // Poll only after a deliberate opt-in. Mounting a page never calls inference.
  const refreshRef = useRef(refresh);
  useEffect(() => {
    refreshRef.current = refresh;
  });
  useEffect(() => {
    if (!following || refreshing || !config) return;
    const check = () => {
      if (!document.hidden && navigator.onLine) void refreshRef.current();
    };
    const timer = setInterval(check, 5000);
    document.addEventListener('visibilitychange', check);
    window.addEventListener('online', check);
    return () => {
      clearInterval(timer);
      document.removeEventListener('visibilitychange', check);
      window.removeEventListener('online', check);
    };
  }, [following, refreshing, config]);
  function editDraft(value: string) {
    draftVersion.current++;
    setDraft(value);
    setValidated(null);
    setValidating(false);
    setValidation('Draft changed.');
  }
  function loadDraft() {
    if (!config) return;
    editDraft(JSON.stringify(config, null, 2));
    setValidation('Configuration loaded.');
  }
  async function validate() {
    const current = session.current;
    if (!current || !config || validating) return;
    const version = ++draftVersion.current;
    setValidated(null);
    setValidating(true);
    setValidation('Validating…');
    try {
      const response = await api(
        current.key,
        '/gateway/config/validate',
        validatedSchema,
        JSON.parse(draft),
        current.controller.signal,
      );
      if (session.current !== current || draftVersion.current !== version) return;
      setValidated(response.data.config);
      setValidation('Valid · ' + response.data.models.length + ' model IDs');
    } catch (error) {
      if (session.current === current && draftVersion.current === version) {
        if (error instanceof ApiError && error.status === 401) {
          disconnect();
          setNotice('Session expired. Reconnect.');
        } else setValidation(message(error));
      }
    } finally {
      if (session.current === current && draftVersion.current === version) setValidating(false);
    }
  }
  function download() {
    if (!validated) return;
    const url = URL.createObjectURL(
      new Blob([JSON.stringify(validated, null, 2) + '\n'], { type: 'application/json' }),
    );
    const a = document.createElement('a');
    a.href = url;
    a.download = 'gateway.json';
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }
  function chooseModel(value: string) {
    setModel(value);
    setConsent(false);
  }
  function changePrompt(value: string) {
    setPrompt(value);
    setConsent(false);
  }
  function changeMaxTokens(value: string) {
    setMaxTokens(value);
    setConsent(false);
  }
  async function benchmark() {
    const current = session.current;
    if (!current || !config || !consent || !model || !prompt.trim() || !validTokenLimit || running.current)
      return;
    const request: InferenceRequest = {
      model,
      messages: [{ role: 'user', content: prompt }],
      max_tokens: tokenLimit,
      stream: false,
    };
    const pending: Run = { id: ++runId.current, request, startedAt: Date.now(), phase: 'running' };
    const start = performance.now();
    running.current = true;
    setBusy(true);
    setConsent(false);
    setRuns((previous) => [pending, ...previous].slice(0, 20));
    function finish(run: Run) {
      setRuns((previous) => previous.map((item) => (item.id === run.id ? run : item)));
    }
    try {
      const response = await api(
        current.key,
        '/v1/chat/completions',
        resultSchema,
        request,
        current.controller.signal,
      );
      if (session.current !== current) return;
      finish({
        ...pending,
        phase: 'success',
        duration: Math.round(performance.now() - start),
        status: response.status,
        requestId: response.headers.get('x-request-id') ?? undefined,
        resolvedModel: response.headers.get('x-gateway-model') ?? undefined,
        compatibility: response.headers.get('x-gateway-compatibility') ?? 'native',
        usage: response.data.usage,
        upstreamModel: response.data.model,
        finishReason: response.data.choices[0]?.finish_reason ?? undefined,
        answer: response.data.choices[0]?.message.content ?? undefined,
      });
    } catch (error) {
      if (session.current !== current) return;
      if (error instanceof ApiError && error.status === 401) {
        disconnect();
        setNotice('Session expired. Reconnect.');
        return;
      }
      finish({
        ...pending,
        phase: 'error',
        duration: Math.round(performance.now() - start),
        status: error instanceof ApiError ? error.status : undefined,
        requestId: error instanceof ApiError ? error.requestId : undefined,
        error: message(error),
      });
    } finally {
      if (session.current === current) {
        running.current = false;
        setBusy(false);
      }
    }
    if (session.current === current) await refresh();
  }
  return {
    key,
    setKey,
    connecting,
    refreshing,
    notice,
    updated,
    metrics,
    gateway,
    fallback,
    following,
    setFollowing,
    catalog,
    config,
    connected: config !== null,
    connect,
    disconnect,
    refresh,
    draft,
    validated,
    validation,
    validating,
    editDraft,
    loadDraft,
    validate,
    download,
    model,
    chooseModel,
    prompt,
    changePrompt,
    maxTokens,
    changeMaxTokens,
    validTokenLimit,
    consent,
    setConsent,
    runs,
    busy,
    benchmark,
  };
}
export type ConsoleState = ReturnType<typeof useConsole>;
