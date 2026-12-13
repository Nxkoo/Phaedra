import { join } from 'node:path';
import { existsSync } from 'node:fs';

const root = join(import.meta.dir, '../dist');

export function serve(port = 4173) {
  if (!existsSync(join(root, 'index.html'))) throw new Error('Run bun run build first.');
  return Bun.serve({
    hostname: '127.0.0.1',
    port,
    async fetch(request) {
      const { pathname } = new URL(request.url);
      if (!['GET', 'HEAD'].includes(request.method)) return new Response(null, { status: 405 });
      // Serve only generated routes and named public assets. Never expose a checkout.
      const route = /^\/(docs\/(?:[a-z0-9-]+\/)?)?(?:index\.html)?$/.test(pathname);
      const asset = /^\/(assets\/[a-z0-9-]+\.(svg|jpg|png|js|css|json)|sitemap\.xml|robots\.txt|404\.html)$/.test(
        pathname,
      );
      const file = Bun.file(join(root, pathname, pathname.endsWith('/') ? 'index.html' : ''));
      if ((route || asset) && (await file.exists())) return new Response(file);
      if (/^\/docs(?:\/[a-z0-9-]+)?$/.test(pathname) && existsSync(join(root, pathname, 'index.html'))) {
        return new Response(null, { status: 308, headers: { Location: pathname + '/' } });
      }
      return new Response(Bun.file(join(root, '404.html')), { status: 404 });
    },
  });
}
if (import.meta.main) {
  const server = serve();
  console.info('Phaedra preview: ' + server.url + ' (Ctrl+C to stop)');
}
