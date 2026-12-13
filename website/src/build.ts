import { join } from 'node:path';
import { mkdir, readdir, lstat, readFile, copyFile, writeFile } from 'node:fs/promises';
import { directory, docsSummary, docsUrl, doc, esc, searchIndex, validate, type Page } from './docs.ts';
import { domain } from './metadata.ts';
import { gallery, home, layout, missing } from './site.ts';

const root = join(import.meta.dir, '..');
const output = join(root, 'dist');
const { pages }: { pages: Page[] } = JSON.parse(await readFile(join(root, 'docs/content.json'), 'utf8'));
validate(pages);

const contents = new Map<string, string>();
const assets = new Map<string, string>();
const routes: string[] = [];
function publish(route: string, title: string, description: string, content: string, guide?: Page) {
  routes.push(route);
  contents.set(route.slice(1) + 'index.html', layout(title, description, route, content, guide));
}

publish(
  '/',
  'Phaedra · Local AI gateway for OpenAI and Anthropic SDKs',
  'Route requests to local and cloud models through one endpoint on your machine. Set usage limits, choose fallback models and trace requests in the console.',
  home,
);
publish('/docs/', 'Phaedra documentation', docsSummary, directory(pages));
for (const page of pages) {
  publish(docsUrl(page), page.headline + ' · Phaedra Docs', page.summary, doc(page, pages), page);
}
contents.set(
  '404.html',
  layout('Page not found · Phaedra', 'Find a Phaedra guide or return to the home page.', '', missing),
);
contents.set('robots.txt', 'User-agent: *\nAllow: /\nSitemap: ' + domain + '/sitemap.xml\n');
contents.set(
  'sitemap.xml',
  '<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n' +
    routes.map((path) => '  <url><loc>' + esc(domain + path) + '</loc></url>').join('\n') +
    '\n</urlset>\n',
);
contents.set('assets/search.json', JSON.stringify(searchIndex(pages)));
for (const name of [
  'mark.svg',
  'share.png',
  'gateway.svg',
  'site.js',
  'site.css',
  'motion.js',
  'motion.css',
  'discoveries.js',
  'discoveries.css',
])
  assets.set('assets/' + name, join(root, 'assets', name));
assets.set('assets/favicon.svg', join(root, '../brand/favicon.svg'));
assets.set('assets/lockup.svg', join(root, '../brand/lockup.svg'));
for (const key of Object.keys(gallery))
  assets.set('assets/' + key + '.jpg', join(root, '../docs/screenshots', key + '.jpg'));

// Fail closed on stale or foreign files rather than publishing or deleting them.
async function checkOutput(path = '') {
  const folder = join(output, path);
  const info = await lstat(folder).catch((error: NodeJS.ErrnoException) => {
    if (error.code !== 'ENOENT') throw error;
  });
  if (!info) return;
  if (info.isSymbolicLink() || !info.isDirectory()) throw new Error('Unsafe output: ' + folder);
  for (const entry of await readdir(folder, { withFileTypes: true })) {
    const file = path + entry.name;
    if (entry.isDirectory() && !entry.isSymbolicLink()) await checkOutput(file + '/');
    else if (
      !entry.isFile() ||
      (!contents.has(file) && !assets.has(file)) ||
      (await lstat(join(output, file))).nlink > 1
    )
      throw new Error('Unexpected output file; move it out of dist before building: ' + file);
  }
}
await checkOutput();
for (const file of [...assets.keys(), ...contents.keys()]) {
  await mkdir(join(output, file, '..'), { recursive: true });
  const source = assets.get(file);
  if (source) {
    if (!(await lstat(source)).isFile()) throw new Error('Invalid asset: ' + file);
    await copyFile(source, join(output, file));
  } else await writeFile(join(output, file), contents.get(file)!, 'utf8');
}
console.log(
  'Built Phaedra: ' + pages.length + ' guides + documentation index + homepage + 404 in website/dist',
);
