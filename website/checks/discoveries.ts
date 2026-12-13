import assert from 'node:assert/strict';
import { chromium, type Locator } from 'playwright';
import { serve } from '../src/preview.ts';

// From website/: bun run build && bun checks/discoveries.ts. The fixture is the
// generated public page, never the authenticated Phaedra console.
const browser = await chromium.launch({
  headless: true,
  channel: process.env.PHAEDRA_BROWSER_CHANNEL || undefined,
});
const server = serve(0);
const issues: string[] = [];

try {
  for (const touch of [false, true]) {
    const context = await browser.newContext({
      baseURL: server.url.origin,
      viewport: touch ? { width: 320, height: 590 } : { width: 1366, height: 768 },
      hasTouch: touch,
      reducedMotion: touch ? 'reduce' : 'no-preference',
    });
    await context.route('**/*', (route) => {
      if (new URL(route.request().url()).origin === server.url.origin) return route.continue();
      issues.push('Unexpected external request');
      return route.abort();
    });
    const page = await context.newPage();
    page.setDefaultTimeout(5000);
    page.on('pageerror', (e) => issues.push(e.message));
    page.on('console', (m) => {
      if (m.type() === 'error') issues.push(m.text());
    });
    page.on('download', () => issues.push('Unexpected download'));
    await page.goto('/');
    const dialog = page.locator('.relay-vault');
    const reveal = page.locator('.relay-key');
    const activate = (control: Locator) => (touch ? control.tap() : control.press('Enter'));
    const sequence = async (section: string, route: string) => {
      const tabs = page.locator('#' + section + ' .switcher').getByRole('tab');
      for (const digit of route) {
        const tab = tabs.nth(Number(digit) - 1);
        if (touch) await tab.tap();
        else {
          const selected = page.locator('#' + section + ' .switcher [aria-selected="true"]');
          await selected.press('Home');
          for (let i = 1; i < Number(digit); i++) await page.keyboard.press('ArrowRight');
          await page.keyboard.press('Enter');
        }
        assert.equal(await tab.getAttribute('aria-selected'), 'true');
      }
    };
    const verifyLayout = async () => {
      assert(await dialog.evaluate((el) => el.scrollWidth <= el.clientWidth));
      if (touch) assert.equal(await dialog.evaluate((el) => el.getAnimations({ subtree: true }).length), 0);
    };
    const dismiss = async (target: Locator, kind: 'outside' | 'close' | 'escape') => {
      if (kind === 'outside') await page.mouse.click(2, 2);
      else if (kind === 'escape') await page.keyboard.press('Escape');
      else await activate(dialog.getByRole('button', { name: 'Close' }));
      await dialog.waitFor({ state: 'detached' });
      assert(await target.evaluate((el) => document.activeElement === el));
    };

    // Common navigation, a near miss and text in the search box must not unlock anything.
    await sequence('console', '123454321');
    await sequence('connect', '12321');
    await sequence('console', '135243');
    await page.locator('[data-search]').click();
    await page.locator('#query').fill('135241 123212321');
    await page.getByRole('button', { name: 'Close search' }).click();
    assert.equal(await reveal.count(), 0);
    await sequence('console', '135');
    assert.equal(await page.locator('#console [data-relay-glint]').count(), 1);
    await sequence('console', '241');
    assert.equal(await dialog.count(), 0);
    assert.equal(await reveal.count(), 1);
    const stars = page.locator('#console .relay-key');
    if (!touch) {
      await page.keyboard.press('Tab');
      assert(await stars.evaluate((el) => document.activeElement === el));
    }
    await activate(stars);
    assert(await page.getByRole('dialog', { name: 'The fifth star' }).isVisible());
    await verifyLayout();
    await dismiss(stars, 'escape');
    await activate(stars);
    const star = (i: number) => dialog.getByRole('button', { name: 'Star ' + i });
    await activate(star(1));
    assert.equal(await star(5).getAttribute('aria-pressed'), 'true');
    await activate(dialog.getByRole('button', { name: 'Reset' }));
    assert.equal(await star(5).getAttribute('aria-pressed'), 'false');
    for (const index of [2, 3, 4]) await activate(star(index));
    assert.equal(await dialog.locator('button[aria-pressed=true]').count(), 5);
    assert.match(await dialog.getByRole('status').innerText(), /1\/2 seals/);
    assert(!(await dialog.getByRole('button', { name: 'Open the print room' }).isVisible()));
    await dismiss(stars, 'close');
    await sequence('connect', '123212321');
    assert.equal(await reveal.count(), 2);
    const port = page.locator('#connect .relay-key');
    await activate(port);
    await verifyLayout();
    for (const index of [1, 2, 2, 3, 4]) {
      await activate(dialog.getByRole('button', { name: 'Drum ' + index, exact: false }));
    }
    assert.match(await dialog.getByRole('status').innerText(), /8787.+2\/2 seals/);
    await activate(dialog.getByRole('button', { name: 'Open the print room' }));
    await verifyLayout();
    assert.equal(await dialog.locator('svg path').count(), 21);
    for (const index of [2, 3, 1]) {
      await activate(dialog.getByRole('button', { name: 'Next print' }));
      assert((await dialog.getByRole('status').innerText()).startsWith('Print 0' + index));
    }
    await dismiss(port, 'outside');
    assert.equal(await page.evaluate(() => localStorage.length + sessionStorage.length), 0);
    assert.deepEqual(await context.cookies(), []);
    await page.reload();
    assert.equal(await reveal.count(), 0);
    await context.close();
  }
  assert.deepEqual(issues, []);
  console.info(
    'Passed: two hidden routes and bonus, keyboard, touch, reduced motion, 320px, dismissal, focus and isolation.',
  );
} finally {
  server.stop(true);
  await browser.close();
}
