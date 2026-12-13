import assert from 'node:assert/strict';
import { mkdir } from 'node:fs/promises';
import { join } from 'node:path';
import { chromium } from 'playwright';
import content from '../docs/content.json';
import { serve } from '../src/preview.ts';

// Headless, synthetic browsing of the static output only. No provider or gateway needed.
const browser = await chromium.launch({
  headless: true,
  channel: process.env.PHAEDRA_BROWSER_CHANNEL || undefined,
});
const server = serve(0);
const folder = join(import.meta.dir, '../../dist/website-check');
const problems: string[] = [];
const widths = [320, 390, 768, 1024, 1440];

try {
  await mkdir(folder, { recursive: true });
  const context = await browser.newContext({ baseURL: server.url.origin });
  // Never write to the developer’s real clipboard during a browser check.
  await context.addInitScript(() => {
    Object.defineProperty(navigator, 'clipboard', {
      value: {
        writeText: async (text: string) => {
          document.documentElement.setAttribute('data-test-clipboard', text);
        },
      },
    });
  });
  await context.route('**/*', (route) => {
    const url = new URL(route.request().url());
    if (url.origin === server.url.origin) return route.continue();
    problems.push('Unexpected network request: ' + url.origin);
    return route.abort();
  });
  const page = await context.newPage();
  page.setDefaultTimeout(6000);
  page.on('pageerror', (error) => problems.push(error.message));
  page.on('console', (message) => {
    if (message.type() === 'error') problems.push(message.text());
  });
  for (const width of widths) {
    await page.setViewportSize({ width, height: width < 600 ? 844 : 960 });
    for (const path of ['/', '/docs/', ...content.pages.map((page) => '/docs/' + page.slug + '/')]) {
      const response = await page.goto(path);
      assert.equal(response?.status(), 200);
      const layout = await page.evaluate(() => {
        const root = document.documentElement;
        const overflow = Array.from(
          document.querySelectorAll('article, pre, .snippet, .hero, .top, .foot, .switcher'),
        )
          .filter((el) => el.scrollWidth > el.clientWidth + 1)
          .map((el) => el.className || el.tagName);
        return { width: root.clientWidth, actual: root.scrollWidth, overflow };
      });
      assert.equal(layout.width, layout.actual, path + ' at ' + width + ': ' + JSON.stringify(layout));
      assert.equal(layout.overflow.length, 0, path + ' at ' + width + ': ' + JSON.stringify(layout));
      if ((width === 1440 || width === 390) && ['/', '/docs/', '/docs/getting-started/'].includes(path)) {
        const label = path === '/' ? 'home' : path === '/docs/' ? 'directory' : 'docs';
        await page.screenshot({ path: join(folder, label + '-' + width + '.png') });
      }
    }
  }
  await page.goto('/docs/#install');
  await page.waitForURL('**/docs/getting-started/#install');
  await page.locator('.crumbs a[href="/docs/"]').click();
  assert.equal(new URL(page.url()).pathname, '/docs/');
  await page.goto('/docs/#prerequisites');
  await page.waitForURL('**/docs/getting-started/#prerequisites');
  await page.locator('.crumbs a[href="/docs/"]').click();
  await page.locator('.guide-link[href="/docs/api/"]').click();
  assert.equal(new URL(page.url()).pathname, '/docs/api/');
  await page.goto('/');
  await page.getByRole('link', { name: 'Console', exact: true }).click();
  assert.equal(new URL(page.url()).hash, '#console');
  for (const name of ['Providers', 'Request Lab', 'Settings', 'Operations', 'Traffic', 'Routing']) {
    await page.getByRole('tab', { name, exact: true }).click();
    const shot = page.locator('.shot:visible');
    assert.match((await shot.getAttribute('aria-label')) || '', new RegExp(name));
    await shot.click();
    const viewer = page.locator('#viewer');
    assert(await viewer.isVisible());
    await viewer.locator('img').evaluate(async (image) => {
      await (image as HTMLImageElement).decode();
    });
    await page.keyboard.press('Escape');
    assert(!(await viewer.isVisible()));
  }
  await page.getByRole('tab', { name: 'Routing', exact: true }).press('ArrowRight');
  assert.equal(await page.getByRole('tab', { name: 'Providers' }).getAttribute('aria-selected'), 'true');
  await page.goto('/#connect');
  for (const name of ['Anthropic', 'cURL', 'OpenAI']) {
    await page.getByRole('tab', { name, exact: true }).click();
    const snippet = page.locator('.samples .snippet:visible');
    const source = await snippet.locator('code').textContent();
    assert(source?.includes('phaedra/local'));
    await snippet.locator('button').click();
    assert.equal(await page.locator('html').getAttribute('data-test-clipboard'), source);
  }
  await page.getByRole('link', { name: 'Quickstart' }).click();
  assert.equal(new URL(page.url()).pathname, '/docs/getting-started/');
  await page.locator('.toc a[href="#install"]').click();
  assert.equal(new URL(page.url()).hash, '#install');
  await page.keyboard.press('/');
  await page.locator('#query').fill('no-results-239472');
  await page.locator('#matches').filter({ hasText: 'No results' }).waitFor();
  await page.locator('#query').fill('HTTP API');
  await page.locator('#query').press('Enter');
  await page.waitForURL('**/docs/api/');
  await page.setViewportSize({ width: 390, height: 844 });
  await page.locator('.doc-nav summary').click();
  await page.locator('.doc-nav details a[href="/docs/security/"]').click();
  await page.waitForURL('**/docs/security/');
  await page.locator('.mobile-menu summary').click();
  await page.locator('.mobile-menu a[href="/#console"]').click();
  await page.waitForURL('**/#console');
  await page.locator('[data-search]').click();
  await page.locator('#query').fill('model routing');
  await page.locator('#results a').first().click();
  await page.waitForURL('**/docs/routing/');
  // Graceful failure: no clipboard access, missing search index or scripting disabled.
  await page.goto('/docs/getting-started/');
  await page.evaluate(() => {
    navigator.clipboard.writeText = async () => {
      throw new Error('Clipboard unavailable');
    };
  });
  const fallback = page.locator('[data-copy]').first();
  await fallback.click();
  assert.equal(await fallback.textContent(), 'Selected');
  assert.equal(
    await page.evaluate(() => getSelection()?.toString()),
    await page.locator('.snippet code').first().textContent(),
  );
  await page.route('**/assets/search.json', (route) => route.fulfill({ status: 200, body: 'not-json' }));
  await page.locator('[data-search]').click();
  await page.locator('#matches').filter({ hasText: 'Could not load search' }).waitFor();
  await page.locator('button[aria-label="Close search"]').click();
  assert(!(await page.locator('#search').isVisible()));

  const staticContext = await browser.newContext({
    baseURL: server.url.origin,
    javaScriptEnabled: false,
    viewport: { width: 320, height: 800 },
  });
  const plain = await staticContext.newPage();
  await plain.goto('/');
  assert.equal(await plain.locator('figure:visible').count(), 6);
  assert.equal(await plain.locator('.samples pre:visible').count(), 3);
  assert.equal(await plain.locator('[data-search]:visible').count(), 0);
  await plain.getByRole('link', { name: 'Quickstart' }).click();
  await plain.locator('.doc-nav summary').click();
  await plain.locator('.doc-nav details a[href="/docs/cli/"]').click();
  assert.equal(new URL(plain.url()).pathname, '/docs/cli/');
  await plain.locator('.crumbs a[href="/docs/"]').click();
  assert.equal(await plain.locator('.guide-link:visible').count(), content.pages.length);
  await plain.locator('.install-links a#install').click();
  assert.equal(plain.url(), server.url.origin + '/docs/getting-started/#install');
  await staticContext.close();

  assert.deepEqual(problems, []);
  console.info(
    'Passed: ' +
      (content.pages.length + 2) +
      ' pages at ' +
      widths.join(', ') +
      'px; navigation, screenshots, keyboard tabs, copy, documentation search, network isolation, clipboard fallback, unavailable search and JavaScript disabled. Captures in dist/website-check/.',
  );
} finally {
  server.stop(true);
  await browser.close();
}
