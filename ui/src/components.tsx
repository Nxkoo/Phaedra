import lockup from '../../brand/lockup.svg';
import {
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type ReactNode,
  type ButtonHTMLAttributes,
} from 'react';
import type { InferenceRequest, Run } from './use-console.ts';

export const baseUrl = window.location.port === '5173' ? 'http://127.0.0.1:8787' : window.location.origin;

const icons = {
  pulse: 'M4 11v2M8 6v12M12 3v18M16 9v6M20 6v12',
  pause: 'M7 5v14M17 5v14',
  add: 'M12 4v16M4 12h16',
  sliders: 'M4 5h3m4 0h9M4 12h8m4 0h4M4 19h3m4 0h9M7 3h4v4H7zM12 10h4v4h-4zM7 17h4v4H7z',
  flask: 'M9 3h6M10 3v6l-6 9q-1 3 2 3h12q3 0 2-3l-6-9V3M8 14h8',
  clear: 'M4 5h16M8 5V3h8v2M6 5l1 16h10l1-16M10 10v6M14 10v6',
  lock: 'M6 10h12a2 2 0 0 1 2 2v8H4v-8a2 2 0 0 1 2-2z M8 10V7a4 4 0 0 1 8 0v3 M12 14v2',
  side: 'M3 4h18v16H3z M9 4v16',
  menu: 'M3 6h18 M3 12h18 M3 18h18',
  book: 'M12 6Q6 3 2 5v14q4-2 10 1 5-3 10-1V5q-5-2-10 1v14',
  server: 'M4 3h16v13H4z M12 16v4 M8 20h8',
  link: 'M10 8l3-3a4.2 4.2 0 0 1 6 6l-3 3 M8 10l-3 3a4.2 4.2 0 1 0 6 6l3-3 M8 16l8-8',
  local: 'M3 4h18v12H3z M12 16v4 M7 20h10',
  cloud: 'M6 18h12a4 4 0 0 0 0-8 6.5 6.5 0 0 0-12.8 1A3.5 3.5 0 0 0 6 18z',
  route: 'M2 12h5q4 0 4-4 0-3 4-3h6m-3-3 3 3-3 3M7 12q4 0 4 4 0 3 4 3h6m-3-3 3 3-3 3',
  next: 'M4 12h16 M14 6l6 6-6 6',
  clock: 'M12 22a10 10 0 1 1 0-20 10 10 0 0 1 0 20zM12 6v6l4 2',
  meter: 'M3 19V9 M9 19V4 M15 19v-7 M21 19V6',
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
export function Icon({ name, className = 'icon' }: { name: IconName; className?: string }) {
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

export function Mark() {
  return (
    <svg aria-hidden="true" viewBox="0 0 32 32" fill="currentColor" className="mark">
      <path d="M2 26V15C2 7.5 7.5 2 15 2H30L22 10H16C12 10 10 12 10 16V18ZM30 6V17C30 24.5 24.5 30 17 30H2L10 22H16C20 22 22 20 22 16V14ZM12 16L16 12L20 16L16 20Z" />
    </svg>
  );
}
export function Brand() {
  return (
    <div className="brand" aria-label="Phaedra">
      <img alt="Phaedra" width="139" height="28" src={lockup} />
    </div>
  );
}
export function Button({
  children,
  icon,
  primary,
  className = '',
  type = 'button',
  ...props
}: ButtonHTMLAttributes<HTMLButtonElement> & { icon?: IconName; primary?: boolean }) {
  return (
    <button
      type={type}
      className={'btn ' + (primary ? 'primary ' : '') + (children ? '' : 'icon-button ') + className}
      {...props}
    >
      {icon && <Icon name={icon} />}
      {children && <span>{children}</span>}
    </button>
  );
}
export function CopyButton({
  value,
  label = 'Copy',
  compact = false,
}: {
  value: string;
  label?: string;
  compact?: boolean;
}) {
  const [status, setStatus] = useState<'idle' | 'copied' | 'error'>('idle');
  const ref = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  useEffect(() => () => clearTimeout(ref.current), []);
  async function copy() {
    clearTimeout(ref.current);
    try {
      await navigator.clipboard.writeText(value);
      setStatus('copied');
    } catch {
      setStatus('error');
    }
    ref.current = setTimeout(() => setStatus('idle'), 1800);
  }
  const text = status === 'copied' ? 'Copied' : status === 'error' ? 'Copy unavailable' : label;
  return (
    <Button
      icon={status === 'copied' ? 'check' : status === 'error' ? 'info' : 'copy'}
      aria-label={text}
      aria-live="polite"
      title={text}
      className={compact ? 'ghost' : 'copy'}
      onClick={() => void copy()}
    >
      {compact ? undefined : text}
    </Button>
  );
}
export function Panel({
  title,
  icon,
  action,
  children,
  className = '',
}: {
  title: string;
  icon?: IconName;
  action?: ReactNode;
  children: ReactNode;
  className?: string;
}) {
  return (
    <section className={'panel ' + className}>
      <div className="panel-head">
        <h2>
          {icon && <Icon name={icon} />}
          {title}
        </h2>
        {action}
      </div>
      {children}
    </section>
  );
}
export function Empty({
  title,
  text,
  icon = 'activity',
  action,
}: {
  title: string;
  text?: string;
  icon?: IconName;
  action?: ReactNode;
}) {
  return (
    <div className="empty">
      <Icon name={icon} />
      <strong>{title}</strong>
      {text && <p>{text}</p>}
      {action}
    </div>
  );
}
export function Detail({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="detail">
      <dt>{label}</dt>
      <dd>{children}</dd>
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
  badge: ReactNode;
  close: () => void;
  children: ReactNode;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  useLayoutEffect(() => {
    const initial = document.activeElement;
    const dialog = ref.current;
    dialog?.showModal();
    return () => {
      dialog?.close();
      if (initial instanceof HTMLElement && initial.isConnected) initial.focus({ preventScroll: true });
    };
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
      <div className="drawer">
        <div className="drawer-bar">
          <span>{subtitle}</span>
          <Button aria-label="Close inspector" className="ghost" icon="close" onClick={close} />
        </div>
        <div className="drawer-title">
          <h2 id="inspector-title">{title}</h2>
          {badge}
        </div>
        {children}
      </div>
    </dialog>
  );
}
export function RunStatus({ run }: { run: Run }) {
  return (
    <span
      className={
        'badge ' + (run.phase === 'success' ? 'positive' : run.phase === 'running' ? 'warning' : 'negative')
      }
    >
      {run.phase === 'running'
        ? 'Running'
        : run.phase === 'success'
          ? (run.status ?? 200) + ' OK'
          : run.status
            ? run.status + ' Error'
            : 'Failed'}
    </span>
  );
}
export function CodeTabs({ request }: { request: InferenceRequest }) {
  const [language, setLanguage] = useState<'cURL' | 'Python' | 'TypeScript'>('cURL');
  const endpoint = baseUrl + '/v1/chat/completions';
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
    <div className="snippet">
      <div className="snippet-top">
        <div className="segmented" role="group" aria-label="Request language">
          {(['cURL', 'Python', 'TypeScript'] as const).map((name) => (
            <button
              key={name}
              type="button"
              aria-pressed={language === name}
              onClick={() => setLanguage(name)}
            >
              {name}
            </button>
          ))}
        </div>
        <CopyButton value={codes[language]} compact label="Copy code" />
      </div>
      <pre>{codes[language]}</pre>
    </div>
  );
}

export function Search({
  name,
  value,
  update,
}: {
  name: string;
  value: string;
  update: (s: string) => void;
}) {
  return (
    <div className="search">
      <Icon name="search" />
      <input
        type="search"
        aria-label={name}
        placeholder={name}
        value={value}
        onChange={(e) => update(e.target.value)}
      />
    </div>
  );
}
export function Segments<T extends string>({
  name,
  options,
  value,
  update,
}: {
  name: string;
  options: readonly T[];
  value: T;
  update: (next: T) => void;
}) {
  return (
    <div className="segmented" role="group" aria-label={name}>
      {options.map((option) => (
        <button key={option} aria-pressed={value === option} onClick={() => update(option)}>
          {option}
        </button>
      ))}
    </div>
  );
}
