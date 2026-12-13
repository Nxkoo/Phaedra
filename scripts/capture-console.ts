/**
 * Reproducible, offline documentation scene.
 * Run bun run build:ui first. --verify checks the fixture without a browser;
 * --capture stages six JPEGs under dist/console-captures for human review.
 * --serve offers a two-hour loopback preview using only synthetic sample data.
 */
import assert from 'node:assert/strict';
import { mkdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { chromium, type Page } from 'playwright';
import { createGateway } from '../src/http/app.ts';
import type { ProviderConfig } from '../src/contracts.ts';

const mode = process.argv[2];
if (!['--verify', '--capture', '--serve'].includes(mode) || process.argv.length !== 3) {
  throw new Error('Choose --verify, --capture, or --serve.');
}

const root = join(import.meta.dir, '..', 'dist', 'dashboard');
const output = join(import.meta.dir, '..', 'dist', 'console-captures');
const token = 'phaedra-demo-local-only-0001';
const providers: ProviderConfig[] = [
  {
    id: 'demo-studio',
    type: 'openai',
    baseUrl: 'http://127.0.0.1:1/studio/v1',
    models: ['aurora-8b', 'aurora-mini'],
    free: true,
    localInference: true,
    minuteLimit: 60,
    dailyLimit: 120,
    latencyRank: 1,
    qualityRank: 2,
    capabilities: { tools: true, jsonSchema: true, jsonObject: true, maxOutputTokens: 4096 },
  },
  {
    id: 'demo-forge',
    type: 'openai',
    baseUrl: 'http://127.0.0.1:1/forge/v1',
    models: ['cobalt-code-14b', 'cobalt-7b'],
    free: true,
    localInference: true,
    minuteLimit: 40,
    dailyLimit: 80,
    latencyRank: 2,
    qualityRank: 3,
    capabilities: { jsonSchema: true, jsonObject: true, maxOutputTokens: 8192 },
  },
  {
    id: 'demo-relay',
    type: 'openai',
    baseUrl: 'http://127.0.0.1:1/relay/v1',
    models: ['cirrus-pro', 'cirrus-mini'],
    free: false,
    localInference: false,
    authorized: true,
    minuteLimit: 20,
    dailyLimit: 40,
    capabilities: { multimodal: true, tools: true, maxOutputTokens: 4096 },
  },
];
const samples = [
  {
    model: 'demo-studio/aurora-mini',
    prompt: 'Give this local workspace a one-word name.',
    reply: 'Meridian.',
  },
  { model: 'demo-relay/cirrus-pro', prompt: 'Show a rejected request for this demo.', reply: '' },
  {
    model: 'demo-forge/cobalt-code-14b',
    prompt: 'Write a one-line readiness check in JavaScript.',
    reply: 'const ready = response.status === 200;',
  },
  {
    model: 'phaedra/local',
    prompt: 'Explain local routing in two sentences.',
    reply:
      'A local route selects a compatible model on this machine. If none are eligible, the request stops instead of silently switching to the cloud.',
  },
];

const config = {
  token,
  captureRequestMetadata: true,
  maxConcurrent: 4,
  maxQueue: 12,
  allowCloudFallback: false,
  providers,
  routes: { 'phaedra/code': ['demo-forge/cobalt-code-14b', 'demo-studio/aurora-8b'] },
};

// Only the provider boundary is simulated. No stateFile, tokenEnv, configuration
// file or actual fetch: even a downloaded example points at an unusable port.
let sequence = 0;
let seeding = true;
let sceneTime = mode === '--serve' ? Date.now() : Date.UTC(2026, 5, 1, 12);
const gateway = createGateway(config, {
  dashboardRoot: root,
  clock: () => (mode === '--serve' && !seeding ? Date.now() : sceneTime),
  fetcher: async (url, init) => {
    const provider = providers.find((p) => url === p.baseUrl + '/chat/completions');
    assert(provider && init?.method === 'POST' && typeof init.body === 'string');
    const body = JSON.parse(init.body) as { model: string; messages: { content?: string }[] };
    assert(provider.models.includes(body.model));
    const sample = samples.find((s) => s.prompt === body.messages.at(-1)?.content);
    const latency = 50 + ((sequence * 179 + sequence * sequence * 13) % 290);
    // Real elapsed timings against a synthetic upstream. Never patch browser metrics.
    sequence++;
    if (!seeding || mode !== '--verify') await Bun.sleep(latency);
    sceneTime += latency;
    if (sample === samples[1])
      return Response.json({ error: { message: 'Sample rejection' } }, { status: 400 });
    const input = seeding ? 120 + ((sequence * 23) % 330) : 24;
    const returned = seeding ? 42 + ((sequence * 11) % 104) : sample === samples[3] ? 32 : 10;
    return Response.json({
      model: body.model,
      choices: [
        {
          message: {
            role: 'assistant',
            content: sample?.reply ?? 'Sample response from the offline Phaedra demo.',
          },
          finish_reason: 'stop',
        },
      ],
      usage: { prompt_tokens: input, completion_tokens: returned, total_tokens: input + returned },
    });
  },
});

async function seed() {
  const headers = { authorization: 'Bearer ' + token, 'content-type': 'application/json' };
  const call = (path: string, init?: RequestInit) =>
    gateway.app.request('http://127.0.0.1' + path, { headers, ...init });
  assert.equal((await gateway.app.request('http://127.0.0.1/gateway/config')).status, 401);
  assert.equal((await call('/missing')).status, 404);
  for (const [index, count] of [16, 11, 5].entries()) {
    const p = providers[index];
    for (let i = 0; i < count; i++) {
      const r = await call('/v1/chat/completions', {
        method: 'POST',
        body: JSON.stringify({
          model: p.id + '/' + p.models[i % p.models.length],
          messages: [{ role: 'user', content: 'Seed sample' }],
        }),
      });
      assert.equal(r.status, 200);
      await r.arrayBuffer();
    }
  }
  const metrics = (await (await call('/gateway/metrics')).json()) as { providers: { success: number }[] };
  assert.deepEqual(
    metrics.providers.map((p) => p.success),
    [16, 11, 5],
  );
  const draft = await (await call('/gateway/config')).text();
  assert(!draft.includes(token) && !draft.includes('stateFile'));
  assert.equal((await call('/gateway/config/validate', { method: 'POST', body: draft })).status, 200);
  assert.equal(sequence, 32);
  seeding = false;
}

async function capture(page: Page, name: string) {
  await page.mouse.move(0, 0);
  await page.evaluate(async () => {
    await document.fonts.ready;
    if (document.activeElement instanceof HTMLElement) document.activeElement.blur();
    window.scrollTo(0, 0);
    await new Promise<void>((resolve) => requestAnimationFrame(() => requestAnimationFrame(() => resolve())));
  });
  const snapshot = await page.evaluate(() => ({
    content: document.body.innerText,
    fields: Array.from(
      document.querySelectorAll<HTMLInputElement | HTMLTextAreaElement>('input, textarea'),
    ).map((f) => f.value),
    overflow: document.documentElement.scrollWidth > innerWidth + 1,
    saved: localStorage.length + sessionStorage.length,
  }));
  assert(!JSON.stringify(snapshot).includes(token) && !snapshot.overflow && snapshot.saved === 0, name);
  assert(
    !/(?:[A-Z]:\\Users\\|[A-Z]:\/Users\/|Bearer\s+\S{12,}|sk-[A-Za-z0-9_-]{12,})/i.test(snapshot.content),
  );
  const bytes = await page.screenshot({ type: 'jpeg', quality: 89, animations: 'disabled', caret: 'hide' });
  await writeFile(join(output, name + '.jpg'), bytes);
  console.log(name + '.jpg: ' + bytes.byteLength + ' bytes');
}

async function photograph(origin: string) {
  await mkdir(output, { recursive: true });
  const browser = await chromium.launch({
    headless: true,
    channel: process.env.PHAEDRA_BROWSER_CHANNEL || undefined,
  });
  const errors: string[] = [];
  try {
    const context = await browser.newContext({
      baseURL: origin,
      viewport: { width: 1744, height: 1000 },
      deviceScaleFactor: 1.5,
      locale: 'en-US',
      timezoneId: 'UTC',
      reducedMotion: 'reduce',
      serviceWorkers: 'block',
    });
    await context.route('**/*', (route) => {
      const target = new URL(route.request().url());
      if (target.origin === origin) return route.continue();
      errors.push('Unexpected external request: ' + target.origin);
      return route.abort();
    });
    const page = await context.newPage();
    page.setDefaultTimeout(8000);
    page.on('pageerror', (e) => errors.push(e.message));
    page.on('response', (r) => {
      if (r.status() >= 400 && !(r.status() === 400 && r.url() === origin + '/v1/chat/completions'))
        errors.push(r.status() + ' ' + r.url());
    });
    const nav = page.getByRole('navigation', { name: 'Console' });
    async function open(name: string) {
      await nav.getByRole('button', { name, exact: true }).click();
      await page.getByRole('heading', { name, exact: true }).first().waitFor();
    }
    assert.equal((await page.goto('/'))?.status(), 200);
    await page.getByLabel('Gateway token', { exact: true }).fill(token);
    await page.getByRole('button', { name: 'Connect', exact: true }).click();
    await page.getByRole('button', { name: 'Disconnect', exact: true }).waitFor();
    await open('Request Lab');
    for (const sample of samples) {
      await page.getByRole('combobox').selectOption(sample.model);
      await page.getByRole('textbox', { name: 'Prompt' }).fill(sample.prompt);
      await page.getByRole('spinbutton', { name: 'Max output tokens' }).fill('256');
      await page.getByRole('checkbox').check();
      const result = page.waitForResponse(origin + '/v1/chat/completions');
      const refreshed = page.waitForResponse(origin + '/gateway/workspace');
      await page.getByRole('button', { name: 'Run inference', exact: true }).click();
      assert.equal((await result).status(), sample.reply ? 200 : 400);
      assert.equal((await refreshed).status(), 200);
      if (sample.reply) await page.getByText(sample.reply, { exact: true }).first().waitFor();
    }
    assert.equal(sequence, 36);
    await capture(page, 'playground');
    for (const name of ['Operations', 'Providers', 'Routing', 'Settings', 'Traffic'] as const) {
      await open(name);
      if (name === 'Settings') {
        await page.getByRole('button', { name: 'Validate', exact: true }).click();
        await page.getByRole('button', { name: 'Export JSON', exact: true, disabled: false }).waitFor();
      }

      // Preserve the gallery aspect ratio while fitting compact tables and the full Playground history.
      await page.setViewportSize(
        name === 'Providers' ? { width: 1234, height: 708 } : { width: 1618, height: 928 },
      );
      if (name === 'Routing') await page.getByRole('button', { name: 'phaedra/local', exact: true }).click();
      const output = {
        Operations: 'overview',
        Providers: 'providers',
        Routing: 'models',
        Settings: 'configuration',
        Traffic: 'traffic',
      };
      await capture(page, output[name]);
    }
    assert.deepEqual(errors, []);
    assert.equal(sequence, 36);
    console.log('Six staged captures. Review for privacy and layout before replacing docs/screenshots/.');
  } finally {
    await browser.close();
  }
}

function demoPort() {
  const value = process.env.PHAEDRA_DEMO_PORT ?? '4186';
  if (!/^\d{4,5}$/.test(value) || Number(value) < 1024 || Number(value) > 65535)
    throw Error('PHAEDRA_DEMO_PORT must be an integer from 1024 to 65535.');
  return Number(value);
}
async function run() {
  await seed();
  if (mode === '--verify') {
    console.log('Isolated demo data: 3 providers, 32 sample calls, auth and sanitized export checks passed.');
    return;
  }
  if (!(await Bun.file(join(root, 'index.html')).exists())) throw new Error('Run bun run build:ui first.');
  const server = Bun.serve({
    hostname: '127.0.0.1',
    port: mode === '--serve' ? demoPort() : 0,
    fetch: gateway.app.fetch,
  });
  try {
    if (mode === '--capture') await photograph(server.url.origin);
    else {
      console.info(
        'Synthetic loopback demo only. ' + server.url + '  Demo token: ' + token + ' (expires in two hours).',
      );
      await new Promise<void>((done) => {
        const end = setTimeout(done, 2 * 60 * 60 * 1000);
        process.once('SIGINT', () => {
          clearTimeout(end);
          done();
        });
      });
    }
  } finally {
    await server.stop(true);
  }
}
try {
  await run();
} finally {
  gateway.close();
}
