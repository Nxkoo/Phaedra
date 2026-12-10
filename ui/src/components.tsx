import { useEffect, useRef, useState, type ReactNode, type ButtonHTMLAttributes } from 'react';
import type { InferenceRequest, Run } from './use-console.ts';

const icons = {
  overview: 'M3 3h7v7H3z M14 3h7v7h-7z M3 14h7v7H3z M14 14h7v7h-7z',
  providers: 'M4 4h16v6H4z M4 14h16v6H4z M7 7h.01 M7 17h.01 M11 7h6 M11 17h6',
  models: 'm12 3 9 5-9 5-9-5 9-5z M3 12l9 5 9-5 M3 16l9 5 9-5',
  playground: 'M7 5l12 7-12 7V5z',
  config: 'M4 7h16 M4 17h16 M9 4v6 M15 14v6',
  refresh: 'M20 7v5h-5 M20 12a8 8 0 1 0-2 5',
  close: 'm6 6 12 12 M18 6 6 18',
  copy: 'M8 8h12v12H8z M4 16V4h12',
  arrow: 'm9 5 7 7-7 7',
  external: 'M13 4h7v7 M20 4l-9 9 M9 4H4v16h16v-5',
  search: 'M16 16l5 5 M18 10a8 8 0 1 1-16 0 8 8 0 0 1 16 0z',
  terminal: 'm5 7 5 5-5 5 M13 17h6',
  check: 'm5 12 4 4L19 6',
  disconnect: 'M10 4H4v16h6 M10 12h10 M16 8l4 4-4 4',
  download: 'M12 3v12 M7 10l5 5 5-5 M4 17v4h16v-4',
  activity: 'M2 12h4l3-7 5 14 3-7h5',
  info: 'M12 10v6 M12 7h.01 M22 12a10 10 0 1 1-20 0 10 10 0 0 1 20 0z',
};
export type IconName = keyof typeof icons;
export function Icon({ name, className = 'size-4' }: { name: IconName; className?: string }) {
  return (
    <svg
      aria-hidden="true"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.5"
      strokeLinecap="round"
      strokeLinejoin="round"
      className={className}
    >
      <path d={icons[name]} />
    </svg>
  );
}
export function Brand() {
  return (
    <div className="flex items-center gap-2.5">
      <svg aria-hidden="true" viewBox="0 0 32 32" fill="none" className="size-8 shrink-0">
        <path d="M5 27V5h13l9 7-9 7H5" stroke="currentColor" strokeWidth="2.6" strokeLinejoin="round" />
        <path d="M12 11h7l3 2.5-3 2.5h-7" stroke="currentColor" strokeWidth="2" strokeLinejoin="round" />
      </svg>
      <div>
        <div className="text-lg font-semibold tracking-[-0.07em] leading-none">phaedra.</div>
      </div>
    </div>
  );
}
export function Button({
  children,
  icon,
  primary = false,
  className = '',
  type = 'button',
  ...props
}: ButtonHTMLAttributes<HTMLButtonElement> & { icon?: IconName; primary?: boolean }) {
  return (
    <button type={type} className={'button ' + (primary ? 'button-primary ' : '') + className} {...props}>
      {icon && <Icon name={icon} />}
      {children}
    </button>
  );
}
export function Panel({
  title,
  description,
  action,
  children,
}: {
  title: string;
  description?: string;
  action?: ReactNode;
  children: ReactNode;
}) {
  return (
    <section className="panel min-w-0">
      <div className="panel-heading flex min-h-10 flex-wrap items-center justify-between gap-2 border-b border-line px-4 py-2.5">
        <div className="min-w-0">
          <h2 className="font-medium text-[13px] text-ink">{title}</h2>
          {description && <p className="mt-1 text-xs text-muted">{description}</p>}
        </div>
        {action}
      </div>
      {children}
    </section>
  );
}
export function Pill({ children, active = false }: { children: ReactNode; active?: boolean }) {
  return <span className={'pill ' + (active ? 'pill-active' : '')}>{children}</span>;
}
export function Empty({ title, text, icon = 'activity' }: { title: string; text?: string; icon?: IconName }) {
  return (
    <div className="flex min-h-16 flex-wrap items-center justify-center gap-2 px-4 py-3 text-center">
      <span className="flex size-7 items-center justify-center rounded-md border border-line bg-raised text-muted">
        <Icon name={icon} />
      </span>
      <span className="text-sm text-ink">{title}</span>
      {text && <p className="w-full text-xs leading-relaxed text-muted">{text}</p>}
    </div>
  );
}
export function CopyButton({ value, label = 'Copy' }: { value: string; label?: string }) {
  const [status, setStatus] = useState<'idle' | 'copied' | 'error'>('idle');
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  useEffect(() => () => clearTimeout(timer.current), []);
  async function copy() {
    clearTimeout(timer.current);
    try {
      await navigator.clipboard.writeText(value);
      setStatus('copied');
    } catch {
      setStatus('error');
    }
    timer.current = setTimeout(() => setStatus('idle'), 1800);
  }
  return (
    <Button icon={status === 'copied' ? 'check' : 'copy'} onClick={() => void copy()}>
      {status === 'copied' ? 'Copied' : status === 'error' ? 'Copy unavailable' : label}
    </Button>
  );
}
export function Detail({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="min-w-0">
      <dt className="text-xs text-muted">{label}</dt>
      <dd className="mt-1.5 break-words text-sm text-ink">{children}</dd>
    </div>
  );
}
export function Inspector({
  title,
  subtitle,
  badge,
  close,
  children,
}: {
  title: string;
  subtitle: string;
  badge?: ReactNode;
  close: () => void;
  children: ReactNode;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const dialog = ref.current;
    dialog?.showModal();
    return () => dialog?.close();
  }, []);
  return (
    <dialog
      ref={ref}
      className="inspector"
      aria-labelledby="inspector-title"
      onCancel={(e) => {
        e.preventDefault();
        close();
      }}
      onClick={(e) => {
        if (e.target === e.currentTarget) close();
      }}
    >
      <div className="flex min-h-full flex-col">
        <header className="border-b border-line p-5">
          <div className="mb-5 flex items-center justify-between">
            <span className="flex items-center gap-2 text-xs text-muted">
              <Icon name="activity" /> Inspector
            </span>
            <Button aria-label="Close inspector" icon="close" onClick={close} />
          </div>
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div className="min-w-0">
              <h2 id="inspector-title" className="break-words text-lg font-medium tracking-tight">
                {title}
              </h2>
              <p className="mt-1 text-xs text-muted">{subtitle}</p>
            </div>
            {badge}
          </div>
        </header>
        <div className="space-y-6 p-5">{children}</div>
      </div>
    </dialog>
  );
}
export function RunStatus({ run }: { run: Run }) {
  return (
    <Pill active={run.phase === 'success'}>
      {run.phase === 'running'
        ? 'Running'
        : run.phase === 'success'
          ? (run.status ?? 200) + ' OK'
          : run.status
            ? run.status + ' Error'
            : 'Failed'}
    </Pill>
  );
}
export function CodeTabs({ request }: { request: InferenceRequest }) {
  const [language, setLanguage] = useState<'cURL' | 'Python' | 'TypeScript'>('cURL');
  const endpoint =
    window.location.port === '5173'
      ? 'http://127.0.0.1:8787/v1/chat/completions'
      : window.location.origin + '/v1/chat/completions';
  const payload = JSON.stringify(request, null, 2);
  const shell = (value: string) => "'" + value.replaceAll("'", "'\\''") + "'";
  const codes = {
    cURL:
      'curl -X POST ' +
      shell(endpoint) +
      ' \\\n  -H "Authorization: Bearer $PHAEDRA_TOKEN" \\\n  -H "Content-Type: application/json" \\\n  -d ' +
      shell(payload),
    Python:
      'import os\nimport json\nimport urllib.request\n\npayload = json.loads(' +
      JSON.stringify(payload) +
      ')\nrequest = urllib.request.Request(\n    ' +
      JSON.stringify(endpoint) +
      ',\n    data=json.dumps(payload).encode(),\n    headers={\n        "Authorization": "Bearer " + os.environ["PHAEDRA_TOKEN"],\n        "Content-Type": "application/json",\n    },\n)\nwith urllib.request.urlopen(request) as response:\n    print(response.read().decode())',
    TypeScript:
      'const response = await fetch(' +
      JSON.stringify(endpoint) +
      ', {\n  method: "POST",\n  headers: {\n    Authorization: "Bearer " + process.env.PHAEDRA_TOKEN,\n    "Content-Type": "application/json",\n  },\n  body: JSON.stringify(' +
      payload +
      '),\n});\nconsole.log(await response.json());',
  };
  return (
    <div className="overflow-hidden rounded-lg border border-line bg-base">
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-line p-2">
        <div className="flex flex-wrap gap-1" role="group" aria-label="Request language">
          {(['cURL', 'Python', 'TypeScript'] as const).map((name) => (
            <button
              key={name}
              type="button"
              aria-pressed={language === name}
              className={
                'rounded px-2.5 py-1.5 text-xs ' +
                (language === name ? 'bg-raised text-ink' : 'text-muted hover:text-ink')
              }
              onClick={() => setLanguage(name)}
            >
              {name}
            </button>
          ))}
        </div>
        <CopyButton value={codes[language]} />
      </div>
      <div className="flex items-center gap-2 border-b border-line px-3 py-2.5 font-mono text-xs">
        <Pill>POST</Pill>
        <span className="text-muted">/v1/chat/completions</span>
      </div>
      <pre className="max-h-[32rem] overflow-auto p-4 font-mono text-xs leading-6 text-[#d0d0d0]">
        {codes[language]}
      </pre>
    </div>
  );
}
