/**
 * Generates the GitHub wiki from the repository's documentation, which stays the source of truth.
 *
 *   bun scripts/wiki.ts <wiki checkout>
 *
 * Every page is rebuilt from README.md, SECURITY.md and docs/*.md: the first heading becomes
 * the page name, links between documents become wiki links, and links to other repository
 * files point at the main branch. Pages not generated here are removed from the checkout.
 */
import { existsSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join, posix } from 'node:path';

const out = process.argv[2];
if (!out || !existsSync(out)) throw Error('Usage: bun scripts/wiki.ts <wiki checkout>');

const repository = 'https://github.com/' + (process.env.GITHUB_REPOSITORY ?? 'Nxkoo/Phaedra');
const raw = repository.replace('https://github.com/', 'https://raw.githubusercontent.com/') + '/main/';
const blob = repository + '/blob/main/';

/** Wiki guides in sidebar order; each one is a repository document. */
const guides = [
  'docs/CONFIGURATION.md',
  'docs/PROVIDERS.md',
  'docs/API.md',
  'docs/ARCHITECTURE.md',
  'docs/STATE.md',
  'docs/OPENCODE.md',
  'docs/VALIDATION.md',
  'SECURITY.md',
];
const unlisted = readdirSync('docs').filter((f) => f.endsWith('.md') && !guides.includes('docs/' + f));
if (unlisted.length) throw Error('Add these documents to the wiki guides: ' + unlisted.join(', '));

const title = (source: string) => {
  const heading = readFileSync(source, 'utf8')
    .match(/^# (.+)$/m)?.[1]
    .trim();
  if (!heading) throw Error('Missing top-level heading: ' + source);
  return heading;
};
const pageOf = new Map<string, string>([['README.md', 'Home']]);
for (const source of guides)
  pageOf.set(
    source,
    title(source)
      .replace(/[^\w]+/g, '-')
      .replace(/^-|-$/g, ''),
  );

/** Rewrites one link target found in `source` for use inside the wiki. */
function target(source: string, link: string, image: boolean) {
  if (/^([a-z][a-z+.-]*:|#|\/\/)/i.test(link)) return link;
  const [path, anchor] = link.split('#', 2);
  const resolved = posix.normalize(posix.join(posix.dirname(source), path));
  const page = pageOf.get(resolved);
  if (page && !image) return page + (anchor ? '#' + anchor : '');
  return (image ? raw : blob) + resolved + (anchor ? '#' + anchor : '');
}

// A link whose text may hold one nested link or image, as in badges: [![alt](image)](link).
const LINK = /(!?)\[((?:[^[\]]|!?\[[^\]]*\]\([^)\s]*\))*)\]\(([^)\s]+)\)/g;

function convert(source: string, dropTitle: boolean) {
  const links = (text: string): string =>
    text.replace(LINK, (_, bang: string, inner: string, link: string) => {
      return bang + '[' + links(inner) + '](' + target(source, link, bang === '!') + ')';
    });
  let fenced = false;
  const lines = readFileSync(source, 'utf8').replace(/\r\n/g, '\n').split('\n');
  const body = lines.map((line) => {
    if (/^\s*(```|~~~)/.test(line)) fenced = !fenced;
    if (fenced) return line;
    return links(line).replace(/\b(src|href)="([^"]+)"/g, (_, attr: string, link: string) => {
      return attr + '="' + target(source, link, attr === 'src') + '"';
    });
  });
  // The wiki shows the page name as its title, so a matching first heading would repeat it.
  if (dropTitle) {
    const first = body.findIndex((l) => l.trim() !== '');
    if (body[first]?.startsWith('# ')) body.splice(first, body[first + 1] === '' ? 2 : 1);
  }
  return body.join('\n').trimEnd() + '\n';
}

const pages = new Map<string, string>([['Home', convert('README.md', false)]]);
for (const source of guides) pages.set(pageOf.get(source) as string, convert(source, true));

pages.set(
  '_Sidebar',
  [
    '**[Home](Home)**',
    '',
    '- [Quick start](Home#quick-start)',
    '- [Use the API](Home#use-the-api)',
    '- [CLI](Home#cli)',
    '',
    '**Guides**',
    '',
    ...guides.map((g) => '- [' + title(g) + '](' + pageOf.get(g) + ')'),
    '',
    '**Project**',
    '',
    '- [Releases](' + repository + '/releases)',
    '- [Changelog](' + blob + 'CHANGELOG.md)',
    '- [Contributing](' + blob + 'CONTRIBUTING.md)',
    '',
  ].join('\n'),
);
pages.set(
  '_Footer',
  'Generated from the [repository documentation](' +
    repository +
    '/tree/main/docs): edit the files there, not this wiki. [MIT](' +
    blob +
    'LICENSE) © Nxkoo\n',
);

for (const file of readdirSync(out))
  if (file.endsWith('.md') && !pages.has(file.slice(0, -3))) rmSync(join(out, file));
for (const [name, content] of pages) writeFileSync(join(out, name + '.md'), content);
console.log('Wrote ' + pages.size + ' wiki pages to ' + out);
