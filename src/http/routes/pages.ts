import { Hono } from 'hono';
import { join } from 'node:path';
import { openApiDocument } from '../openapi.ts';
import { json } from '../respond.ts';

const CONSOLE_CSP =
  "default-src 'none'; script-src 'self'; style-src 'self'; connect-src 'self'; img-src 'self' data:; base-uri 'none'; frame-ancestors 'none'; form-action 'none'";
// The reference injects its styles at runtime, so styles need 'unsafe-inline'. Scripts stay 'self',
// and connect-src 'self' blocks any request to third parties (telemetry, proxies, AI features).
const DOCS_CSP =
  "default-src 'none'; script-src 'self'; style-src 'self' 'unsafe-inline'; connect-src 'self'; img-src 'self' data:; base-uri 'none'; frame-ancestors 'none'; form-action 'none'";

const pageHeaders = (csp: string) => ({
  'cache-control': 'no-store',
  'content-security-policy': csp,
  'x-content-type-options': 'nosniff',
  'referrer-policy': 'no-referrer',
});

async function serveFile(root: string, name: string | null, csp: string): Promise<Response> {
  const headers = pageHeaders(csp);
  if (!name) return new Response('Not found', { status: 404, headers });
  const file = Bun.file(join(root, name));
  if (!(await file.exists()))
    return new Response('Phaedra web assets are not built. Run bun run build:ui.', { status: 503, headers });
  return new Response(file, {
    headers: { ...headers, 'content-type': file.type || 'application/octet-stream' },
  });
}

/** The built console (`dist/dashboard`): its HTML shell and hashed assets. */
export function consoleRoutes(root: string) {
  const asset = (path: string) =>
    /^\/assets\/[A-Za-z0-9_.-]+\.(?:js|css|svg|png|woff2)$/.test(path) ? path.slice(1) : null;
  return new Hono()
    .get('/', () => serveFile(root, 'index.html', CONSOLE_CSP))
    .get('/assets/*', (ctx) => serveFile(root, asset(ctx.req.path), CONSOLE_CSP));
}

const DOCS_HTML = `<!doctype html>
<html lang="en" class="dark-mode">
  <head>
    <meta charset="utf-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1" />
    <meta name="color-scheme" content="dark light" />
    <title>Phaedra API reference</title>
  </head>
  <body>
    <div id="app"></div>
    <script src="/docs/scalar.js"></script>
    <script src="/docs/init.js"></script>
  </body>
</html>
`;

// Matches the console palette (ui/src/styles.css): neutral greys, no brand hue.
const THEME = `
:root {
  --scalar-font: Inter, ui-sans-serif, system-ui, -apple-system, BlinkMacSystemFont, 'Segoe UI', sans-serif;
  --scalar-font-code: 'SFMono-Regular', Consolas, 'Liberation Mono', monospace;
  --scalar-radius: 6px;
  --scalar-radius-lg: 8px;
}
.dark-mode {
  --scalar-background-1: #101010;
  --scalar-background-2: #161616;
  --scalar-background-3: #222222;
  --scalar-background-accent: #2a2a2a;
  --scalar-border-color: #2c2c2c;
  --scalar-color-1: #ededed;
  --scalar-color-2: #a0a0a0;
  --scalar-color-3: #797979;
  --scalar-color-accent: #ededed;
  --scalar-button-1: #ededed;
  --scalar-button-1-color: #101010;
  --scalar-button-1-hover: #d0d0d0;
  --scalar-sidebar-background-1: #101010;
  --scalar-sidebar-border-color: #2c2c2c;
  --scalar-sidebar-color-1: #ededed;
  --scalar-sidebar-color-2: #a0a0a0;
  --scalar-sidebar-color-active: #ededed;
  --scalar-sidebar-item-hover-background: #1c1c1c;
  --scalar-sidebar-item-active-background: #222222;
  --scalar-sidebar-search-background: #161616;
  --scalar-sidebar-search-border-color: #2c2c2c;
  --scalar-scrollbar-color: #454545;
  --scalar-scrollbar-color-active: #686868;
}
`;

// Everything that could reach a third party is switched off; the CSP enforces it anyway.
const DOCS_INIT = `Scalar.createApiReference('#app', ${JSON.stringify(
  {
    url: '/openapi.json',
    darkMode: true,
    theme: 'default',
    customCss: THEME,
    layout: 'modern',
    telemetry: false,
    showDeveloperTools: 'never',
    agent: { disabled: true },
    mcp: { disabled: true },
    documentDownloadType: 'json',
    defaultHttpClient: { targetKey: 'shell', clientKey: 'curl' },
    authentication: { preferredSecurityScheme: 'bearerAuth' },
    metaData: { title: 'Phaedra API reference' },
  },
  null,
  2,
)});
`;

/** The OpenAPI document and a self-hosted Scalar API reference (no CDN, works offline). */
export function docsRoutes(root: string) {
  const document = openApiDocument();
  return new Hono()
    .get('/openapi.json', () => json(200, document))
    .get(
      '/docs',
      () => new Response(DOCS_HTML, { headers: { ...pageHeaders(DOCS_CSP), 'content-type': 'text/html' } }),
    )
    .get(
      '/docs/init.js',
      () =>
        new Response(DOCS_INIT, {
          headers: { ...pageHeaders(DOCS_CSP), 'content-type': 'text/javascript' },
        }),
    )
    .get('/docs/scalar.js', () => serveFile(root, 'docs/scalar.js', DOCS_CSP));
}
