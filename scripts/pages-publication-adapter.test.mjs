import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createPagesPublicationTarget } from './pages-publication-adapter.mjs';

function fixture() {
  let active = 'previous'; const uploads = []; let checked = 0; const deployments = [];
  const base = '/accounts/' + '0'.repeat(32) + '/pages/projects/qa-a';
  const request = async (method, path) => {
    if (method === 'GET' && path === base) return { production_branch: 'main', canonical_deployment: { id: active } };
    if (method === 'GET' && path === base + '/deployments') return deployments;
    if (method === 'POST' && path === base + '/deployments/previous/rollback') { active = 'previous'; return { id: active }; }
    throw new Error('Unexpected mocked request');
  };
  const run = async args => {
    uploads.push(args); const branch = args[args.indexOf('--branch') + 1];
    const hash = branch === 'main' ? 'abcdef12' : '1234abcd'; const id = 'deployment-' + hash;
    deployments.unshift({ id, url: `https://${hash}.qa-a.pages.dev`, environment: branch === 'main' ? 'production' : 'preview', deployment_trigger: { metadata: { branch } } });
    if (branch === 'main') active = id;
    return `Deployment complete: https://${hash}.qa-a.pages.dev`;
  };
  const options = { accountId: '0'.repeat(32), project: 'qa-a', publicOrigin: 'https://qa-a.pages.dev', previous: { id: 'previous' },
    artifactDirectory: '.', revisionTag: 'synthetic-release', contentHash: 'a'.repeat(64), assertPackage: async () => { checked++; }, request, run };
  return { options, uploads, checked: () => checked, setActive: id => { active = id; } };
}

test('stages on a nonproduction branch, confirms promotion and rolls back by a retained production ID', async () => {
  const f = fixture(); const adapter = createPagesPublicationTarget(f.options);
  const candidate = await adapter.stage();
  assert.equal((await adapter.current()).id, 'previous');
  assert.equal(candidate.origin, 'https://1234abcd.qa-a.pages.dev');
  const live = await adapter.promote(candidate, 'previous');
  assert.equal(live.origin, f.options.publicOrigin);
  assert.equal((await adapter.current()).id, live.id);
  assert.equal((await adapter.rollback('previous', live.id)).id, 'previous');
  assert.equal(f.uploads[0][f.uploads[0].indexOf('--branch') + 1], 'candidate-' + 'a'.repeat(16));
  assert.equal(f.uploads[1][f.uploads[1].indexOf('--branch') + 1], 'main');
  assert.equal(f.checked(), 2);
});

test('does not upload over a changed public parent', async () => {
  const f = fixture(); const adapter = createPagesPublicationTarget(f.options);
  f.setActive('newer-job');
  await assert.rejects(adapter.promote({ id: 'candidate', origin: 'https://1234abcd.qa-a.pages.dev' }, 'previous'), /changed/);
  assert.equal(f.uploads.length, 0);
});

test('does not repeat an upload when its immutable receipt cannot be identified', async () => {
  const f = fixture(); let attempts = 0;
  const adapter = createPagesPublicationTarget({ ...f.options, run: async () => { attempts++; return 'connection interrupted'; } });
  await assert.rejects(adapter.stage(), /could not be identified/);
  assert.equal(attempts, 1);
});
