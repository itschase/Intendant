import { afterEach, expect, it, vi } from 'vitest';
import { sqliteD1 } from './sqlite-d1';
import { pagesStaticFixture } from './pages-static-fixture';
import { activatePreparedSiteRelease, buildReleaseBundle, loadPublicSiteProjection, publishSiteRelease, readSiteDocument, saveSitePageDraft, type ReleaseBundle } from '../worker/lib/site-publishing';
import { runEditorPublishStep } from '../worker/lib/site-editor-publication';
import type { Env } from '../worker/types';

const fixtures: ReturnType<typeof sqliteD1>[] = [];
afterEach(() => fixtures.splice(0).forEach(f => f.close()));
const primary = 'https://primary.pages.dev';
const fallback = 'https://fallback.pages.dev';
const baseline = '1'.repeat(36);
const promoted = '2'.repeat(36);
const staged = '3'.repeat(36);

async function scenario(failure: 'none' | 'preview' | 'production' = 'none') {
  const f = sqliteD1(); fixtures.push(f);
  const env: Env = { DB: f.db, SITE_PRIMARY_ORIGIN: primary, SITE_FALLBACK_ORIGIN: fallback };
  const publish = (revision?: number) => publishSiteRelease({ env, actorUserId: 'owner', appOrigin: 'https://app.example',
    ...(revision === undefined ? {} : { pageIdsToPublish: ['sys_home'], expectedPageDraftRevision: revision }) });
  const base = await publish();
  if (!base.ok) throw new Error(base.message);
  const build = async (id: string) => {
    const row = f.sqlite.prepare('SELECT bundle_snapshot_json FROM site_releases WHERE id = ?').get(id)!;
    return buildReleaseBundle(JSON.parse(row.bundle_snapshot_json as string) as ReleaseBundle);
  };
  const baseFetch = pagesStaticFixture(await build(base.release.id));
  for (let i = 0; i < 8; i++) {
    const step = await activatePreparedSiteRelease({ env, actorUserId: 'owner', releaseId: base.release.id, fetcher: baseFetch });
    if (!step.ok) throw new Error(step.error);
    if (!step.pending) break;
  }
  for (const id of ['sys_home', 'sys_features']) {
    const row = f.sqlite.prepare('SELECT draft_doc_json FROM site_pages WHERE id=?').get(id)!;
    const doc = JSON.parse(row.draft_doc_json as string);
    await saveSitePageDraft({ db: f.db, actorUserId: 'owner', expectedRevision: 1, pageId: id, doc: { ...doc, title: 'Changed ' + id } });
  }
  const result = await publish(2);
  if (!result.ok) throw new Error(result.message);
  const candidate = pagesStaticFixture(await build(result.release.id));
  const live = new Map([[primary, baseline], [fallback, baseline]]);
  const service = vi.fn(async (_url: string, init: RequestInit) => {
    const request = JSON.parse(init.body as string);
    if (request.operation === 'current') return Response.json({ id: live.get(request.origin) });
    if (request.operation === 'deployment') return Response.json({ id: staged, ready: true });
    if (request.operation === 'stage') return Response.json({ id: staged, origin: request.origin.replace('https://', 'https://12345678.') });
    if (request.operation === 'promote') {
      live.set(request.origin, promoted);
      return Response.json({ id: promoted, origin: request.origin });
    }
    if (request.operation === 'rollback') {
      live.set(request.origin, baseline); return Response.json({ id: baseline });
    }
    throw new Error('Unexpected publisher operation.');
  });
  env.SITE_RELEASE_PUBLISHER = { fetch: service } as unknown as Fetcher;
  const fetcher: typeof fetch = async (input, init) => {
    const origin = new URL(String(input)).origin;
    const preview = origin.includes('12345678.');
    if (preview && failure === 'preview') return new Response('Preview missing', { status: 502 });
    if (!preview && live.get(origin) === promoted && failure === 'production' && origin === fallback) {
      return new Response('Production verification failed', { status: 502 });
    }
    void init;
    return (preview || live.get(origin) === promoted ? candidate : baseFetch)(input);
  };
  const run = () => runEditorPublishStep(env, result.release.id, 'owner', fetcher);
  let final;
  for (let i = 0; i < 20; i++) {
    final = await run();
    if (!final.ok || !final.pending) break;
  }
  return { f, env, base, result, final, publish, service, live };
}

it('publishes only the selected draft revision after checking both preview and final hosts', async () => {
  const s = await scenario();
  expect(s.final).toMatchObject({ ok: true, pending: false, phase: 'live' });
  expect((await readSiteDocument(s.f.db)).liveReleaseId).toBe(s.result.release.id);
  const publicPages = (await loadPublicSiteProjection(s.f.db, s.env)).pages;
  expect(publicPages.find(p => p.id === 'sys_home')?.doc.title).toBe('Changed sys_home');
  expect(publicPages.find(p => p.id === 'sys_features')?.doc.title).not.toBe('Changed sys_features');
  expect(await s.publish(1)).toMatchObject({ ok: false, code: 'REVISION_CONFLICT' });
});

it('does not promote when either immutable preview cannot be verified', async () => {
  const s = await scenario('preview');
  expect(s.final).toMatchObject({ ok: false });
  expect(s.service.mock.calls.map(([, init]) => JSON.parse(init.body as string).operation)).not.toContain('promote');
  expect((await readSiteDocument(s.f.db)).liveReleaseId).toBe(s.base.release.id);
});

it('restores both prior host deployments when production readback fails', async () => {
  const s = await scenario('production');
  expect(s.final).toMatchObject({ ok: false });
  expect(s.live.get(primary)).toBe(baseline);
  expect(s.live.get(fallback)).toBe(baseline);
  expect((await readSiteDocument(s.f.db)).liveReleaseId).toBe(s.base.release.id);
});
