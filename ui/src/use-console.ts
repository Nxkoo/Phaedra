import { useEffect, useRef, useState } from 'react';
import {
  api,
  ApiError,
  metricsSchema,
  catalogSchema,
  configViewSchema,
  validatedSchema,
  resultSchema,
  type Metrics,
  type Catalog,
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
  resolvedModel?: string;
  upstreamModel?: string;
  finishReason?: string;
  compatibility?: string;
  usage?: unknown;
  answer?: string;
  error?: string;
};
const message = (error: unknown) => (error instanceof Error ? error.message : 'Request failed');
async function snapshot(session: Session) {
  const signal = session.controller.signal;
  const [metrics, catalog, config] = await Promise.all([
    api(session.key, '/gateway/metrics', metricsSchema, undefined, signal),
    api(session.key, '/gateway/catalog', catalogSchema, undefined, signal),
    api(session.key, '/gateway/config', configViewSchema, undefined, signal),
  ]);
  return { metrics: metrics.data, catalog: catalog.data, config: config.data };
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
  const [metrics, setMetrics] = useState<Metrics | null>(null);
  const [catalog, setCatalog] = useState<Catalog | null>(null);
  const [config, setConfig] = useState<ConfigView | null>(null);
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
    setMetrics(null);
    setCatalog(null);
    setConfig(null);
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
    setMetrics(data.metrics);
    setCatalog(data.catalog);
    setConfig(data.config);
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
      if (session.current === current && draftVersion.current === version) setValidation(message(error));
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
        resolvedModel: response.headers.get('x-gateway-model') ?? model,
        compatibility: response.headers.get('x-gateway-compatibility') ?? 'native',
        usage: response.data.usage,
        upstreamModel: response.data.model,
        finishReason: response.data.choices[0]?.finish_reason ?? undefined,
        answer: response.data.choices[0]?.message.content ?? undefined,
      });
    } catch (error) {
      if (session.current !== current) return;
      finish({
        ...pending,
        phase: 'error',
        duration: Math.round(performance.now() - start),
        status: error instanceof ApiError ? error.status : undefined,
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
