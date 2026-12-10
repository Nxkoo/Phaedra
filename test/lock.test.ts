import test from './helpers.ts';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { acquireStateLock } from '../src/lock.ts';
test('single process state lock and idempotent release', (t) => {
  const d = mkdtempSync(join(tmpdir(), 'phaedra-'));
  t.after(() => rmSync(d, { force: true, recursive: true }));
  const path = join(d, 'usage.json');
  const a = acquireStateLock(path);
  assert.throws(() => acquireStateLock(path), /locked/);
  a();
  a();
  const b = acquireStateLock(path);
  b();
});
