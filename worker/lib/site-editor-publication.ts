import { staticVerificationPlan, verifyStaticTarget } from '../../shared/site-target-verification';
import type { SiteReleaseManifest } from '../../shared/site-pages';
import type { Env } from '../types';
import type { FetchLike } from './discord-api';
import { activatePreparedSiteRelease, buildReleaseBundle, readSiteDocument, type ReleaseBundle } from './site-publishing';
import { readSiteAccessSettings } from './site-access';

interface Row {
  id: string; status: string; parent_release_id: string; manifest_json: string;
  bundle_snapshot_json: string; revision_tag: string;
}
interface Receipt { id: string; origin?: string; ready?: boolean }
interface Journal {
  step: 'snapshot' | 'stage' | 'preview' | 'promote' | 'activate' | 'reconciliation';
  index: number;
  nextProbe: number;
  previous: Receipt[];
  staged: Receipt[];
  promoted: Receipt[];
  attempted?: boolean[];
}
export type EditorPublishStep = { ok: true; pending: boolean; phase: string }
  | { ok: false; status: number; message: string };

const releaseIdPattern = /^srel_[a-f0-9-]{36}$/;
const providerIdPattern = /^[a-f0-9-]{36}$/i;

export async function checkEditorPublisher(env: Env, fetcher: FetchLike): Promise<boolean> {
  if (!env.SITE_RELEASE_PUBLISHER) return false;
  const [settings, row] = await Promise.all([
    readSiteAccessSettings(env.DB),
    env.DB.prepare("SELECT r.revision_tag,r.manifest_json FROM site_documents d JOIN site_releases r ON r.id=d.live_release_id WHERE d.id='default' AND r.status='live'")
      .first<{ revision_tag: string; manifest_json: string }>(),
  ]);
  if (!row) return false;
  const manifest = JSON.parse(row.manifest_json) as SiteReleaseManifest;
  const origins = [settings.publicPrimaryOrigin ?? env.SITE_PRIMARY_ORIGIN, settings.publicFallbackOrigin ?? env.SITE_FALLBACK_ORIGIN];
  if (origins[0] === origins[1]) return false;
  return (await Promise.all(origins.map(async origin => {
    if (!origin || !/^https:\/\/[a-z0-9-]+\.pages\.dev$/.test(origin)) return false;
    const [publisher, publicRead] = await Promise.all([
      env.SITE_RELEASE_PUBLISHER!.fetch('https://site-release-publisher.internal/publish', {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ operation: 'current', origin, revision: row.revision_tag, digest: manifest.contentHash }),
      }),
      fetcher(origin + '/release-manifest.json', { redirect: 'manual', cache: 'no-store', signal: AbortSignal.timeout(8000) }),
    ]);
    if (!publisher.ok || !publicRead.ok) return false;
    const id = (await publisher.json() as Receipt).id;
    const deployed = await publicRead.json() as SiteReleaseManifest;
    return providerIdPattern.test(id ?? '') && deployed.revisionTag === row.revision_tag && deployed.contentHash === manifest.contentHash;
  }))).every(Boolean);
}

function encode(bytes: Uint8Array) {
  let text = '';
  for (let start = 0; start < bytes.length; start += 8192) text += String.fromCharCode(...bytes.subarray(start, start + 8192));
  return btoa(text);
}

export async function runEditorPublishStep(env: Env, releaseId: string, actorUserId: string, fetcher: FetchLike): Promise<EditorPublishStep> {
  const service = env.SITE_RELEASE_PUBLISHER;
  if (!service) return { ok: false, status: 503, message: 'Direct publishing is not connected. Download and deploy the package before activating it.' };
  if (!releaseIdPattern.test(releaseId)) return { ok: false, status: 404, message: 'Prepared release not found.' };
  const db = env.DB;
  const row = await db.prepare('SELECT id,status,parent_release_id,manifest_json,bundle_snapshot_json,revision_tag FROM site_releases WHERE id=?')
    .bind(releaseId).first<Row>();
  const live = await readSiteDocument(db);
  if (row && live.liveReleaseId === row.id && row.status === 'live') return { ok: true, pending: false, phase: 'live' };
  if (!row || !row.bundle_snapshot_json || !live.liveReleaseId || row.parent_release_id !== live.liveReleaseId || row.status === 'live') {
    return { ok: false, status: 409, message: 'This release is no longer based on the live site. Prepare it again.' };
  }
  const bundle = JSON.parse(row.bundle_snapshot_json) as ReleaseBundle;
  const settings = await readSiteAccessSettings(db);
  const origins = [settings.publicPrimaryOrigin ?? env.SITE_PRIMARY_ORIGIN, settings.publicFallbackOrigin ?? env.SITE_FALLBACK_ORIGIN]
    .map(origin => origin ?? '');
  if (!origins.every(origin => /^https:\/\/[a-z0-9-]+\.pages\.dev$/.test(origin)) || origins[0] === origins[1] ||
      bundle.primaryOrigin !== origins[0] || bundle.fallbackOrigin !== origins[1]) {
    return { ok: false, status: 409, message: 'Direct publishing requires two configured, distinct Pages sites matching this release.' };
  }
  const built = await buildReleaseBundle(bundle);
  if (JSON.stringify(built.manifest) !== row.manifest_json) return { ok: false, status: 409, message: 'Prepared release integrity does not match. Prepare it again.' };
  const claim = await db.prepare("UPDATE site_documents SET promotion_release_id=? WHERE id='default' AND live_release_id=? AND (promotion_release_id IS NULL OR promotion_release_id=?)")
    .bind(releaseId, live.liveReleaseId, releaseId).run();
  if (claim.meta.changes !== 1) return { ok: false, status: 409, message: 'Another release is active or the live site changed.' };

  const initial: Journal = { step: 'snapshot', index: 0, nextProbe: 0, previous: [], staged: [], promoted: [] };
  const token = crypto.randomUUID();
  const updated = () => new Date().toISOString();
  await db.prepare('INSERT OR IGNORE INTO site_editor_publication (release_id,journal_json,updated_at) VALUES (?,?,?)')
    .bind(releaseId, JSON.stringify(initial), updated()).run();
  const lock = await db.prepare('UPDATE site_editor_publication SET request_token=?,updated_at=? WHERE release_id=? AND request_token IS NULL')
    .bind(token, updated(), releaseId).run();
  if (lock.meta.changes !== 1) return { ok: false, status: 409, message: 'A publish request is already running. Resume when it has finished.' };
  const stored = await db.prepare('SELECT journal_json FROM site_editor_publication WHERE release_id=?')
    .bind(releaseId).first<{ journal_json: string }>();
  const journal = JSON.parse(stored!.journal_json) as Journal;
  const save = () => db.prepare('UPDATE site_editor_publication SET journal_json=?,updated_at=? WHERE release_id=? AND request_token=?')
    .bind(JSON.stringify(journal), updated(), releaseId, token).run();
  const provider = async (operation: string, index: number, artifacts = false): Promise<Receipt> => {
    const res = await service.fetch('https://site-release-publisher.internal/publish', {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        operation, origin: origins[index], revision: row.revision_tag, digest: built.manifest.contentHash,
        expectedDeployment: journal.previous[index]?.id,
        restoreDeployment: operation === 'deployment' ? journal.staged[index]?.id : journal.promoted[index]?.id,
        ...(artifacts ? { artifacts: [...built.files].map(([path, bytes]) => ({ path, content: encode(bytes) })) } : {}),
      }),
    });
    const reply = await res.json() as Receipt & { error?: string };
    if (!res.ok || !providerIdPattern.test(reply.id ?? '')) throw new Error(reply.error ?? 'Pages did not confirm the operation.');
    return reply;
  };
  const assertLiveTag = async (index: number, expected: SiteReleaseManifest) => {
    const res = await fetcher(origins[index] + '/release-manifest.json', { redirect: 'manual', cache: 'no-store', signal: AbortSignal.timeout(8000) });
    const body = res.ok ? await res.json() as SiteReleaseManifest : null;
    if (body?.contentHash !== expected.contentHash || body?.revisionTag !== expected.revisionTag) {
      throw new Error('A public Pages host does not match the last verified release. Reconcile it before publishing.');
    }
  };
  let releaseClaim = false;
  let priorManifest: SiteReleaseManifest | null = null;
  try {
    const previous = await db.prepare('SELECT manifest_json FROM site_releases WHERE id=? AND status=\'live\'')
      .bind(row.parent_release_id).first<{ manifest_json: string }>();
    if (!previous) throw new Error('The prior release archive is unavailable.');
    priorManifest = JSON.parse(previous.manifest_json) as SiteReleaseManifest;
    if (journal.step === 'reconciliation') throw new Error('Static hosts need manual reconciliation before publishing.');
    if (journal.step === 'snapshot') {
      for (const index of [0, 1]) {
        journal.previous[index] = await provider('current', index);
        await assertLiveTag(index, priorManifest);
      }
      journal.step = 'stage';
    } else if (journal.step === 'stage') {
      journal.staged[journal.index] = await provider('stage', journal.index, true);
      if (++journal.index === 2) { journal.step = 'preview'; journal.index = 0; }
    } else if (journal.step === 'preview') {
      if (journal.nextProbe === 0 && !(await provider('deployment', journal.index)).ready) {
        return { ok: true, pending: true, phase: 'propagating' };
      }
      const candidate = journal.staged[journal.index]?.origin;
      const projectHost = new URL(origins[journal.index]).hostname;
      if (!candidate || !candidate.startsWith('https://') || !new URL(candidate).hostname.endsWith('.' + projectHost)) {
        throw new Error('An immutable Pages preview is required.');
      }
      const progress = await verifyStaticTarget({ origin: candidate, ...built, fetcher, range: { start: journal.nextProbe, count: 10 } });
      journal.nextProbe = progress.next;
      if (progress.next === staticVerificationPlan(built.files, built.manifest).length) {
        journal.nextProbe = 0;
        if (++journal.index === 2) { journal.step = 'promote'; journal.index = 0; }
      }
    } else if (journal.step === 'promote') {
      // Preserve what we intended to change before contacting the provider.
      (journal.attempted ??= [false, false])[journal.index] = true;
      await save();
      journal.promoted[journal.index] = await provider('promote', journal.index, true);
      if (++journal.index === 2) { journal.step = 'activate'; journal.index = 0; }
    } else if (journal.step === 'activate') {
      for (const index of [0, 1]) {
        const active = await provider('current', index);
        if (active.id === journal.previous[index].id) return { ok: true, pending: true, phase: 'propagating' };
        if (active.id !== journal.promoted[index].id) throw new Error('A Pages deployment changed before verification.');
      }
      const result = await activatePreparedSiteRelease({ env, releaseId, actorUserId, fetcher, keepClaimOnFailure: true });
      if (!result.ok) throw new Error(result.error);
      if (!result.pending) {
        await db.prepare('DELETE FROM site_editor_publication WHERE release_id=? AND request_token=?').bind(releaseId, token).run();
        return { ok: true, pending: false, phase: 'live' };
      }
    }
    await save();
    return { ok: true, pending: true, phase: journal.step };
  } catch (error) {
    const current = await readSiteDocument(db);
    if (current.liveReleaseId === releaseId) return { ok: true, pending: false, phase: 'live' };
    if (journal.step === 'promote' || journal.step === 'activate') {
      let restored = !journal.attempted?.some((attempted, index) => attempted && !journal.promoted[index]);
      for (const index of [1, 0]) {
        try {
          await provider('rollback', index);
          if (priorManifest) await assertLiveTag(index, priorManifest);
          else restored = false;
        } catch { restored = false; }
      }
      if (!restored) {
        journal.step = 'reconciliation';
        await save();
        return { ok: false, status: 409, message: 'Publication stopped. The Pages deployment could not be safely restored; reconcile both hosts before retrying.' };
      }
    } else if (journal.step === 'reconciliation') {
      return { ok: false, status: 409, message: 'Static hosts need manual reconciliation before publishing.' };
    }
    releaseClaim = true;
    const message = error instanceof Error ? error.message : 'Publication failed. The last release remains live.';
    await db.batch([
      db.prepare('DELETE FROM site_editor_publication WHERE release_id=? AND request_token=?').bind(releaseId, token),
      db.prepare("UPDATE site_releases SET status='prepared',error_message=? WHERE id=? AND status!='live'").bind(message, releaseId),
    ]);
    return { ok: false, status: 409, message };
  } finally {
    await db.prepare('UPDATE site_editor_publication SET request_token=NULL WHERE release_id=? AND request_token=?').bind(releaseId, token).run();
    if (releaseClaim) await db.prepare("UPDATE site_documents SET promotion_release_id=NULL WHERE id='default' AND promotion_release_id=?").bind(releaseId).run();
  }
}
