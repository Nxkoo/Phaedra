export type Block =
  | { type: 'h2'; text: string; id: string }
  | { type: 'p'; text: string }
  | { type: 'list'; items: string[] }
  | { type: 'note'; text: string; title: string }
  | { type: 'code'; text: string; lang: string; title?: string };
export interface Page {
  slug: string;
  title: string;
  summary: string;
  section: string;
  blocks: Block[];
}

export function esc(raw: string) {
  if (typeof raw !== 'string') throw new Error('Invalid text: ' + raw);
  return raw
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#39;');
}
const idPattern = /^[a-z0-9][a-z0-9-]*$/;
export function validate(pages: Page[]) {
  if (pages[0]?.slug !== 'getting-started') throw new Error('Getting started must be the first document');
  const ids = new Set<string>();
  for (const page of pages) {
    if (!idPattern.test(page.slug) || ids.has(page.slug))
      throw new Error('Invalid or duplicate slug: ' + page.slug);
    ids.add(page.slug);
    const sections = new Set<string>();
    for (const block of page.blocks)
      if (block.type === 'h2') {
        if (!block.id || !idPattern.test(block.id) || sections.has(block.id))
          throw new Error('Invalid or duplicate heading ID in ' + page.slug + ': ' + block.id);
        sections.add(block.id);
      }
  }
}

export function rich(raw: string) {
  return esc(raw).replace(/`([^`]+)`|\[([^\]]+)\]\(([^)]+)\)/g, (_match, code, label, url) => {
    if (code) return '<code>' + code + '</code>';
    if (!/^(?:#[a-z0-9-]+|\/(?!\/)[a-z0-9_#./-]*|https?:\/\/[^\s]+)$/.test(url))
      throw new Error('Invalid link: ' + url);
    return '<a href="' + url + '">' + label + '</a>';
  });
}
export const docsUrl = (page: Page) => '/docs/' + page.slug + '/';

export function codeBlock(source: string, title: string) {
  return (
    '<div class="snippet"><div class="snippet-label"><span>' +
    esc(title) +
    '</span><button type="button" data-copy class="js-only" aria-live="polite">Copy</button></div><pre tabindex="0"><code>' +
    esc(source) +
    '</code></pre></div>'
  );
}
function renderBlock(block: Block) {
  switch (block.type) {
    case 'h2':
      return (
        '<h2 id="' + esc(block.id) + '"><a href="#' + esc(block.id) + '">' + esc(block.text) + '</a></h2>'
      );
    case 'p':
      return '<p>' + rich(block.text) + '</p>';
    case 'note':
      return (
        '<aside class="note"><strong>' + esc(block.title) + '</strong><p>' + rich(block.text) + '</p></aside>'
      );
    case 'code':
      return codeBlock(block.text, block.title || block.lang);
    case 'list':
      return '<ul>' + block.items.map((item) => '<li>' + rich(item) + '</li>').join('') + '</ul>';
    default:
      throw new Error('Unknown documentation block: ' + JSON.stringify(block));
  }
}
export function doc(page: Page, pages: Page[]) {
  const n = pages.indexOf(page);
  const groups = [...new Set(pages.map((p) => p.section))];
  const links = groups
    .map(
      (group) =>
        '<span class="nav-label">' +
        esc(group) +
        '</span>' +
        pages
          .filter((p) => p.section === group)
          .map(
            (p) =>
              '<a href="' +
              docsUrl(p) +
              '"' +
              (p === page ? ' aria-current="page"' : '') +
              '>' +
              esc(p.title) +
              '</a>',
          )
          .join(''),
    )
    .join('');
  const pager = (to: Page | undefined, label: string) =>
    to
      ? '<a href="' + docsUrl(to) + '"><small>' + label + '</small>' + esc(to.title) + '</a>'
      : '<span></span>';
  const sections = page.blocks.filter((block) => block.type === 'h2');
  return `<main id="main" class="doc-grid shell">
    <nav aria-label="Guides" class="doc-nav">
      <details><summary>Browse docs</summary>${links}</details>
      <div>${links}</div>
    </nav>
    <article>
      <div class="eyebrow">${esc(page.section)}</div>
      <h1>${esc(page.title)}</h1>
      <p class="lead">${rich(page.summary)}</p>
      ${page.blocks.map(renderBlock).join('')}
      <nav class="pager" aria-label="Adjacent guides">${pager(pages[n - 1], '← Previous')}${pager(pages[n + 1], 'Next →')}</nav>
    </article>
    ${sections.length ? '<nav class="toc" aria-label="On this page"><span class="nav-label">On this page</span>' + sections.map((b) => '<a href="#' + b.id + '">' + esc(b.text) + '</a>').join('') + '</nav>' : ''}
  </main>`;
}

export function searchIndex(pages: Page[]) {
  return pages.flatMap((page) => {
    const records = [{ url: docsUrl(page), title: page.title, section: page.section, body: page.summary }];
    for (const block of page.blocks) {
      if (block.type === 'h2')
        records.push({
          url: docsUrl(page) + '#' + block.id,
          title: block.text,
          section: page.title,
          body: '',
        });
      else
        records[records.length - 1].body +=
          ' ' + (block.type === 'list' ? block.items.join(' ') : block.text);
    }
    return records;
  });
}
