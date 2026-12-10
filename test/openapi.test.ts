import test, { type TestContext } from './helpers.ts';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createGateway } from '../src/http/app.ts';
import { openApiDocument } from '../src/http/openapi.ts';
import { VERSION } from '../src/version.ts';

const token = 'openapi-test-token-not-a-secret';

function gateway(t: TestContext) {
  const dir = mkdtempSync(join(tmpdir(), 'phaedra-openapi-'));
  const gw = createGateway(
    {
      token,
      stateFile: join(dir, 'usage.sqlite'),
      providers: [
        { id: 'local', type: 'openai', baseUrl: 'http://127.0.0.1:9/v1', models: ['m'], free: true },
      ],
    },
    { dashboardRoot: dir, onShutdown: () => {} },
  );
  t.after(() => {
    gw.close();
    rmSync(dir, { recursive: true, force: true });
  });
  return gw.app;
}

test('openapi document is self-contained and versioned', () => {
  const doc = openApiDocument();
  assert.equal(doc.openapi, '3.1.0');
  assert.equal(doc.info.version, VERSION);
  const text = JSON.stringify(doc);
  assert.ok(!text.includes('$defs'), 'nested $defs would break component refs');
  const schemas = Object.keys(doc.components.schemas);
  for (const [, name] of text.matchAll(/"#\/components\/schemas\/([^"]+)"/g))
    assert.ok(schemas.includes(name), 'dangling $ref ' + name);
  assert.ok('model' in (doc.components.schemas.ChatCompletionRequest.properties as object));
});

test('every documented operation is routed by the gateway', async (t) => {
  const app = gateway(t);
  for (const [path, item] of Object.entries(openApiDocument().paths))
    for (const method of Object.keys(item)) {
      const r = await app.request('http://localhost' + path, {
        method: method.toUpperCase(),
        headers: { authorization: 'Bearer ' + token, 'content-type': 'application/json' },
        body: method === 'post' ? '{}' : undefined,
      });
      assert.notEqual(r.status, 404, method.toUpperCase() + ' ' + path + ' is documented but not routed');
    }
});

test('docs and spec are public; API stays protected; responses carry a request id', async (t) => {
  const app = gateway(t);
  const spec = await app.request('http://localhost/openapi.json');
  assert.equal(spec.status, 200);
  assert.ok(spec.headers.get('x-request-id'));
  const docs = await app.request('http://localhost/docs');
  assert.equal(docs.status, 200);
  assert.match(await docs.text(), /scalar\.js/);
  assert.match(docs.headers.get('content-security-policy') ?? '', /script-src 'self'/);
  assert.equal((await app.request('http://localhost/docs/../gateway.json')).status, 401);
  assert.equal((await app.request('http://localhost/docs/other.js')).status, 404);
  assert.equal((await app.request('http://localhost/v1/models')).status, 401);
});
