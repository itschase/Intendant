import assert from 'node:assert/strict';
import { test } from 'node:test';
import { gzipSync } from 'node:zlib';
import { checkDashboardBudget, measureDashboardScripts } from './check-dashboard-budget.mjs';

test('counts the entry, static dependencies, and modulepreloads, not deferred modules', () => {
  const modules = new Map(Object.entries({
    '/assets/entry.js': 'import "./shared.js"; import("./editor.js");',
    '/assets/shared.js': 'export { item } from "./base.js";',
    '/assets/base.js': 'export const item=1;',
  }).map(([path, body]) => [path, Buffer.from(body)]));
  const expected = [...modules.values()];
  const m = measureDashboardScripts('<script type="module" src="/assets/entry.js"></script><link rel="modulepreload" href="/assets/shared.js">', path => {
    assert.ok(modules.has(path), 'Unexpected dependency ' + path);
    return modules.get(path);
  });
  assert.deepEqual(m.files, [...modules.keys()]);
  assert.equal(m.bytes, expected.reduce((sum, b) => sum + b.length, 0));
  assert.equal(m.gzipBytes, expected.reduce((sum, b) => sum + gzipSync(b).length, 0));
});

test('fails closed when no entry or an external eager import hides startup code', () => {
  assert.throws(() => measureDashboardScripts('', () => Buffer.alloc(0)), /No production dashboard entry/);
  assert.throws(() => measureDashboardScripts('<script type="module" src="/assets/entry.js"></script>',
    () => Buffer.from('import "https://example.test/external.js";')), /unmeasured JavaScript module/);
});

test('rejects either raw or compressed regressions', () => {
  const budget = { bytes: 100, gzipBytes: 35 };
  assert.doesNotThrow(() => checkDashboardBudget({ bytes: 100, gzipBytes: 35 }, budget));
  assert.throws(() => checkDashboardBudget({ bytes: 101, gzipBytes: 34 }, budget), /budget/);
  assert.throws(() => checkDashboardBudget({ bytes: 99, gzipBytes: 36 }, budget), /budget/);
});
