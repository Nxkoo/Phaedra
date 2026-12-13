import { join } from 'node:path';
import { mkdir, readdir, lstat, readFile, copyFile, writeFile } from 'node:fs/promises';
import { docsUrl, doc, esc, searchIndex, validate, type Page } from './docs.ts';
import { domain, gallery, home, layout, missing } from './site.ts';

const root = join(import.meta.dir, '..');
const output = join(root, 'dist');
const { pages }: { pages: Page[] } = JSON.parse(await readFile(join(root, 'docs/content.json'), 'utf8'));
validate(pages);

const contents = new Map<string, string>();
const assets = new Map<string, string>();
const title = 'Phaedra · Local-first AI inference gateway';
const description =
  'Route OpenAI and Anthropic requests to local and authorized cloud models. Manage providers, usage limits and routing on your own machine.';
contents.set('index.html', layout(title, description, '/', home));
contents.set('404.html', layout('Page not found · Phaedra', description, '', missing));
for (const page of pages) {
  const pageHtml = layout(page.title + ' · Phaedra Docs', page.summary, docsUrl(page), doc(page, pages));
  contents.set('docs/' + page.slug + '/index.html', pageHtml);
  if (page === pages[0]) contents.set('docs/index.html', pageHtml);
}
contents.set('robots.txt', 'User-agent: *\nAllow: /\nSitemap: ' + domain + '/sitemap.xml\n');
contents.set(
  'sitemap.xml',
  '<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n' +
    ['/', ...pages.map(docsUrl)]
      .map((path) => '  <url><loc>' + esc(domain + path) + '</loc></url>')
      .join('\n') +
    '\n</urlset>\n',
);
contents.set('assets/search.json', JSON.stringify(searchIndex(pages)));
for (const name of ['mark.svg', 'gateway.svg', 'site.js', 'site.css', 'motion.js', 'motion.css', 'discoveries.js', 'discoveries.css'])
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
console.log('Built Phaedra: ' + pages.length + ' guides + homepage + 404 in website/dist');
