import { afterEach, expect, it, vi } from 'vitest';
import { sqliteD1 } from './sqlite-d1';
import { activatePreparedSiteRelease as activateOneStep, ensureDefaultSiteInitialized, loadPublicSiteProjection, publishSiteRelease, readSiteDocument, rollbackSiteRelease, saveSitePageDraft } from '../worker/lib/site-publishing';
import { buildStaticSiteArtifacts } from '../shared/site-static-build';
import { pagesStaticFixture } from './pages-static-fixture';
import { createStarterPageDocument, type SitePublicProjection } from '../shared/site-pages';
import type { Env } from '../worker/types';
import { handlePublicSiteProjection } from '../worker/routes/site-pages';

async function activatePreparedSiteRelease(input: Parameters<typeof activateOneStep>[0]) {
  for (let step = 0; step < 128; step++) {
    const result = await activateOneStep(input);
    if (!result.ok || !result.pending) return result;
  }
  throw new Error('Verification failed to finish');
}
const fixtures: ReturnType<typeof sqliteD1>[] = [];
afterEach(() => { for (const fixture of fixtures.splice(0)) fixture.close(); });
async function fixture() {
  const f = sqliteD1(); fixtures.push(f);
  const env = { DB: f.db, SITE_PRIMARY_ORIGIN: 'https://primary.example', SITE_FALLBACK_ORIGIN: 'https://mirror.example' } as Env;
  await ensureDefaultSiteInitialized(f.db);
  const prepare = (key: string, ids?: string[]) => publishSiteRelease({ env, actorUserId: 'owner', appOrigin: 'https://app.example', idempotencyKey: key, pageIdsToPublish: ids });
  const change = (id: string, text: string) => {
    const row = f.sqlite.prepare('SELECT draft_doc_json FROM site_pages WHERE id = ?').get(id)!;
    const doc = JSON.parse(row.draft_doc_json as string);
    doc.title = text;
    const block = doc.blocks.find((b: { type: string }) => b.type === 'hero' || b.type === 'heading');
    if (block?.type === 'hero') block.title = text; else if (block) block.text = text;
    f.sqlite.prepare('UPDATE site_pages SET draft_doc_json = ?, draft_revision = draft_revision + 1 WHERE id = ?').run(JSON.stringify(doc), id);
  };
  const readback = async (id: string) => {
    const row = f.sqlite.prepare('SELECT bundle_snapshot_json FROM site_releases WHERE id = ?').get(id)!;
    const bundle = JSON.parse(row.bundle_snapshot_json as string);
    const built = await buildStaticSiteArtifacts({ ...bundle,
      pages: bundle.pages.map((p: { revisionNumber: number }) => ({ ...p, draftRevision: p.revisionNumber, publishedRevisionNumber: p.revisionNumber })),
      media: bundle.mediaFiles.map((m: { asset: unknown; base64: string }) => ({ asset: m.asset, bytes: Buffer.from(m.base64, 'base64') })),
    });
    return pagesStaticFixture(built);
  };
  return { ...f, env, prepare, change, readback };
}

it('uses the real migration schema and preparing twice never changes live content or immutable revisions', async () => {
  const f = await fixture();
  const before = await loadPublicSiteProjection(f.db, f.env);
  f.change('sys_home', 'Private second draft');
  const a = await f.prepare('one'); const b = await f.prepare('two');
  expect(a.ok && a.release).toMatchObject({ status: 'prepared', publishedAt: null });
  expect(b.ok).toBe(true);
  expect((await readSiteDocument(f.db)).liveReleaseId).toBeNull();
  expect(await loadPublicSiteProjection(f.db, f.env)).toEqual(before);
  expect(f.sqlite.prepare('SELECT COUNT(*) AS n FROM site_page_revisions').get()!.n).toBe(4);
});

it('requires both origins to serve exact artifacts, then activates without overwriting drafts', async () => {
  const f = await fixture(); f.change('sys_home', 'Release A');
  const result = await f.prepare('activate'); if (!result.ok) throw new Error(JSON.stringify(result));
  const fetcher = await f.readback(result.release.id);
  const failing = vi.fn(async () => new Response('queued', { status: 202 }));
  expect((await activatePreparedSiteRelease({ env: f.env, releaseId: result.release.id, actorUserId: 'owner', fetcher: failing })).ok).toBe(false);
  expect((await readSiteDocument(f.db)).liveReleaseId).toBeNull();
  f.change('sys_home', 'Private B');
  const active = await activatePreparedSiteRelease({ env: f.env, releaseId: result.release.id, actorUserId: 'owner', fetcher });
  expect(active.ok).toBe(true);
  expect(fetcher.mock.calls.some(([url]) => String(url).startsWith('https://mirror.example/'))).toBe(true);
  expect((await loadPublicSiteProjection(f.db, f.env)).pages.find(p => p.id === 'sys_home')!.doc.title).toBe('Release A');
  expect(String(f.sqlite.prepare("SELECT draft_doc_json FROM site_pages WHERE id = 'sys_home'").get()!.draft_doc_json)).toContain('Private B');
});

it('keeps an unselected page at its published revision and deduplicates preparation', async () => {
  const f = await fixture(); f.change('sys_features', 'Published features A');
  const a = await f.prepare('base'); if (!a.ok) throw new Error(JSON.stringify(a));
  expect((await activatePreparedSiteRelease({ env: f.env, releaseId: a.release.id, actorUserId: 'owner', fetcher: await f.readback(a.release.id) })).ok).toBe(true);
  f.change('sys_features', 'Private features B'); f.change('sys_home', 'New home');
  const b = await f.prepare('scoped', ['sys_home']); if (!b.ok) throw new Error(JSON.stringify(b));
  const duplicate = await f.prepare('scoped', ['sys_home']);
  expect(duplicate.ok && duplicate.deduplicated).toBe(true);
  const bundle = JSON.parse(f.sqlite.prepare('SELECT bundle_snapshot_json FROM site_releases WHERE id = ?').get(b.release.id)!.bundle_snapshot_json as string);
  expect(bundle.pages.find((p: { id: string }) => p.id === 'sys_features').doc.title).toBe('Published features A');
});

it('prepares rollback from the exact archived content and redirects without changing drafts or live pointers', async () => {
  const f = await fixture(); f.change('sys_home', 'Old live A');
  const a = await f.prepare('old'); if (!a.ok) throw new Error(JSON.stringify(a));
  await activatePreparedSiteRelease({ env: f.env, releaseId: a.release.id, actorUserId: 'owner', fetcher: await f.readback(a.release.id) });
  f.change('sys_home', 'Unsubmitted draft');
  const before = f.sqlite.prepare('SELECT * FROM site_pages ORDER BY id').all();
  const rollback = await rollbackSiteRelease({ env: f.env, targetReleaseId: a.release.id, actorUserId: 'owner', appOrigin: 'https://app.example' });
  expect(rollback.ok && rollback.release.status).toBe('prepared');
  expect(f.sqlite.prepare('SELECT * FROM site_pages ORDER BY id').all()).toEqual(before);
  expect((await readSiteDocument(f.db)).liveReleaseId).toBe(a.release.id);
});

it('omits a missing published revision instead of disclosing its draft', async () => {
  const f = await fixture(); f.change('sys_home', 'Secret draft');
  f.sqlite.prepare("UPDATE site_pages SET published_revision_id = 'missing' WHERE id = 'sys_home'").run();
  expect(JSON.stringify(await loadPublicSiteProjection(f.db, f.env))).not.toContain('Secret draft');
});

it('allows exactly one writer for the same draft revision', async () => {
  const f = await fixture();
  const doc = JSON.parse(f.sqlite.prepare("SELECT draft_doc_json FROM site_pages WHERE id = 'sys_home'").get()!.draft_doc_json as string);
  const save = (title: string) => saveSitePageDraft({ db: f.db, pageId: 'sys_home', expectedRevision: 1, actorUserId: 'owner', doc: { ...doc, title }, recordRevision: true });
  expect(await Promise.all([save('First writer'), save('Second writer')])).toEqual([true, false]);
  expect(f.sqlite.prepare("SELECT draft_revision, title FROM site_pages WHERE id = 'sys_home'").get()).toMatchObject({ draft_revision: 2, title: 'First writer' });
});

it('resumes a representative larger release without exceeding 18 fetches per activation request', async () => {
  const f = await fixture();
  for (let i = 0; i < 40; i++) {
    const slug = `/guide-${i}`; const doc = createStarterPageDocument('blank', slug);
    f.sqlite.prepare(`INSERT INTO site_pages (id,slug,title,status,is_system,draft_doc_json,draft_revision,created_at,updated_at)
      VALUES (?, ?, 'Guide', 'draft', 0, ?, 1, 'now', 'now')`).run(`guide_${i}`, slug, JSON.stringify(doc));
  }
  const prepared = await f.prepare('large'); if (!prepared.ok) throw new Error(JSON.stringify(prepared));
  const fetcher = await f.readback(prepared.release.id);
  let requests = 0; let finished = false;
  for (let step = 0; step < 50; step++) {
    const before = fetcher.mock.calls.length;
    const result = await activateOneStep({ env: f.env, releaseId: prepared.release.id, actorUserId: 'owner', fetcher });
    expect(result.ok).toBe(true); expect(fetcher.mock.calls.length - before).toBeLessThanOrEqual(18);
    requests++;
    if (result.ok && !result.pending) { finished = true; break; }
    expect((await readSiteDocument(f.db)).liveReleaseId).toBeNull();
  }
  expect(finished).toBe(true); expect(requests).toBeGreaterThan(3);
  expect(fetcher.mock.calls.length).toBeGreaterThan(50);
  expect((await readSiteDocument(f.db)).liveReleaseId).toBe(prepared.release.id);
});

it('serves the newly saved card without exposing drafts or modifying the pinned static release', async () => {
  const f = await fixture();
  const saveProfile = (bio: string, enabled = true) => {
    f.sqlite.prepare(`INSERT INTO site_access_settings (id, owner_profile_json, updated_at)
      VALUES ('default', ?, ?) ON CONFLICT(id) DO UPDATE SET owner_profile_json = excluded.owner_profile_json`)
      .run(JSON.stringify({ displayName: 'Example owner', roleLabel: 'Administrator', bio, enabled }), new Date().toISOString());
  };
  saveProfile('Previously published bio');
  const base = await f.prepare('live-card-base');
  if (!base.ok) throw new Error(base.message);
  expect((await activatePreparedSiteRelease({
    env: f.env, releaseId: base.release.id, actorUserId: 'owner', fetcher: await f.readback(base.release.id),
  })).ok).toBe(true);
  const archived = f.sqlite.prepare('SELECT bundle_snapshot_json FROM site_releases WHERE id=?').get(base.release.id);
  f.change('sys_home', 'Private unfinished homepage');
  saveProfile('New live bio');
  const request = new Request('https://app.example/api/site/public');
  const response = await handlePublicSiteProjection(request, f.env);
  expect(response.headers.get('Cache-Control')).toBe('no-store');
  const data = (await response.json()) as SitePublicProjection;
  expect(data.site.ownerProfile).toMatchObject({ bio: 'New live bio', enabled: true });
  expect(data.liveReleaseTag).toBe(base.release.revisionTag);
  expect(JSON.stringify(data.pages)).not.toContain('Private unfinished homepage');
  expect((await loadPublicSiteProjection(f.db, f.env)).site.ownerProfile.bio).toBe('Previously published bio');
  saveProfile('Hidden profile', false);
  const hidden = ((await (await handlePublicSiteProjection(request, f.env)).json()) as SitePublicProjection).site.ownerProfile;
  expect(hidden).toMatchObject({ enabled: false, bio: null });
  expect(JSON.stringify(hidden)).not.toContain('Example owner');
  expect(f.sqlite.prepare('SELECT bundle_snapshot_json FROM site_releases WHERE id=?').get(base.release.id)).toEqual(archived);
});
