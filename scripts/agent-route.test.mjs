import test from 'node:test';
import assert from 'node:assert/strict';
import { routeAssignment, validateRoutes } from './agent-route.mjs';

test('registry points to real project skills', () => assert.ok(validateRoutes().skills >= 12));
test('navigation prompts select rendered evidence and design before extra process', () => {
  const result = routeAssignment('mobile navigation keyboard dashboard');
  assert.deepEqual(result.matches, ['browser', 'dashboard']);
  assert.equal(result.skills.length, 4);
  for (const slug of ['intendant-visual-quality', 'intendant-dashboard', 'intendant-browser-qa']) {
    assert.ok(result.skills.includes('.agents/skills/' + slug + '/SKILL.md'));
  }
});
test('frozen release and D1 tasks route separately and remain bounded', () => {
  assert.equal(routeAssignment('AI Studio build and lockfile').matches[0], 'build');
  assert.equal(routeAssignment('D1 query migration').matches[0], 'data');
  assert.equal(routeAssignment('slideshow').skills.length, 1);
  assert.equal(routeAssignment('dashboard feature lockfile D1 browser plugin Cloudflare webp architecture Discord', 100).skills.length, 6);
});
