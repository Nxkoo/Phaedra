import assert from 'node:assert/strict';
import { mkdirSync } from 'node:fs';
import { chromium, type Page } from 'playwright';
import { createGateway } from '../src/http/app.ts';

const token = 'fixture-ui-token-not-a-real-secret';
let calls = 0;
let lastMaxTokens: number | undefined;
const upstream = Bun.serve({
  hostname: '127.0.0.1',
  port: 0,
  fetch: async (request) => {
    calls++;
    const body = (await request.json()) as { model: string; max_tokens?: number };
    lastMaxTokens = body.max_tokens;
    if (body.model === 'reject') {
      return Response.json({ error: { message: 'Fixture failure' } }, { status: 400 });
    }
    return Response.json({
      model: 'fixture-resolved-model',
      choices: [{ message: { role: 'assistant', content: 'Fixture response' }, finish_reason: 'stop' }],
      usage: { prompt_tokens: 4, completion_tokens: 2, total_tokens: 6 },
    });
  },
});
const gateway = createGateway({
  token,
  providers: [
    {
      id: 'fixture',
      type: 'openai',
      baseUrl: 'http://127.0.0.1:' + upstream.port + '/v1',
      models: ['example-model', 'reject'],
      free: true,
      localInference: true,
      capabilities: { jsonSchema: true },
    },
  ],
});
const server = Bun.serve({ hostname: '127.0.0.1', port: 0, fetch: gateway.app.fetch });
const output = 'dist/ui-check';
mkdirSync(output, { recursive: true });
async function checkOverviewLayout(page: Page, width: number, height: number) {
  await page.setViewportSize({ width, height });
  await page.evaluate(
    () => new Promise<void>((resolve) => requestAnimationFrame(() => requestAnimationFrame(() => resolve()))),
  );
  const layout = await page.evaluate(() => {
    const brand = document.querySelector('header .brand')?.getBoundingClientRect();
    const header = document.querySelector('header.masthead')?.getBoundingClientRect();
    const main = document.querySelector('main');
    return {
      brandBottom: brand?.bottom,
      headerBottom: header?.bottom,
      pageHeight: document.documentElement.scrollHeight,
      pageWidth: document.documentElement.scrollWidth,
      contentHeight: main?.scrollHeight ?? 0,
      availableHeight: main?.clientHeight ?? 0,
    };
  });
  assert.ok(
    layout.brandBottom && layout.headerBottom && layout.brandBottom <= layout.headerBottom,
    JSON.stringify(layout),
  );
  assert.ok(layout.pageHeight <= height + 1 && layout.pageWidth <= width + 1, JSON.stringify(layout));
  assert.ok(layout.contentHeight <= layout.availableHeight + 1, JSON.stringify({ width, height, ...layout }));
}

const browser = await chromium.launch({
  headless: true,
  channel: process.env.PHAEDRA_BROWSER_CHANNEL || undefined,
});
try {
  const page = await browser.newPage({ viewport: { width: 1440, height: 1000 }, acceptDownloads: true });
  const pageErrors: string[] = [];
  page.on('pageerror', (error) => pageErrors.push(error.message));
  page.on('console', (entry) => {
    if (entry.type() === 'error' && !/\b(?:400|401)\b/.test(entry.text())) {
      pageErrors.push(entry.text());
    }
  });
  await page.goto('http://127.0.0.1:' + server.port);
  await page.getByRole('heading', { name: 'Connect to gateway', exact: true }).waitFor();
  assert.equal(await page.title(), 'Phaedra');
  const background = await page
    .locator('html')
    .evaluate((element) => getComputedStyle(element).backgroundColor);
  assert.equal(background, 'rgb(13, 15, 18)');
  const scrollbars = await page.locator('html').evaluate((element) => {
    const style = getComputedStyle(element);
    return { color: style.scrollbarColor, width: style.scrollbarWidth };
  });
  assert.deepEqual(scrollbars, { color: 'rgb(65, 70, 79) rgba(0, 0, 0, 0)', width: 'thin' });
  assert.equal(calls, 0);
  await page.getByLabel('Gateway token', { exact: true }).fill('incorrect');
  await page.getByRole('button', { name: 'Connect', exact: true }).click();
  await page.getByRole('alert').filter({ hasText: '401' }).waitFor();
  await page.getByLabel('Gateway token', { exact: true }).fill(token);
  await page.getByRole('button', { name: 'Connect', exact: true }).click();
  await page.getByRole('button', { name: 'Disconnect', exact: true }).waitFor();
  await page.getByRole('button', { name: 'fixture', exact: true }).waitFor();
  await checkOverviewLayout(page, 1280, 720);
  await checkOverviewLayout(page, 1366, 768);
  await checkOverviewLayout(page, 1618, 928);
  await page.screenshot({ path: output + '/overview.png' });

  const nav = page.getByRole('navigation', { name: 'Console' });
  await nav.getByRole('button', { name: 'Traffic', exact: true }).click();
  await page.getByText('Gateway capture is off', { exact: true }).waitFor();
  await page.getByRole('button', { name: 'Browser history' }).click();
  await page.getByText('No requests yet', { exact: true }).waitFor();
  await nav.getByRole('button', { name: 'Providers', exact: true }).click();
  await page.getByRole('heading', { name: 'Providers', exact: true }).first().waitFor();
  await page.screenshot({ path: output + '/providers.jpg', quality: 78 });
  await nav.getByRole('button', { name: 'Routing', exact: true }).click();
  await page.getByRole('heading', { name: 'Virtual routes', exact: true }).waitFor();
  await page.screenshot({ path: output + '/models.jpg', quality: 78 });
  await page.getByRole('button', { name: 'Tools', exact: true }).click();
  await page.getByText('No matching models', { exact: true }).waitFor();
  await page.getByRole('button', { name: 'Clear filters' }).click();
  await page.getByRole('button', { name: 'Schema', exact: true }).click();
  await page.getByRole('button', { name: 'phaedra/local', exact: true }).click();
  await page.getByRole('button', { name: 'Test route' }).waitFor();
  await page.getByLabel('Search models').fill('example-model');
  await page.getByRole('button', { name: 'fixture/example-model', exact: true }).click();
  await page.getByRole('dialog').waitFor();
  await page.getByRole('heading', { name: 'Declared capabilities' }).waitFor();
  await page.keyboard.press('Escape');
  await page.getByRole('dialog').waitFor({ state: 'hidden' });
  await page
    .getByRole('row')
    .filter({ hasText: 'fixture/example-model' })
    .getByRole('button', { name: 'Try', exact: true })
    .click();
  await page.getByRole('heading', { name: 'Request Lab', exact: true }).waitFor();
  const submit = page.getByRole('button', { name: 'Run inference', exact: true });
  assert.equal(await submit.isEnabled(), false);
  const limit = page.getByRole('spinbutton', { name: 'Max output tokens' });
  assert.equal(await limit.inputValue(), '1024');
  await page.getByRole('checkbox').check();
  await limit.fill('0');
  assert.equal(await submit.isEnabled(), false);
  await limit.fill('512');
  assert.equal(await page.getByRole('checkbox').isChecked(), false);
  await page.getByRole('checkbox').check();
  await submit.click();
  await page.getByText('Fixture response', { exact: true }).waitFor();
  await page.getByText('fixture-resolved-model', { exact: true }).waitFor();
  assert.equal(lastMaxTokens, 512);
  assert.equal(calls, 1);
  assert.equal(await submit.isEnabled(), false);
  await page.screenshot({ path: output + '/playground.jpg', quality: 78 });
  await page.getByRole('button', { name: 'Inspect request', exact: true }).click();
  const inspector = page.getByRole('dialog');
  await inspector.waitFor();
  await inspector.getByRole('button', { name: 'Python', exact: true }).click();
  await inspector.getByText('import urllib.request', { exact: false }).waitFor();
  await inspector.getByRole('button', { name: 'TypeScript', exact: true }).click();
  await inspector.getByText('const response = await fetch', { exact: false }).waitFor();
  await inspector.getByRole('button', { name: 'cURL', exact: true }).click();
  assert.ok(!(await inspector.innerText()).includes(token));
  await page.screenshot({ path: output + '/request-inspector.png' });
  await page.keyboard.press('Escape');

  await page.getByRole('combobox').selectOption('fixture/reject');
  await page.getByRole('checkbox').check();
  await submit.click();
  await page.getByText('400 Error', { exact: true }).first().waitFor();
  assert.equal(calls, 2);

  await nav.getByRole('button', { name: 'Settings', exact: true }).click();
  const editor = page.getByRole('textbox', { name: 'Configuration JSON' });
  assert.ok((await editor.inputValue()).includes('example-model'));
  assert.ok(!(await editor.inputValue()).includes(token));
  await page.screenshot({ path: output + '/configuration.jpg', quality: 78 });
  await page.getByRole('button', { name: 'Enable in draft' }).click();
  assert.equal(JSON.parse(await editor.inputValue()).captureRequestMetadata, true);
  await page.getByRole('button', { name: 'Running', exact: true }).click();
  assert(!JSON.parse(await page.locator('pre.editor').innerText()).captureRequestMetadata);
  await page.getByRole('button', { name: 'Draft', exact: true }).click();
  await editor.fill('{invalid}');
  await page.getByRole('button', { name: 'Validate', exact: true }).click();
  await page.getByRole('button', { name: 'Validate', exact: true }).waitFor();
  assert.equal(await page.getByRole('button', { name: 'Export JSON', exact: true }).isEnabled(), false);
  await page.getByRole('button', { name: 'Load current', exact: true }).click();
  await page.getByRole('button', { name: 'Validate', exact: true }).click();
  await page.getByText('Valid · ', { exact: false }).waitFor();
  const downloaded = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Export JSON', exact: true }).click();
  const download = await downloaded;
  assert.equal(download.suggestedFilename(), 'gateway.json');
  const file = await download.path();
  const exported = JSON.parse(await Bun.file(file).text());
  assert.equal(exported.providers[0].id, 'fixture');
  assert.ok(!('token' in exported));
  assert.equal(calls, 2);

  await nav.getByRole('button', { name: 'Operations', exact: true }).click();
  await checkOverviewLayout(page, 1366, 768);
  await checkOverviewLayout(page, 1618, 928);
  await page.screenshot({ path: output + '/overview-requests.png' });
  await page.screenshot({ path: output + '/overview.jpg', quality: 78 });
  await page.setViewportSize({ width: 390, height: 844 });
  await page.getByRole('heading', { name: 'Operations', exact: true }).waitFor();
  await page.screenshot({ path: output + '/mobile.png', fullPage: true });
  const overflow = await page.evaluate(() => ({
    viewport: window.innerWidth,
    width: document.documentElement.scrollWidth,
    elements: [...document.querySelectorAll<HTMLElement>('body *')]
      .filter((element) => element.getBoundingClientRect().right > window.innerWidth + 1)
      .slice(0, 20)
      .map((element) => ({
        tag: element.tagName,
        className: typeof element.className === 'string' ? element.className : '',
        right: Math.round(element.getBoundingClientRect().right),
      })),
  }));
  assert.ok(overflow.width <= overflow.viewport, JSON.stringify(overflow));
  await page.getByRole('button', { name: 'Disconnect', exact: true }).click();
  await page.getByRole('heading', { name: 'Connect to gateway' }).waitFor();
  assert.equal(await page.evaluate(() => localStorage.length + sessionStorage.length), 0);
  assert.equal(await page.getByLabel('Gateway token', { exact: true }).inputValue(), '');
  assert.equal(await page.getByText('Fixture response', { exact: true }).count(), 0);
  assert.deepEqual(pageErrors, []);
  console.log(
    'Browser checks passed: authentication, navigation, consent, inference, inspectors, export, mobile, disconnect.',
  );
} finally {
  await browser.close();
  await server.stop(true);
  gateway.close();
  await upstream.stop(true);
}
