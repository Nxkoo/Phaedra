import assert from 'node:assert/strict';
import { resolve } from 'node:path';
import { chromium, type Page } from 'playwright';
import { createGateway } from '../src/http/app.ts';

// Real gateway and built console, isolated in-memory ledger. Every upstream request
// is handled by a fixture, including the deliberate rate limit and paused response.
const token = 'synthetic-console-token-for-ui-test-only';
const longId = 'lab/' + 'model-with-a-long-identifier-'.repeat(10);
const names = ['Operations', 'Traffic', 'Providers', 'Routing', 'Request Lab', 'Settings'];
const calls: string[] = [];
const faults: string[] = [];
const outputs = new Set(['one', 'two', 'relay', 'delay']);
let paused = () => {};
let release = () => {};
const accepted = new Promise<void>((resolve) => {
  paused = resolve;
});
const resume = new Promise<void>((resolve) => {
  release = resolve;
});
let fault: 'partial' | 'expired' | null = null;
let legacy: 404 | 413 | null = null;
let configChecks = 0;
let snapshotReads = 0;
let validating = () => {};
let allowValidation = () => {};
const validationReceived = new Promise<void>((resolve) => {
  validating = resolve;
});
const validationRelease = new Promise<void>((resolve) => {
  allowValidation = resolve;
});
const bounded = async (event: Promise<void>, label: string) => {
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    await Promise.race([
      event,
      new Promise<never>((_, reject) => {
        timer = setTimeout(() => reject(new Error(label + ' did not start')), 5000);
      }),
    ]);
  } finally {
    clearTimeout(timer);
  }
};
const gateway = createGateway(
  {
    token,
    maxQueue: 0,
    captureRequestMetadata: true,
    providers: [
      {
        id: 'first',
        type: 'openai',
        baseUrl: 'http://127.0.0.1:10101/v1',
        models: ['one'],
        free: true,
        localInference: true,
        minuteLimit: 6,
      },
      {
        id: 'second',
        type: 'openai',
        baseUrl: 'http://127.0.0.1:10102/v1',
        models: ['two', 'delay', longId],
        free: true,
        localInference: true,
        capabilities: { jsonSchema: true },
      },
      {
        id: 'relay',
        type: 'openai',
        baseUrl: 'http://127.0.0.1:10103/v1',
        models: ['relay'],
        free: false,
        localInference: false,
        authorized: true,
      },
    ],
    routes: { 'phaedra/smoke': ['first/one', 'second/two'] },
  },
  {
    dashboardRoot: resolve(process.argv[2] || 'dist/dashboard'),
    async fetcher(url, init) {
      assert.equal(new URL(url).hostname, '127.0.0.1');
      const { model } = JSON.parse(String(init?.body)) as { model: string };
      assert(outputs.has(model));
      calls.push(model);
      if (model === 'one')
        return Response.json(
          { error: { message: 'Slow down' } },
          { status: 429, headers: { 'retry-after': '60' } },
        );
      if (model === 'delay') {
        paused();
        await resume;
      }
      const empty = model === 'relay';
      return Response.json({
        model: 'reported-' + model,
        choices: [
          {
            message: { role: 'assistant', content: empty ? null : 'Synthetic response: ' + model },
            finish_reason: empty ? 'length' : 'stop',
          },
        ],
        ...(empty ? {} : { usage: { prompt_tokens: 9, completion_tokens: 3 } }),
      });
    },
  },
);
// Exercise a partial refresh without changing production behavior or a real config.
const server = Bun.serve({
  hostname: '127.0.0.1',
  port: 0,
  async fetch(request) {
    const path = new URL(request.url).pathname;
    if (path === '/gateway/config/validate') configChecks++;
    if (path === '/gateway/workspace') {
      snapshotReads++;
      if (legacy) return Response.json({ error: { message: 'Legacy view' } }, { status: legacy });
      if (fault)
        return Response.json(
          { error: { message: 'Snapshot unavailable' } },
          { status: fault === 'expired' ? 401 : 503 },
        );
    }
    const response = await gateway.app.fetch(request);
    if (path === '/gateway/config/validate' && configChecks === 2) {
      validating();
      await validationRelease;
    }
    if (!response.ok || !fault) return response;
    if (path === '/gateway/config') {
      const status = fault === 'partial' ? 503 : 401;
      return Response.json({ error: { message: 'Synthetic snapshot failure' } }, { status });
    }
    if (path === '/gateway/catalog' && fault === 'partial') {
      // A partially applied snapshot would erase the previously available catalog.
      return Response.json({ models: [], routes: [] });
    }
    return response;
  },
});
const browser = await chromium.launch({
  headless: true,
  channel: process.env.PHAEDRA_BROWSER_CHANNEL || undefined,
});
const widths = [320, 390, 768, 1024, 1280, 1440];
async function checkWidths(page: Page, label: string) {
  for (const width of widths) {
    await page.setViewportSize({ width, height: width === 1280 ? 720 : 844 });
    const layout = await page.evaluate(async () => {
      await new Promise<void>((resolve) =>
        requestAnimationFrame(() => requestAnimationFrame(() => resolve())),
      );
      const root = document.documentElement;
      const dialog = document.querySelector('dialog[open]');
      return {
        width: root.clientWidth,
        actual: root.scrollWidth,
        dialogWidth: dialog?.clientWidth,
        dialogScroll: dialog?.scrollWidth,
      };
    });
    assert(layout.actual <= layout.width + 1, label + ' at ' + width + 'px ' + JSON.stringify(layout));
    if (layout.dialogWidth)
      assert(
        (layout.dialogScroll || 0) <= layout.dialogWidth + 1,
        label + ' dialog at ' + width + 'px ' + JSON.stringify(layout),
      );
  }
}
try {
  const context = await browser.newContext({
    baseURL: server.url.origin,
    viewport: { width: 1440, height: 844 },
    reducedMotion: 'reduce',
  });
  await context.route('**/*', async (route) => {
    const u = new URL(route.request().url());
    if (u.origin === server.url.origin && !u.href.includes(token)) return route.continue();
    faults.push('Unexpected network origin or credentials in URL');
    await route.abort();
  });
  const page = await context.newPage();
  page.setDefaultTimeout(4000);
  page.on('pageerror', (err) => faults.push(err.message));
  page.on('console', (msg) => {
    if (msg.text().includes(token)) faults.push('Credential emitted to console');
    if (msg.type() === 'error' && !/\b(?:401|404|413|503)\b/.test(msg.text())) faults.push(msg.text());
  });
  const button = (name: string) => page.getByRole('button', { name, exact: true });
  const nav = page.getByRole('navigation', { name: 'Console' });
  const go = async (name: string) => {
    await nav.getByRole('button', { name, exact: true }).click();
    await page.getByRole('heading', { name, exact: true }).first().waitFor();
  };
  const secret = page.getByLabel('Gateway token', { exact: true });
  const login = async () => {
    await secret.fill(token);
    await secret.press('Enter');
    await button('Disconnect').waitFor();
  };
  const response = await page.goto('/');
  assert.equal(response?.status(), 200);
  assert.match(response?.headers()['content-security-policy'] ?? '', /connect-src 'self'/);
  assert.equal(await secret.getAttribute('type'), 'password');
  await checkWidths(page, 'Disconnected');
  assert.equal(calls.length, 0);
  await login();
  assert(snapshotReads >= 1);
  for (const name of names) {
    await go(name);
    await checkWidths(page, name);
    const unnamed = await page.evaluate(() => {
      // Verify every rendered button has visible text or an accessible label.
      return [...document.querySelectorAll('button')]
        .filter(
          (b) =>
            b.getClientRects().length &&
            !b.innerText.trim() &&
            !b.getAttribute('aria-label') &&
            !b.getAttribute('aria-labelledby'),
        )
        .map((b) => b.outerHTML.slice(0, 48));
    });
    assert.deepEqual(
      unnamed,
      [],
      name + ' has controls without accessible names: ' + JSON.stringify(unnamed),
    );
  }
  console.info('PASS: entry point, CSP, keyboard login, 6 widths x 7 states, labelled controls.');
  await go('Routing');
  const model = button('second/' + longId);
  await model.focus();
  await model.press('Enter');
  const dialog = page.getByRole('dialog');
  await dialog.waitFor();
  await checkWidths(page, 'Long ID');
  for (let n = 0; n < 8; n++) {
    await page.keyboard.press('Tab');
    // Tab may visit the browser chrome, but not an inert control behind the modal.
    assert(
      await dialog.evaluate((el) => !document.hasFocus() || el.contains(document.activeElement)),
      'Focus left modal to a background control',
    );
  }
  await dialog.getByRole('button').first().focus();
  await page.keyboard.press('Escape');
  await dialog.waitFor({ state: 'hidden' });
  await page
    .waitForFunction((el) => document.activeElement === el, await model.elementHandle(), { timeout: 1000 })
    .catch(() => {
      throw Error('Escape should return focus to the opener');
    });
  console.info('PASS: model inspector, 6 widths, long identifier, modal keyboard focus and return.');
  await go('Settings');
  const draft = page.getByRole('textbox', { name: 'Configuration JSON' });
  const edited = JSON.stringify({ ...JSON.parse(await draft.inputValue()), maxConcurrent: 11 }, null, 2);
  await draft.fill(edited);
  await button('Validate').click();
  await page.waitForFunction(() =>
    [...document.querySelectorAll('button')].some(
      (b) => b.textContent?.trim() === 'Export JSON' && !b.disabled,
    ),
  );
  assert.equal(configChecks, 1);
  await draft.fill(edited + ' ');
  assert(await button('Export JSON').isDisabled());
  // Only a response for the current editor revision may enable export.
  const received = page.waitForResponse((res) => res.url().endsWith('/gateway/config/validate'));
  await button('Validate').click();
  await bounded(validationReceived, 'Validation');
  await draft.fill(edited + '  ');
  allowValidation();
  const stale = await received;
  assert.equal(stale.status(), 200);
  await stale.finished();
  await page.evaluate(
    () => new Promise<void>((resolve) => requestAnimationFrame(() => requestAnimationFrame(() => resolve()))),
  );
  assert(await button('Export JSON').isDisabled(), 'A late validation should not authorize a changed draft');
  await draft.fill(edited + ' ');
  const refresh = button('Refresh snapshot');
  legacy = 404;
  fault = 'partial';
  await refresh.click();
  await page.getByRole('alert').first().waitFor();
  assert.equal(await draft.inputValue(), edited + ' ');
  await go('Routing');
  assert(await button('second/two').isVisible(), 'Partial refresh replaced last known good snapshot');
  fault = null;
  await refresh.click();
  await page.getByRole('alert').first().waitFor({ state: 'hidden' });
  await go('Traffic');
  await page.getByText('Gateway feed unavailable', { exact: true }).waitFor();
  legacy = 413;
  await refresh.click();
  await page.getByText(/exceeded the gateway response limit/).waitFor();
  legacy = null;
  await refresh.click();
  await page.getByRole('heading', { name: 'Gateway requests', exact: true }).waitFor();
  await go('Settings');
  assert.equal(await draft.inputValue(), edited + ' ');
  assert.equal(calls.length, 0, 'Navigation, refresh and validation must not trigger inference');
  console.info(
    'PASS: invalidated export, failed refresh did not tear the snapshot or clobber edits, recovery.',
  );
  await go('Request Lab');
  const target = page.getByRole('combobox');
  const consent = page.getByRole('checkbox');
  const prompt = page.getByRole('textbox', { name: 'Prompt' });
  const run = button('Run inference');
  await target.selectOption('phaedra/smoke');
  await consent.check();
  await prompt.fill('Synthetic route verification');
  assert(!(await consent.isChecked()));
  await consent.check();
  await target.selectOption('relay/relay');
  assert(!(await consent.isChecked()));
  await target.selectOption('phaedra/smoke');
  await consent.check();
  await run.click();
  await page.getByText('Synthetic response: two', { exact: true }).first().waitFor();
  assert.deepEqual(calls, ['one', 'two']);
  assert(!(await consent.isChecked()));
  await button('Inspect request').click();
  const text = await dialog.innerText();
  assert(
    text.includes('phaedra/smoke') && text.includes('second/two') && text.includes('reported-two'),
    'Missing route / resolved / upstream identity',
  );
  assert(!text.includes(token));
  await page.keyboard.press('Escape');
  await target.selectOption('relay/relay');
  await consent.check();
  await run.click();
  await page.getByText('reported-relay', { exact: true }).first().waitFor();
  await button('Inspect request').click();
  const detail = await dialog.innerText();
  assert(
    /length/i.test(detail) && /unavailable|not reported|no usage|unknown|not supplied/i.test(detail),
    'Empty length response should not invent usage',
  );
  await page.keyboard.press('Escape');
  assert.deepEqual(calls, ['one', 'two', 'relay']);
  console.info(
    'PASS: consent reset, free route 429 -> next candidate, identities, length response with no usage.',
  );

  await page.keyboard.press('Control+k');
  const search = page.getByRole('combobox', { name: 'Search commands and catalog' });
  await search.fill('traffic');
  await search.press('Enter');
  const traffic = page.getByRole('heading', { name: 'Gateway requests', exact: true });
  await traffic.waitFor();
  assert.equal(await page.locator('.calls tbody tr').count(), 2);
  assert(!(await page.locator('body').innerText()).includes('Synthetic route verification'));
  await button('Inspect request 2').click();
  assert((await dialog.innerText()).includes('Metadata only'));
  await page.keyboard.press('Escape');
  await button('Errors').click();
  await page.getByText('No matching requests', { exact: true }).waitFor();
  await button('Browser').click();
  await button('Inspect request 1').click();
  assert((await dialog.innerText()).includes('Synthetic route verification'));
  await page.keyboard.press('Escape');
  const beforeFollow = snapshotReads;
  await button('Follow').click();
  await bounded(
    new Promise<void>((resolve) => {
      const interval = setInterval(() => {
        if (snapshotReads > beforeFollow) {
          clearInterval(interval);
          resolve();
        }
      }, 50);
    }),
    'Follow',
  );
  await button('Pause · 5s').click();
  assert.deepEqual(calls, ['one', 'two', 'relay']);
  await page.keyboard.press('Alt+1');
  await page.getByRole('heading', { name: 'Operations', exact: true }).waitFor();
  console.info(
    'PASS: command search, opt-in traffic, filters, browser-only payloads, manual follow and keyboard workspace.',
  );
  fault = 'expired';
  await refresh.click();
  await secret.waitFor();
  assert.equal(await secret.inputValue(), '');
  fault = null;
  await login();
  await go('Settings');
  assert.notEqual(await draft.inputValue(), edited + ' ');
  await go('Request Lab');
  assert(
    !(await page
      .locator('body')
      .innerText()
      .then((t) => t.includes('reported-relay'))),
  );
  await target.selectOption('second/delay');
  await consent.check();
  await run.click();
  await bounded(accepted, 'Delayed call');
  await button('Disconnect').click();
  await secret.waitFor();
  release();
  await login();
  await go('Request Lab');
  assert.equal(await page.getByText('Synthetic response: delay', { exact: true }).count(), 0);
  assert.equal(await page.evaluate(() => localStorage.length + sessionStorage.length), 0);
  await page.reload();
  await secret.waitFor();
  assert.equal(await secret.inputValue(), '');
  assert.deepEqual(calls, ['one', 'two', 'relay', 'delay']);
  assert.deepEqual(faults, []);
  console.info('PASS: 401, pending request abort, reconnect, no browser persistence or off-origin calls.');
} finally {
  allowValidation();
  release();
  await browser.close();
  await server.stop(true);
  gateway.close();
}
