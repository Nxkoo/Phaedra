import { codeBlock, esc } from './docs.ts';

export const domain = 'https://phaedra.nxkoo.dev';
export const github = 'https://github.com/Nxkoo/Phaedra';
const version = 'v0.1.0-rc.1';
const release = github + '/releases/tag/' + version;

const paths = {
  search: 'M17 17l5 5M19 10.5a8.5 8.5 0 1 1-17 0 8.5 8.5 0 1 1 17 0',
  arrow: 'M4 12h15m-6-6 6 6-6 6',
  open: 'M5 19 19 5M5 5h14v14',
  download: 'M12 3v12 M7 10l5 5 5-5 M4 17v4h16v-4',
  overview: 'M3 3h7v7H3z M14 3h7v7h-7z M3 14h7v7H3z M14 14h7v7h-7z',
  providers: 'M4 4h16v6H4z M4 14h16v6H4z M7 7h.01 M7 17h.01 M11 7h6 M11 17h6',
  models: 'm12 3 9 5-9 5-9-5 9-5z M3 12l9 5 9-5 M3 16l9 5 9-5',
  playground: 'M7 5l12 7-12 7V5z',
  configuration: 'M4 7h16 M4 17h16 M9 4v6 M15 14v6',
  expand: 'M9 4H4v5m16 0V4h-5m0 16h5v-5M4 15v5h5',
  close: 'M5 5l14 14M5 19 19 5',
  menu: 'M3 6h18M3 12h18M3 18h18',
  traffic: 'M2 12h4l3-6 4 12 3-6h6',
};
const icon = (name: keyof typeof paths) =>
  `<svg width="18" height="18" aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linejoin="round" stroke-linecap="round"><path d="${paths[name]}"/></svg>`;

const brand =
  '<a class="brand" href="/" aria-label="Phaedra home"><img class="brand-lockup" src="/assets/lockup.svg" width="139" height="28" alt=""></a>';
const nav = (isDoc: boolean) =>
  `<a href="/#console">Console</a><a href="/#connect">Integrations</a><a href="/docs/getting-started/"${isDoc ? ' aria-current="true"' : ''}>Docs</a>`;
const search = `<dialog id="search" aria-label="Search documentation">
  <form method="dialog">
    <label for="query">${icon('search')}</label>
    <input id="query" type="search" role="searchbox" aria-label="Search documentation" placeholder="Search documentation…" autocomplete="off" autofocus>
    <button type="submit" aria-label="Close search">Esc</button>
  </form>
  <p id="matches" role="status"></p>
  <div id="results"></div>
</dialog>`;

export function layout(title: string, description: string, route: string, content: string) {
  const isDoc = route.startsWith('/docs/');
  return `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <meta name="color-scheme" content="dark">
  <meta name="theme-color" content="#0d0f12">
  <meta name="referrer" content="no-referrer">
  <meta http-equiv="Content-Security-Policy" content="default-src 'self'; object-src 'none'; base-uri 'none'; form-action 'none'">
  <title>${esc(title)}</title>
  <meta name="description" content="${esc(description)}">
  ${route ? '<link rel="canonical" href="' + domain + route + '">' : '<meta name="robots" content="noindex">'}
  <meta property="og:type" content="website">
  <meta property="og:site_name" content="Phaedra">
  <meta property="og:title" content="${esc(title)}">
  <meta property="og:description" content="${esc(description)}">
  <meta property="og:url" content="${domain + route}">
  <meta property="og:image" content="${domain}/assets/models.jpg">
  <meta property="og:image:alt" content="Phaedra model catalog with demo data">
  <link rel="icon" href="/assets/favicon.svg" type="image/svg+xml">
  <link rel="stylesheet" href="/assets/site.css">
  <link rel="stylesheet" href="/assets/motion.css">
  <script src="/assets/site.js" defer></script>
  <script src="/assets/motion.js" defer></script>
  ${route === '/' ? '<link rel="stylesheet" href="/assets/discoveries.css"><script src="/assets/discoveries.js" defer></script>' : ''}
</head>
<body${isDoc ? ' class="docs"' : ''}>
  <a class="skip" href="#main">Skip to content</a>
  <header><div class="shell top">
    ${brand}
    <nav class="desktop-links" aria-label="Main">${nav(isDoc)}</nav>
    <div class="top-right">
      <button type="button" class="search-trigger js-only" data-search aria-label="Search documentation">${icon('search')}<span>Search docs</span><kbd>/</kbd></button>
      <a class="repo" href="${github}">GitHub ${icon('open')}</a>
      <details class="mobile-menu">
        <summary aria-label="Menu">${icon('menu')}</summary>
        <nav aria-label="Main">${nav(isDoc)}<a href="${github}">GitHub ${icon('open')}</a><a href="${release}">Download ${icon('download')}</a></nav>
      </details>
    </div>
  </div></header>
  ${content}
  <footer><div class="shell foot">
    ${brand}
    <span>By <a href="https://github.com/Nxkoo">Nxkoo</a> · <a href="${github}/blob/main/LICENSE">MIT license</a></span>
    <nav aria-label="Footer"><a href="/docs/getting-started/">Documentation</a><a href="${github}/releases">Releases</a><a href="${github}/issues">Issues</a><a href="${github}">GitHub ${icon('open')}</a></nav>
  </div></footer>
  ${search}
</body>
</html>`;
}

export const gallery = {
  models: ['Routing', 'Follow model IDs, declared capabilities and virtual route order.'],
  providers: ['Providers', 'Review each provider’s local usage counters and limits.'],
  playground: ['Request Lab', 'Authorize one request and inspect its route, status and reported usage.'],
  configuration: ['Settings', 'Validate and export a safe configuration draft.'],
  overview: ['Operations', 'Check gateway capacity, recent activity and provider outcomes.'],
  traffic: ['Traffic', 'Inspect optional gateway-wide metadata separately from browser history.'],
} as const;
const screenshots = Object.entries(gallery) as [keyof typeof gallery, readonly [string, string]][];
function consoleTour() {
  return `<section id="console" aria-labelledby="tour-title" class="band">
    <div class="shell">
      <div class="section-title"><h2 id="tour-title">Inside the console</h2>
        <a class="inline" href="/docs/console/">Console guide ${icon('arrow')}</a></div>
      <div class="gallery" data-switcher>
        <div class="switcher screens js-only" aria-label="Console screenshots">
          ${screenshots.map(([slug, [name]]) => `<button type="button" aria-controls="screen-${slug}">${icon(slug)}${name}</button>`).join('')}
        </div>
        ${screenshots
          .map(
            ([slug, [name, description]]) => `<figure id="screen-${slug}">
          <a class="shot" href="/assets/${slug}.jpg" aria-label="Enlarge ${name} screenshot">
            <img src="/assets/${slug}.jpg" loading="lazy" width="1618" height="928" alt="${name} screen of the Phaedra console using test providers">
            <span>${icon('expand')}</span>
          </a>
          <figcaption><span>${description}</span><small>Development console preview · Demo data</small></figcaption>
        </figure>`,
          )
          .join('')}
      </div>
      <dialog id="viewer" aria-label="Console screenshot"><form method="dialog"><span></span><a href="/assets/models.jpg">Full size ${icon('open')}</a><button aria-label="Close screenshot">${icon('close')}</button></form><img alt=""></dialog>
    </div>
  </section>`;
}

const examples = [
  [
    'OpenAI',
    'Python',
    `import os
from openai import OpenAI

client = OpenAI(
    base_url="http://127.0.0.1:8787/v1",
    api_key=os.environ["PHAEDRA_TOKEN"],
)

reply = client.chat.completions.create(
    model="phaedra/local",
    messages=[{"role": "user", "content": "Hello!"}],
)
print(reply.choices[0].message.content)`,
  ],
  [
    'Anthropic',
    'Python',
    `import os
from anthropic import Anthropic

client = Anthropic(
    base_url="http://127.0.0.1:8787",
    api_key=os.environ["PHAEDRA_TOKEN"],
)

reply = client.messages.create(
    model="phaedra/local", max_tokens=256,
    messages=[{"role": "user", "content": "Hello!"}],
)
print(reply.content[0].text)`,
  ],
  [
    'cURL',
    'Shell',
    `curl http://127.0.0.1:8787/v1/chat/completions \\
  -H "Authorization: Bearer $PHAEDRA_TOKEN" \\
  -H "Content-Type: application/json" \\
  -d '{
    "model": "phaedra/local",
    "messages": [
      {"role": "user", "content": "Hello!"}
    ]
  }'`,
  ],
];
function connect() {
  return `<section id="connect" aria-labelledby="connect-title" class="band">
    <div class="shell bridge">
      <div class="explain">
        <h2 id="connect-title">Keep your SDK.</h2>
        <p>Point your client at Phaedra and use a model ID from the console. Choose a specific model or let a route pick one for each request.</p>
        <p>These examples need a gateway token in <code>PHAEDRA_TOKEN</code> and a free local model eligible for <code>phaedra/local</code>.</p>
        <a class="inline" href="/docs/first-request/">Make your first request ${icon('arrow')}</a>
      </div>
      <div class="samples" data-switcher>
        <div class="switcher js-only" aria-label="Client example">
          ${examples.map(([name], index) => `<button type="button" aria-controls="sample-${index}">${name}</button>`).join('')}
        </div>
        ${examples.map(([name, lang, source], index) => `<div id="sample-${index}">${codeBlock(source, name + ' · ' + lang)}</div>`).join('')}
      </div>
    </div>
  </section>`;
}
const links = [
  ['routing', 'Model routing', 'Choose providers by capability and control when cloud fallback is allowed.'],
  [
    'configuration',
    'Usage limits',
    'Set daily and per-minute limits, queue requests and cap parallel calls.',
  ],
  [
    'security',
    'Local access',
    'Keep your gateway on loopback. Request logs omit prompt and completion text.',
  ],
];
export const home = `<main id="main">
  <div class="shell hero">
    <div>
      <a class="version" href="${release}"><span>${version}</span> Early access ${icon('open')}</a>
      <h1>One gateway for<br>your AI models.</h1>
      <p>Route requests to local and cloud models from your own machine. Connect with the OpenAI or Anthropic SDK and manage usage in one place.</p>
      <div class="actions">
        <a class="button primary" href="${release}">${icon('download')} Download</a>
        <a class="button" href="/docs/getting-started/">Quickstart ${icon('arrow')}</a>
      </div>
      <small>Windows x64 · macOS Apple silicon · Linux x64</small>
    </div>
    <span class="art"><img src="/assets/gateway.svg" width="620" height="476" alt="" fetchpriority="high"></span>
  </div>
  ${consoleTour()}
  ${connect()}
  <section class="band" aria-label="Explore the gateway">
    <div class="shell more">
      ${links.map(([slug, title, text]) => `<a href="/docs/${slug}/"><h3>${title} ${icon('arrow')}</h3><p>${text}</p></a>`).join('')}
    </div>
  </section>
</main>`;
export const missing = `<main id="main" class="shell lost"><div class="eyebrow">404</div><h1>Page not found</h1><p>The requested page is not available. Try searching the docs or return to Phaedra.</p>
  <div class="actions"><a class="button primary" href="/">Back home</a><a class="button" href="/docs/getting-started/">Read the docs ${icon('arrow')}</a></div></main>`;
