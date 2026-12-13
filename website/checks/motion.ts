import assert from 'node:assert/strict';
import { chromium } from 'playwright';
import { serve } from '../src/preview.ts';

// Use only the generated site and an isolated browser profile, never the system clipboard.
const browser = await chromium.launch({
  headless: true,
  channel: process.env.PHAEDRA_BROWSER_CHANNEL || undefined,
});
const server = serve(0);
const problems: string[] = [];
try {
  for (const reducedMotion of ['no-preference', 'reduce'] as const) {
    const animated = reducedMotion === 'no-preference';
    const context = await browser.newContext({
      baseURL: server.url.origin,
      viewport: { width: 1366, height: 850 },
      reducedMotion,
      hasTouch: !animated,
    });
    await context.route('**/*', (route) => {
      if (new URL(route.request().url()).origin === server.url.origin) return route.continue();
      problems.push('External request: ' + route.request().url());
      return route.abort();
    });
    await context.addInitScript(() => {
      Object.defineProperty(navigator, 'clipboard', { value: { writeText: async () => {} } });
    });
    const page = await context.newPage();
    page.setDefaultTimeout(6000);
    page.on('pageerror', (error) => problems.push(error.message));
    page.on('console', (msg) => {
      if (msg.type() === 'error') problems.push(msg.text());
    });
    await page.goto('/');
    const art = page.locator('.art img');
    await art.evaluate((image) => (image as HTMLImageElement).decode());
    assert.equal(await page.locator('.gateway-trace path').count(), animated ? 3 : 0);
    if (animated) {
      // Sample in one frame: both elements rise together during gateway entry.
      const [traceBox, imageBox] = await page.evaluate(() =>
        ['.gateway-trace', '.art img'].map((selector) =>
          document.querySelector(selector)!.getBoundingClientRect().toJSON(),
        ),
      );
      assert.deepEqual(traceBox, imageBox);
      assert.equal(
        await page
          .locator('.gateway-trace path')
          .first()
          .evaluate((path) => getComputedStyle(path).animationIterationCount),
        '1',
      );
    }

    const tabs = page.locator('.gallery [role="tab"]');
    // Inspect during the actual switch, without depending on a frame timer.
    const change = await tabs.nth(1).evaluate((tab) => {
      (tab as HTMLButtonElement).click();
      const panel = document.getElementById(tab.getAttribute('aria-controls')!)!;
      return {
        active: panel.hidden === false && tab.getAttribute('aria-selected') === 'true',
        animation: getComputedStyle(panel).animationName,
        cursor: tab
          .getAnimations({ subtree: true })
          .some((a) => (a.effect as KeyframeEffect)?.pseudoElement === '::after'),
        supportsCursor: 'pseudoElement' in KeyframeEffect.prototype,
      };
    });
    assert.equal(change.active, true);
    assert.equal(change.animation, animated ? 'appear' : 'none');
    assert.equal(change.cursor, animated && change.supportsCursor);
    await tabs.nth(1).press('Home');
    assert(await tabs.first().evaluate((el) => document.activeElement === el));
    await page.locator('.shot:visible').click();
    assert.equal(
      await page.locator('#viewer').evaluate((el) => getComputedStyle(el).animationName),
      animated ? 'focus-in' : 'none',
    );
    await page.keyboard.press('Escape');
    assert(await page.locator('.shot:visible').evaluate((el) => document.activeElement === el));
    const copy = page.locator('.samples [data-copy]:visible');
    const width = await copy.evaluate((button) => button.clientWidth);
    await copy.click();
    assert.equal(await copy.getAttribute('data-copy'), 'copied');
    assert.equal(await copy.evaluate((button) => button.clientWidth), width);
    await page.keyboard.press('/');
    await page.locator('#query').fill('zzz-no-results-in-this-index');
    await page.locator('#matches[data-state="empty"]').waitFor();
    await page.locator('#query').fill('routing');
    await page.locator('#matches[data-state="ready"]').waitFor();
    await page.keyboard.press('ArrowDown');
    assert(
      await page
        .locator('#results a')
        .first()
        .evaluate((el) => document.activeElement === el),
    );
    await page.keyboard.press('Escape');

    // A changed OS preference cancels in-flight transitions, not the user's actions.
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await page.setViewportSize({ width: 320, height: 800 });
    await page.locator('.mobile-menu summary').click();
    assert(await page.locator('.mobile-menu nav').isVisible());
    await page.keyboard.press('Escape');
    assert(await page.locator('.mobile-menu summary').evaluate((el) => document.activeElement === el));
    await tabs.last().click();
    assert.equal(await tabs.last().getAttribute('aria-selected'), 'true');
    assert.equal(await page.evaluate(() => document.getAnimations().length), 0);
    assert(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
    await page.goto('/docs/getting-started/#install');
    assert(await page.locator('article h2:target').isVisible());
    assert.equal(await page.evaluate(() => document.getAnimations().length), 0);
    await context.close();
  }
  assert.deepEqual(problems, []);
  console.info(
    'Passed: one-shot route trace, tab indicator, focus return, copy, search, reduced motion and mobile menu.',
  );
} finally {
  server.stop(true);
  await browser.close();
}
