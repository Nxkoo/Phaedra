import { afterAll, beforeAll, describe, expect, test } from 'bun:test';
import { readdir } from 'node:fs/promises';
import { join } from 'node:path';
import { rich, validate, type Page } from '../src/docs.ts';
import { serve } from '../src/preview.ts';
import { domain, gallery } from '../src/site.ts';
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
const urls = ['/', '/docs/', ...docs, '/404.html'];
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
    for (const route of ['/', ...docs]) expect(sitemap).toContain('<loc>' + domain + route + '</loc>');
    expect(sitemap).not.toContain('404');
    expect(await html('/robots.txt')).toContain(domain + '/sitemap.xml');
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
      expect(await response.text()).toContain('Page not found');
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
    expect(() => validate([first, first])).toThrow();
    expect(() => validate([first, { ...first, slug: '../../public' }])).toThrow();
  });
});
