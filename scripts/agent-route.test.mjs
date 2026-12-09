import test from 'node:test';
import assert from 'node:assert/strict';
import { routeAssignment, validateRegistry, validateRoutes } from './agent-route.mjs';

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

test('rejects malformed canonical skill metadata and unmatchable or stale routes', () => {
  const base='intendant-agent-execution';
  const file=name=>'---\nname: '+name+'\ndescription: Guide\n---\n# Guide';
  const installed=()=>new Map([[base,file(base)]]);
  const good={id:'sample',match:['sample'],skills:[base]};
  assert.equal(validateRegistry([good],installed).installed,1);
  assert.throws(()=>validateRegistry([{...good,id:undefined}],installed),/Invalid route/);
  assert.throws(()=>validateRegistry([{...good,match:['No-match']}],installed),/Invalid route/);
  assert.throws(()=>validateRegistry([{...good,skills:['missing']}],installed),/Missing skill/);
  assert.throws(()=>validateRegistry([good],()=>new Map([[base,file('mismatched')]])),/Invalid skill metadata/);
  assert.throws(()=>validateRegistry([good],()=>new Map([[base,file(base).replace('description: Guide','description:\nauthor: Fixture')]])),/Invalid skill metadata/);
});
test('routes channel-picking browser work to dashboard and rendered verification', () => {
  const result=routeAssignment('category context for a Discord channel picker and responsive browser QA',6);
  assert.ok(result.matches.includes('dashboard'));
  assert.ok(result.skills.includes('.agents/skills/intendant-browser-qa/SKILL.md'));
});
