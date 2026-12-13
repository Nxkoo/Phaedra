import { afterAll, beforeAll, describe, expect, test } from 'bun:test';
import { readdir } from 'node:fs/promises';
import { join } from 'node:path';
import { rich, validate, type Page } from '../src/docs.ts';
import { serve } from '../src/preview.ts';
import { domain, metadata } from '../src/metadata.ts';
import { gallery } from '../src/site.ts';
import content from '../docs/content.json';

const output = join(import.meta.dir, '../dist');
let server: ReturnType<typeof serve>;
beforeAll(async () => {
  const build = Bun.spawn([process.execPath, 'run', 'src/build.ts'], {
    cwd: join(import.meta.dir, '..'),
    stdout: 'inherit',
    stderr: 'inherit',
  });
  if ((await build.exited) !== 0) throw new Error('Static site build failed.');
  server = serve(0);
});
const url = (path: string) => new URL(path, server.url);
const html = async (route: string) => await (await fetch(url(route))).text();
const docs = content.pages.map((page) => '/docs/' + page.slug + '/');
const routes = ['/', '/docs/', ...docs];
const urls = [...routes, '/404.html'];
afterAll(() => {
  server?.stop(true);
});

describe('public output', () => {
  test('contains only complete pages, selected public assets and metadata', async () => {
    const files = (await readdir(output, { recursive: true, withFileTypes: true })).filter((f) => f.isFile());
    const expected = new Set([
      '404.html',
      'index.html',
      'docs/index.html',
      ...docs.map((path) => path.slice(1) + 'index.html'),
      'sitemap.xml',
      'robots.txt',
      ...[
        'search.json',
        'mark.svg',
        'share.png',
        'favicon.svg',
        'lockup.svg',
        'gateway.svg',
        'site.js',
        'site.css',
        'motion.js',
        'motion.css',
        'discoveries.js',
        'discoveries.css',
        ...Object.keys(gallery).map((key) => key + '.jpg'),
      ].map((name) => 'assets/' + name),
    ]);
    const actual = files.map((f) =>
      join(f.parentPath, f.name)
        .slice(output.length + 1)
        .replaceAll('\\', '/'),
    );
    expect(actual.sort()).toEqual([...expected].sort());
    for (const filename of actual) expect((await fetch(url('/' + filename))).ok).toBeTrue();
    const sitemap = await html('/sitemap.xml');
    const locations = [...sitemap.matchAll(/<loc>([^<]+)<\/loc>/g)].map((match) => match[1]);
    expect(locations.sort()).toEqual(routes.map((path) => domain + path).sort());
    expect(await html('/robots.txt')).toContain(domain + '/sitemap.xml');
  });
  test('each sitemap entry has a unique title, description and matching search and share URLs', async () => {
    const titles = new Set<string>();
    const descriptions = new Set<string>();
    for (const path of routes) {
      const response = await fetch(url(path), { redirect: 'manual' });
      expect(response.status).toBe(200);
      const body = await response.text();
      const one = (pattern: RegExp) => {
        const matches = [...body.matchAll(pattern)];
        expect(matches.length).toBe(1);
        return matches[0][1];
      };
      const title = one(/<title>([^<]+)<\/title>/g);
      const description = one(/<meta name="description" content="([^"]+)">/g);
      titles.add(title);
      descriptions.add(description);
      expect(one(/<link rel="canonical" href="([^"]+)">/g)).toBe(domain + path);
      expect(body).not.toMatch(/<meta name="robots"[^>]*noindex/);
      expect(body).toContain(`<meta property="og:url" content="${domain + path}">`);
      expect(body).toContain('<meta name="twitter:card" content="summary_large_image">');
      for (const tag of ['property="og:', 'name="twitter:']) {
        expect(body).toContain(`<meta ${tag}title" content="${title}">`);
        expect(body).toContain(`<meta ${tag}description" content="${description}">`);
        expect(body).toContain(`<meta ${tag}image" content="${domain}/assets/share.png">`);
      }
      expect(body).toContain('<meta property="og:image:width" content="1200">');
      expect(body).toContain('<meta property="og:image:height" content="630">');
      const data = JSON.parse(one(/<script type="application\/ld\+json">([^<]+)<\/script>/g));
      expect(data['@context']).toBe('https://schema.org');
      expect(data.url).toBe(domain + path);
      if (path === '/') {
        expect(data['@type']).toBe('WebSite');
        expect(data.name).toBe('Phaedra');
        expect(body).toContain('href="/docs/"');
      } else {
        const guide = content.pages.find((page) => '/docs/' + page.slug + '/' === path);
        expect(data['@type']).toBe(guide ? 'WebPage' : 'CollectionPage');
        expect(data.breadcrumb['@type']).toBe('BreadcrumbList');
        const trail = [
          { name: 'Phaedra', path: '/' },
          { name: 'Docs', path: '/docs/' },
          ...(guide ? [{ name: guide.title, path }] : []),
        ];
        expect(data.breadcrumb.itemListElement).toEqual(
          trail.map(({ name, path }, i) => ({
            '@type': 'ListItem',
            position: i + 1,
            name,
            item: domain + path,
          })),
        );
        expect(body).toContain('aria-label="Breadcrumb"');
      }
    }
    expect(titles.size).toBe(routes.length);
    expect(descriptions.size).toBe(routes.length);
    const card = await fetch(url('/assets/share.png'));
    expect(card.headers.get('content-type')).toContain('image/png');
    const bytes = new DataView(await card.arrayBuffer());
    expect(bytes.getUint32(0)).toBe(0x89504e47);
    expect(bytes.getUint32(16)).toBe(1200);
    expect(bytes.getUint32(20)).toBe(630);
  });

  test('the directory links to each guide and preserves all installation bookmarks', async () => {
    const body = await html('/docs/');
    const links = [...body.matchAll(/class="guide-link" href="([^"]+)"/g)].map((match) => match[1]);
    expect(links.sort()).toEqual([...docs].sort());
    for (const block of content.pages[0].blocks) {
      if (block.type === 'h2') expect(body).toContain(`id="${block.id}" href="${docs[0]}#${block.id}"`);
    }
  });

  test('a guide summary cannot close the structured data block', () => {
    const description = '</script><script>alert(1)</script> & "test"';
    const markup = metadata('Title', description, '/docs/');
    expect(markup.match(/<\/script>/gi)).toHaveLength(1);
    expect(markup).not.toContain('<script>');
    const record = markup.match(/<script type="application\/ld\+json">([^<]+)<\/script>/);
    expect(JSON.parse(record![1]).description).toBe(description);
  });

  test('reports 404 for missing and non-public resources; accepts clean routes', async () => {
    for (const path of [
      '/missing',
      '/docs/missing/',
      '/gateway.json',
      '/state/',
      '/package.json',
      '/assets/../.env',
      '/docs/content.json',
      '/src/site.ts',
    ]) {
      const response = await fetch(url(path));
      expect(response.status).toBe(404);
      const body = await response.text();
      expect(body).toContain('Page not found');
      expect(body).toContain('<meta name="robots" content="noindex">');
      expect(body).not.toMatch(/rel="canonical"|property="og:|name="twitter:|application\/ld\+json/);
    }
    expect((await fetch(url('/docs/getting-started'), { redirect: 'manual' })).status).toBe(308);
    expect((await fetch(url('/docs'), { redirect: 'manual' })).status).toBe(308);
    expect((await fetch(url('/'), { method: 'POST' })).status).toBe(405);
  });

  test('all local links, section targets, release URLs, copy sources and page IDs are valid', async () => {
    const targets = new Map<string, Set<string>>();
    const links: URL[] = [];
    for (const path of urls) {
      const body = await html(path);
      expect(body.match(/<h1>/g)?.length).toBe(1);
      expect(body).toContain("content=\"default-src 'self'");
      expect(body).not.toContain('https://github.com/Nxkoo/Phaedra/releases/latest');
      expect(body).not.toMatch(/<script[^>]+src="https?:|<img[^>]+src="https?:/i);
      const ids = [...body.matchAll(/\bid="([^"]+)"/g)].map((match) => match[1]);
      expect(new Set(ids).size).toBe(ids.length);
      targets.set(path, new Set(ids));
      for (const [, ref] of body.matchAll(/\b(?:href|src)="([^"]+)"/g)) {
        const link = new URL(ref, url(path));
        if (link.origin === server.url.origin) links.push(link);
        else expect(link.protocol).toBe('https:');
      }
      for (const [, id] of body.matchAll(/aria-controls="([^"]+)"/g)) expect(ids).toContain(id);
      if (path === '/') expect(body).toContain('https://github.com/Nxkoo/Phaedra/releases/tag/v0.1.0-rc.1');
    }
    for (const link of links) {
      if (!targets.has(link.pathname)) expect((await fetch(link)).status).toBe(200);
      if (link.hash) expect(targets.get(link.pathname)?.has(link.hash.slice(1))).toBeTrue();
    }
    const index = (await (await fetch(url('/assets/search.json'))).json()) as { url: string }[];
    for (const entry of index) {
      const target = url(entry.url);
      expect(targets.has(target.pathname)).toBeTrue();
      if (target.hash) expect(targets.get(target.pathname)?.has(target.hash.slice(1))).toBeTrue();
    }
    expect(index.filter((row) => !row.url.includes('#')).map((row) => row.url)).toEqual(docs);
  });

  test('structured text escapes markup; invalid URLs and ambiguous slugs fail the build', () => {
    expect(rich('<b> & `<script>`')).toBe('&lt;b&gt; &amp; <code>&lt;script&gt;</code>');
    expect(() => rich('[invalid](javascript:alert)')).toThrow();
    expect(() => rich('[invalid](//test.invalid)')).toThrow();
    const first = content.pages[0] as Page;
    expect(() => validate([{ ...first, headline: '  ' }])).toThrow();
    expect(() => validate([first, first])).toThrow();
    expect(() => validate([first, { ...first, slug: '../../public' }])).toThrow();
  });
});
