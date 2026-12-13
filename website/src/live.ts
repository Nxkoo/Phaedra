import { readFile, readdir, stat } from 'node:fs/promises';
import { join, resolve } from 'node:path';

const source = process.argv[2] ? resolve(process.argv[2]) : resolve(import.meta.dir, '..');
const root = join(source, 'dist');
const port = Number(process.argv[3] ?? 4174);
if (!Number.isInteger(port) || port < 1024 || port > 65535) throw new Error('Invalid preview port.');
const host = '127.0.0.1';
const buildPath = join(source, 'src', 'build.ts');
if (!(await Bun.file(buildPath).exists())) throw new Error('Run from a Phaedra website source folder.');

async function scan(dir: string): Promise<string[]> {
  const entries = await readdir(dir, { withFileTypes: true });
  const rows: string[] = [];
  for (const e of entries) {
    const p = join(dir, e.name);
    if (e.isDirectory() && !e.isSymbolicLink()) rows.push(...await scan(p));
    else if (e.isFile()) { const s = await stat(p); rows.push(p + '|' + s.size + '|' + s.mtimeMs); }
  }
  return rows.sort();
}

let running = false;
let signature = '';
let version = 'initial';
let failed = false;
async function refresh() {
  if (running) return;
  running = true;
  try {
    const next = (await Promise.all(['assets', 'src', 'docs', '../docs/screenshots'].map(d => scan(join(source, d))))).flat().join('\n');
    if (next === signature) return;
    signature = next;
    const child = Bun.spawn([process.execPath, 'run', 'src/build.ts'], {cwd: source, stdout: 'inherit', stderr: 'inherit'});
    failed = (await child.exited) !== 0;
    if (!failed) version = String(Date.now());
  } catch (e) {
    failed = true;
    console.warn(String(e));
  } finally { running = false; }
}
await refresh();
setInterval(() => void refresh(), 900);
const js = "const current=document.currentScript?.dataset.revision;setInterval(async()=>{try{const r=await fetch('/__dev-revision',{cache:'no-store'});if(r.ok&&(await r.text())!==current)location.reload()}catch{}},1000);";
const standard = {'Cache-Control':'no-store','X-Content-Type-Options':'nosniff','Cross-Origin-Resource-Policy':'same-origin'};
const server = Bun.serve({
  hostname:host, port,
  async fetch(req) {
    if (req.headers.get('host') !== host + ':' + port && req.headers.get('host') !== 'localhost:' + port) return new Response(null,{status:403,headers:standard});
    if (req.headers.get('sec-fetch-site') === 'cross-site' && req.headers.get('sec-fetch-mode') !== 'navigate') return new Response(null,{status:403,headers:standard});
    if (!['GET','HEAD'].includes(req.method)) return new Response(null,{status:405,headers:standard});
    const {pathname:p}=new URL(req.url);
    if (p==='/__dev-revision') return new Response(version,{headers:standard});
    if (p==='/__dev-reload.js') return new Response(js,{headers:{...standard,'Content-Type':'text/javascript; charset=utf-8'}});
    const nav=/^\/(?:docs(?:\/[a-z0-9-]+)?)?$/.test(p)||/^\/docs\/(?:[a-z0-9-]+\/)?$/.test(p);
    const allowed=/^\/(?:assets\/[a-z0-9-]+\.(?:svg|jpg|jpeg|webp|png|js|css|json)|sitemap\.xml|robots\.txt|404\.html)$/.test(p);
    const f=Bun.file(join(root, p==='/' ? 'index.html' : nav ? p.replace(/\/$/,'')+'/index.html' : allowed ? p : '404.html'));
    if (!(await f.exists())) {
      if (p==='/') return new Response('<!doctype html><html lang="en"><meta charset="utf-8"><title>Phaedra preview</title><body><h1>Phaedra preview</h1><p>Waiting for the first complete build.</p><script src="/__dev-reload.js" data-revision="'+version+'"></script></body></html>',{status:503,headers:{...standard,'Content-Type':'text/html; charset=utf-8','X-Preview-Status':failed?'build-failed':'building'}});
      return new Response(null,{status:404,headers:standard});
    }
    const status=nav||allowed?200:404;
    if (nav||p==='/404.html'||!allowed) {
      const h=await f.text();
      return new Response(req.method==='HEAD'?null:h.replace(/<\/body>/i,'<script src="/__dev-reload.js" data-revision="'+version+'"></script></body>'),{status,headers:{...standard,'Content-Type':'text/html; charset=utf-8'}});
    }
    return new Response(req.method==='HEAD'?null:f,{status,headers:{...standard,'Content-Type':f.type||'application/octet-stream'}});
  }
});
console.info('Phaedra live preview: '+server.url);
