import {
  collectReferencedMediaIds,
  createStarterPageDocument,
  defaultSiteDocument,
  isReservedSiteSlug,
  normalizePublicSlug,
  validatePageForPublish,
  type PageDocument,
  type SiteDocument,
  type SiteMediaAsset,
  type SitePageRecord,
  type SitePageRevisionRecord,
  type SitePublicProjection,
  type SiteRedirectRecord,
  type SiteReleaseRecord,
  type SiteReleaseTargetReceipt,
} from '../../shared/site-pages';
import { defaultOwnerPublicProfile } from '../../shared/site-access';
import { buildStaticSiteArtifacts } from '../../shared/site-static-build';
import { staticVerificationPlan, verifyStaticTarget } from '../../shared/site-target-verification';
import { sha256Hex } from './crypto';
import type { FetchLike } from './discord-api';
import { isConfiguredValue } from './http';
import { inspectUploadedImageData } from './media-safety';
import { readSiteAccessSettings } from './site-access';
import type { Env } from '../types';

interface SiteDocumentRow {
  id: string;
  draft_config_json: string;
  draft_revision: number;
  live_release_id: string | null;
  updated_by_user_id: string | null;
  updated_at: string;
}

export interface SitePageRow {
  id: string;
  slug: string;
  title: string;
  status: SitePageRecord['status'];
  is_system: number;
  system_key: SitePageRecord['systemKey'];
  draft_doc_json: string;
  draft_revision: number;
  published_revision_id: string | null;
  last_editor_user_id: string | null;
  created_at: string;
  updated_at: string;
}

export interface SitePageRevisionRow {
  id: string;
  page_id: string;
  revision_number: number;
  doc_json: string;
  summary: string | null;
  created_by_user_id: string;
  created_at: string;
}

export interface SiteMediaAssetRow {
  id: string;
  name: string;
  filename: string;
  content_type: SiteMediaAsset['contentType'];
  byte_size: number;
  width: number | null;
  height: number | null;
  sha256: string;
  alt_default: string;
  decorative: number;
  data_base64: string;
  created_by_user_id: string | null;
  created_at: string;
}

export interface SiteReleaseRow {
  id: string;
  revision_tag: string;
  status: SiteReleaseRecord['status'];
  parent_release_id: string | null;
  idempotency_key: string | null;
  manifest_json: string;
  bundle_snapshot_json: string | null;
  target_receipts_json: string;
  error_message: string | null;
  created_by_user_id: string;
  created_at: string;
  published_at: string | null;
}

function base64ToUint8Array(b64: string): Uint8Array {
  const bin = atob(b64);
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i += 1) {
    bytes[i] = bin.charCodeAt(i);
  }
  return bytes;
}

export function mediaAssetFromRow(row: Omit<SiteMediaAssetRow, 'data_base64'>): SiteMediaAsset {
  return {
    id: row.id,
    name: row.name,
    filename: row.filename,
    contentType: row.content_type,
    byteSize: row.byte_size,
    width: row.width,
    height: row.height,
    sha256: row.sha256,
    altDefault: row.alt_default,
    decorative: row.decorative === 1,
    previewUrl: `/api/site/media/${encodeURIComponent(row.id)}`,
    createdAt: row.created_at,
  };
}

export async function ensureDefaultSiteInitialized(db: D1Database): Promise<void> {
  const existing = await db.prepare(`SELECT id FROM site_documents WHERE id = 'default'`).first<{ id: string }>();
  if (existing) return;

  const settings = await readSiteAccessSettings(db);
  const starterSite = defaultSiteDocument(settings.ownerProfile);
  const nowIso = new Date().toISOString();

  await db.prepare(
    `INSERT OR IGNORE INTO site_documents (
       id, draft_config_json,
       draft_revision, live_release_id, updated_by_user_id, updated_at
     ) VALUES ('default', ?, 1, NULL, 'system', ?)`,
  )
    .bind(
      JSON.stringify(starterSite),
      nowIso,
    )
    .run();

  const starterPages: Array<{
    id: string;
    slug: string;
    systemKey: NonNullable<SitePageRecord['systemKey']>;
    doc: PageDocument;
  }> = [
    { id: 'sys_home', slug: '/', systemKey: 'home', doc: createStarterPageDocument('home', '/') },
    { id: 'sys_features', slug: '/features', systemKey: 'features', doc: createStarterPageDocument('features', '/features') },
    { id: 'sys_apply', slug: '/apply', systemKey: 'apply', doc: createStarterPageDocument('apply', '/apply') },
    { id: 'sys_not_found', slug: '/404', systemKey: 'not_found', doc: createStarterPageDocument('not_found', '/404') },
  ];

  for (const sp of starterPages) {
    const revId = `rev_${sp.id}_1`;
    const docJson = JSON.stringify(sp.doc);
    await db.prepare(
      `INSERT OR IGNORE INTO site_pages (
         id, slug, title, status, is_system, system_key, draft_doc_json,
         draft_revision, published_revision_id, last_editor_user_id, created_at, updated_at
       ) VALUES (?, ?, ?, 'published', 1, ?, ?, 1, ?, 'system', ?, ?)`,
    )
      .bind(sp.id, sp.slug, sp.doc.title, sp.systemKey, docJson, revId, nowIso, nowIso)
      .run();

    await db.prepare(
      `INSERT OR IGNORE INTO site_page_revisions (
         id, page_id, revision_number, doc_json, summary, created_by_user_id, created_at
       ) VALUES (?, ?, 1, ?, 'Starter system page', 'system', ?)`,
    )
      .bind(revId, sp.id, docJson, nowIso)
      .run();
  }
}

export async function readSiteDocument(db: D1Database): Promise<{
  site: SiteDocument;
  draftRevision: number;
  liveReleaseId: string | null;
}> {
  await ensureDefaultSiteInitialized(db);
  const [docRow, settings] = await Promise.all([
    db.prepare(`SELECT * FROM site_documents WHERE id = 'default'`).first<SiteDocumentRow>(),
    readSiteAccessSettings(db),
  ]);

  const fallback = defaultSiteDocument(settings.ownerProfile);
  if (!docRow) {
    return { site: fallback, draftRevision: 1, liveReleaseId: null };
  }

  let theme = fallback.theme;
  let layout = fallback.layout;
  let sharedSections = fallback.sharedSections;
  try {
    theme = { ...fallback.theme, ...JSON.parse(docRow.draft_config_json).theme };
  } catch { /* fallback */ }
  try {
    layout = { ...fallback.layout, ...JSON.parse(docRow.draft_config_json).layout };
  } catch { /* fallback */ }
  try {
    const parsed = JSON.parse(docRow.draft_config_json).sharedSections;
    if (Array.isArray(parsed)) sharedSections = parsed;
  } catch { /* fallback */ }

  return {
    site: {
      schemaVersion: 1,
      theme,
      layout,
      ownerProfile: settings.ownerProfile,
      sharedSections,
    },
    draftRevision: docRow.draft_revision,
    liveReleaseId: docRow.live_release_id,
  };
}

export function pageRecordFromRow(
  row: SitePageRow,
  publishedRev?: { revision_number: number; doc_json: string } | null,
): SitePageRecord {
  let draftDoc = createStarterPageDocument('blank', row.slug);
  try {
    draftDoc = JSON.parse(row.draft_doc_json) as PageDocument;
  } catch {
    // fallback
  }
  const hasPendingChanges =
    row.status === 'draft' ||
    !publishedRev ||
    publishedRev.doc_json !== row.draft_doc_json;

  return {
    id: row.id,
    slug: row.slug,
    title: row.title,
    status: row.status,
    isSystem: row.is_system === 1,
    systemKey: row.system_key,
    draftDoc,
    draftRevision: row.draft_revision,
    publishedRevisionId: row.published_revision_id,
    publishedRevisionNumber: publishedRev?.revision_number ?? null,
    hasPendingChanges,
    lastEditorUserId: row.last_editor_user_id,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

export function releaseRecordFromRow(row: SiteReleaseRow): SiteReleaseRecord {
  return {
    id: row.id,
    revisionTag: row.revision_tag,
    status: row.status,
    parentReleaseId: row.parent_release_id,
    manifest: JSON.parse(row.manifest_json),
    targetReceipts: JSON.parse(row.target_receipts_json),
    errorMessage: row.error_message,
    createdByUserId: row.created_by_user_id,
    createdAt: row.created_at,
    publishedAt: row.published_at,
  };
}

export async function loadAllSitePages(db: D1Database): Promise<SitePageRecord[]> {
  await ensureDefaultSiteInitialized(db);
  const [pageRows, revRows] = await Promise.all([
    db.prepare(`SELECT * FROM site_pages ORDER BY is_system DESC, slug ASC`).all<SitePageRow>(),
    db.prepare(
      `SELECT r.id, r.revision_number, r.doc_json
       FROM site_page_revisions r
       JOIN site_pages p ON p.published_revision_id = r.id`,
    ).all<{ id: string; revision_number: number; doc_json: string }>(),
  ]);

  const revMap = new Map(revRows.results.map((r) => [r.id, r]));
  return pageRows.results.map((row) => pageRecordFromRow(row, row.published_revision_id ? revMap.get(row.published_revision_id) : null));
}

export async function loadPageWithRevisions(
  db: D1Database,
  pageId: string,
): Promise<{ page: SitePageRecord; revisions: SitePageRevisionRecord[] } | null> {
  await ensureDefaultSiteInitialized(db);
  const row = await db.prepare(`SELECT * FROM site_pages WHERE id = ?`).bind(pageId).first<SitePageRow>();
  if (!row) return null;

  const revs = await db.prepare(
    `SELECT * FROM site_page_revisions WHERE page_id = ? ORDER BY revision_number DESC LIMIT 40`,
  )
    .bind(pageId)
    .all<SitePageRevisionRow>();

  const pubRev = row.published_revision_id
    ? revs.results.find((r) => r.id === row.published_revision_id) ?? null
    : null;

  return {
    page: pageRecordFromRow(row, pubRev),
    revisions: revs.results.map((r) => ({
      id: r.id,
      pageId: r.page_id,
      revisionNumber: r.revision_number,
      doc: JSON.parse(r.doc_json) as PageDocument,
      summary: r.summary,
      createdByUserId: r.created_by_user_id,
      createdAt: r.created_at,
    })),
  };
}

export async function loadSiteRedirects(db: D1Database): Promise<SiteRedirectRecord[]> {
  const rows = await db.prepare(`SELECT from_path, to_path, status_code, created_by_user_id, created_at FROM site_redirects ORDER BY from_path ASC`).all<{
    from_path: string;
    to_path: string;
    status_code: 301 | 302;
    created_by_user_id: string;
    created_at: string;
  }>();
  return rows.results.map((r) => ({
    fromPath: r.from_path,
    toPath: r.to_path,
    statusCode: r.status_code,
    createdByUserId: r.created_by_user_id,
    createdAt: r.created_at,
  }));
}

export async function loadSiteMediaList(db: D1Database): Promise<SiteMediaAsset[]> {
  const rows = await db.prepare(
    `SELECT id, name, filename, content_type, byte_size, width, height, sha256, alt_default, decorative, created_by_user_id, created_at
     FROM site_media_assets ORDER BY created_at DESC`,
  ).all<Omit<SiteMediaAssetRow, 'data_base64'>>();
  return rows.results.map(mediaAssetFromRow);
}

export async function loadSiteReleases(db: D1Database): Promise<SiteReleaseRecord[]> {
  const rows = await db.prepare(
    `SELECT id, revision_tag, status, parent_release_id, idempotency_key, manifest_json,
            NULL AS bundle_snapshot_json, target_receipts_json, error_message, created_by_user_id, created_at, published_at
     FROM site_releases ORDER BY created_at DESC LIMIT 25`,
  ).all<SiteReleaseRow>();
  return rows.results.map(releaseRecordFromRow);
}

export async function saveSitePageDraft(params: {
  db: D1Database; pageId: string; expectedRevision: number; doc: PageDocument;
  actorUserId: string; recordRevision?: boolean; summary?: string;
}): Promise<boolean> {
  const { db, pageId, expectedRevision, actorUserId } = params;
  const revision = expectedRevision + 1;
  const now = new Date().toISOString();
  const json = JSON.stringify(params.doc);
  const result = await db.prepare(`UPDATE site_pages SET title = ?, draft_doc_json = ?, draft_revision = ?,
    last_editor_user_id = ?, updated_at = ? WHERE id = ? AND draft_revision = ?`)
    .bind(params.doc.title, json, revision, actorUserId, now, pageId, expectedRevision).run();
  if (result.meta.changes !== 1) return false;
  if (params.recordRevision || revision % 5 === 0) {
    await db.prepare(`INSERT OR IGNORE INTO site_page_revisions
      (id, page_id, revision_number, doc_json, summary, created_by_user_id, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)`)
      .bind(`rev_${pageId}_${revision}`, pageId, revision, json, params.summary ?? 'Saved draft checkpoint', actorUserId, now).run();
  }
  return true;
}

// Page content stays pinned. Only the served website opts into the separately saved public card.
export async function loadPublicSiteProjection(
  db: D1Database, env: Env, options: { liveOwnerProfile?: boolean } = {},
): Promise<SitePublicProjection> {
  const live = await db.prepare(`SELECT r.* FROM site_releases r
    JOIN site_documents d ON d.live_release_id = r.id WHERE d.id = 'default' AND r.status = 'live'`)
    .first<SiteReleaseRow>();
  const settings = await readSiteAccessSettings(db);
  const ownerProfile = options.liveOwnerProfile && !settings.ownerProfile.enabled
    ? { ...defaultOwnerPublicProfile(), enabled: false, bio: null }
    : settings.ownerProfile;
  if (live?.bundle_snapshot_json) {
    const bundle = JSON.parse(live.bundle_snapshot_json) as ReleaseBundle;
    return {
      site: options.liveOwnerProfile ? { ...bundle.site, ownerProfile } : bundle.site,
      pages: bundle.pages.map(p => ({ ...p, updatedAt: live.published_at ?? live.created_at })),
      redirects: bundle.redirects,
      media: bundle.mediaFiles.map(({ asset }) => asset),
      liveReleaseTag: live.revision_tag,
      primaryOrigin: bundle.primaryOrigin ?? null,
      fallbackOrigin: bundle.fallbackOrigin ?? null,
    };
  }
  // Before the first activation, only immutable starter revisions are public.
  // Missing revisions are omitted; they must never fall back to draft_doc_json.
  const rows = await db.prepare(`SELECT p.id, p.system_key, r.doc_json, r.created_at
    FROM site_pages p JOIN site_page_revisions r ON r.id = p.published_revision_id
    WHERE p.status = 'published' ORDER BY p.id`).all<{
      id: string; system_key: SitePageRecord['systemKey']; doc_json: string; created_at: string;
    }>();
  return {
    site: defaultSiteDocument(ownerProfile),
    pages: rows.results.map(r => {
      const doc = JSON.parse(r.doc_json) as PageDocument;
      delete doc.draftNotes;
      return { id: r.id, slug: doc.canonicalPath, systemKey: r.system_key, doc, updatedAt: r.created_at };
    }),
    redirects: [], media: [], liveReleaseTag: null,
    primaryOrigin: settings.publicPrimaryOrigin ?? (isConfiguredValue(env.SITE_PRIMARY_ORIGIN) ? env.SITE_PRIMARY_ORIGIN! : null),
    fallbackOrigin: settings.publicFallbackOrigin ?? (isConfiguredValue(env.SITE_FALLBACK_ORIGIN) ? env.SITE_FALLBACK_ORIGIN! : null),
  };
}

export async function storeSiteMediaAsset(params: {
  db: D1Database;
  name: string;
  filename: string;
  dataUri: string;
  altDefault: string;
  decorative: boolean;
  actorUserId: string;
}): Promise<{ ok: true; asset: SiteMediaAsset } | { ok: false; error: string }> {
  const inspected = inspectUploadedImageData(params.dataUri, 512 * 1024);
  if (!inspected.ok) {
    return { ok: false, error: inspected.error };
  }

  const sha = await sha256Hex(inspected.image.base64);
  const id = `sm_${crypto.randomUUID().replace(/-/g, '').slice(0, 16)}`;
  const nowIso = new Date().toISOString();
  const cleanName = params.name.trim().slice(0, 80) || 'Site image';
  const cleanFilename = params.filename.trim().replace(/[^A-Za-z0-9._-]/g, '_').slice(0, 80) || `${id}.png`;
  const cleanAlt = params.altDefault.trim().slice(0, 240);

  await params.db.prepare(
    `INSERT INTO site_media_assets (
       id, name, filename, content_type, byte_size, width, height, sha256,
       alt_default, decorative, data_base64, created_by_user_id, created_at
     ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
  )
    .bind(
      id,
      cleanName,
      cleanFilename,
      inspected.image.contentType,
      inspected.image.byteSize,
      inspected.image.width,
      inspected.image.height,
      sha,
      cleanAlt,
      params.decorative ? 1 : 0,
      inspected.image.base64,
      params.actorUserId,
      nowIso,
    )
    .run();

  return {
    ok: true,
    asset: {
      id,
      name: cleanName,
      filename: cleanFilename,
      contentType: inspected.image.contentType,
      byteSize: inspected.image.byteSize,
      width: inspected.image.width,
      height: inspected.image.height,
      sha256: sha,
      altDefault: cleanAlt,
      decorative: params.decorative,
      previewUrl: `/api/site/media/${encodeURIComponent(id)}`,
      createdAt: nowIso,
    },
  };
}

export interface ReleaseBundle {
  site: SiteDocument;
  pages: Array<{
    id: string; slug: string; status: SitePageRecord['status']; systemKey: SitePageRecord['systemKey'];
    revisionNumber: number; doc: PageDocument;
  }>;
  redirects: SiteRedirectRecord[];
  mediaFiles: Array<{ asset: SiteMediaAsset; base64: string }>;
  revisionTag: string;
  createdAt: string;
  liveAppOrigin?: string | null;
  primaryOrigin?: string | null;
  fallbackOrigin?: string | null;
}

export async function buildReleaseBundle(bundle: ReleaseBundle) {
  return buildStaticSiteArtifacts({
    ...bundle,
    pages: bundle.pages.map(p => ({ ...p, draftRevision: p.revisionNumber, publishedRevisionNumber: p.revisionNumber })),
    media: bundle.mediaFiles.map(m => ({ asset: m.asset, bytes: base64ToUint8Array(m.base64) })),
  });
}

// Preparation has no network or public pointer side effects. Deployment credentials
// belong to an isolated operator/CI environment, never this application Worker.
export async function publishSiteRelease(params: {
  env: Env; actorUserId: string; pageIdsToPublish?: string[] | null;
  idempotencyKey?: string | null; expectedParentReleaseId?: string | null; expectedPageDraftRevision?: number;
  appOrigin: string; fetcher?: FetchLike;
}): Promise<
  | { ok: true; deduplicated: boolean; release: SiteReleaseRecord; pages: SitePageRecord[] }
  | { ok: false; httpStatus: number; code: string; message: string; validationIssues?: unknown }
> {
  const { env, actorUserId } = params;
  await ensureDefaultSiteInitialized(env.DB);
  if (params.idempotencyKey) {
    const existing = await env.DB.prepare(`SELECT * FROM site_releases WHERE idempotency_key = ?`)
      .bind(params.idempotencyKey).first<SiteReleaseRow>();
    if (existing) return { ok: true, deduplicated: true, release: releaseRecordFromRow(existing), pages: await loadAllSitePages(env.DB) };
  }
  const [{ site: draftSite, liveReleaseId }, pageRows, draftRedirects, settings, publicSite] = await Promise.all([
    readSiteDocument(env.DB),
    env.DB.prepare(`SELECT * FROM site_pages ORDER BY is_system DESC, slug ASC`).all<SitePageRow>(),
    loadSiteRedirects(env.DB), readSiteAccessSettings(env.DB), loadPublicSiteProjection(env.DB, env),
  ]);
  if (params.expectedParentReleaseId !== undefined && params.expectedParentReleaseId !== liveReleaseId) {
    return { ok: false, httpStatus: 409, code: 'RELEASE_PARENT_CONFLICT', message: 'The live release changed. Refresh before preparing another release.' };
  }
  const targets = params.pageIdsToPublish ? new Set(params.pageIdsToPublish) : null;
  if (targets && (!targets.size || [...targets].some(id => !pageRows.results.some(p => p.id === id)))) {
    return { ok: false, httpStatus: 400, code: 'INVALID_RELEASE_SCOPE', message: 'Choose at least one existing page.' };
  }
  if (params.expectedPageDraftRevision !== undefined && (targets?.size !== 1 ||
    pageRows.results.find(row => targets.has(row.id))?.draft_revision !== params.expectedPageDraftRevision)) {
    return { ok: false, httpStatus: 409, code: 'REVISION_CONFLICT', message: 'The page draft changed. Reload and review it before publishing.' };
  }
  const site = targets ? publicSite.site : draftSite;
  const redirects = targets ? publicSite.redirects : draftRedirects;
  const priorRelease = liveReleaseId ? await env.DB.prepare(`SELECT manifest_json FROM site_releases WHERE id = ?`).bind(liveReleaseId).first<{ manifest_json: string }>() : null;
  const priorManifest = priorRelease ? JSON.parse(priorRelease.manifest_json) as SiteReleaseRecord['manifest'] : null;
  const pages: ReleaseBundle['pages'] = targets ? publicSite.pages.map(p => ({ ...p, status: 'published',
    revisionNumber: priorManifest?.routes.find(r => r.pageId === p.id)?.revisionNumber ?? 1 })) : [];
  for (const row of pageRows.results) {
    if (targets && !targets.has(row.id)) {
      continue;
    }
    const previousIndex = pages.findIndex(p => p.id === row.id);
    if (previousIndex >= 0) pages.splice(previousIndex, 1);
    if (row.status === 'archived' || row.status === 'unpublished') continue;
    pages.push({ id: row.id, slug: row.slug, status: 'published', systemKey: row.system_key,
      revisionNumber: row.draft_revision, doc: JSON.parse(row.draft_doc_json) as PageDocument });
  }
  // Select only referenced image bytes, not the whole media table for every release.
  const referenced = collectReferencedMediaIds(site, pages);
  const mediaRows = referenced.size ? await env.DB.prepare(
    `SELECT * FROM site_media_assets WHERE id IN (${[...referenced].map(() => '?').join(',')})`)
    .bind(...referenced).all<SiteMediaAssetRow>() : { results: [] as SiteMediaAssetRow[] };
  const mediaIds = new Set(mediaRows.results.map(m => m.id));
  const failures = pages.flatMap(page => {
    const issues = validatePageForPublish({ page, site, mediaIds, knownPublishedSlugs: new Set(pages.map(p => p.slug)) })
      .filter(i => i.severity === 'error');
    return issues.length ? [{ pageId: page.id, slug: page.slug, issues }] : [];
  });
  if (failures.length) return { ok: false, httpStatus: 400, code: 'PUBLISH_VALIDATION_FAILED', message: 'Fix page validation errors before preparing a release.', validationIssues: failures };
  const now = new Date().toISOString();
  const revisionTag = `rel-${now.slice(0, 10).replace(/-/g, '')}-${crypto.randomUUID().slice(0, 8)}`;
  const bundle: ReleaseBundle = { site, pages, redirects, revisionTag, createdAt: now,
    mediaFiles: mediaRows.results.map(m => ({ asset: mediaAssetFromRow(m), base64: m.data_base64 })),
    liveAppOrigin: params.appOrigin,
    primaryOrigin: settings.publicPrimaryOrigin ?? env.SITE_PRIMARY_ORIGIN ?? null,
    fallbackOrigin: settings.publicFallbackOrigin ?? env.SITE_FALLBACK_ORIGIN ?? null,
  };
  let built;
  try { built = await buildReleaseBundle(bundle); }
  catch (error) { return { ok: false, httpStatus: 400, code: 'RELEASE_BUILD_FAILED', message: error instanceof Error ? error.message : 'Static release failed validation.' }; }
  if (new TextEncoder().encode(built.bundleJson).length > 1500000) return { ok: false, httpStatus: 413,
    code: 'RELEASE_ARCHIVE_TOO_LARGE', message: 'This release exceeds the current archive storage limit. Reduce image sizes before preparing it.' };
  const id = `srel_${crypto.randomUUID()}`;
  const receipt: SiteReleaseTargetReceipt = { target: 'local_bundle', status: 'prepared', url: null,
    deploymentId: revisionTag, verifiedAt: null, errorMessage: null };
  // Atomic idempotency at the unique index also handles simultaneous retries.
  await env.DB.prepare(`INSERT OR IGNORE INTO site_releases (
    id, revision_tag, status, parent_release_id, idempotency_key, manifest_json, bundle_snapshot_json,
    target_receipts_json, error_message, created_by_user_id, created_at, published_at
  ) VALUES (?, ?, 'prepared', ?, ?, ?, ?, ?, NULL, ?, ?, NULL)`)
    .bind(id, revisionTag, liveReleaseId, params.idempotencyKey ?? null, JSON.stringify(built.manifest), built.bundleJson,
      JSON.stringify([receipt]), actorUserId, now).run();
  const saved = params.idempotencyKey
    ? await env.DB.prepare(`SELECT * FROM site_releases WHERE idempotency_key = ?`).bind(params.idempotencyKey).first<SiteReleaseRow>()
    : await env.DB.prepare(`SELECT * FROM site_releases WHERE id = ?`).bind(id).first<SiteReleaseRow>();
  return { ok: true, deduplicated: saved!.id !== id, release: releaseRecordFromRow(saved!), pages: await loadAllSitePages(env.DB) };
}

// An explicit owner action after external static upload. Read every expected file
// from both configured origins before changing any public application pointer.
export async function activatePreparedSiteRelease(params: {
  env: Env; releaseId: string; actorUserId: string; fetcher?: FetchLike; keepClaimOnFailure?: boolean;
}): Promise<{ ok: true; release: SiteReleaseRecord; pending?: boolean } | { ok: false; httpStatus: number; error: string }> {
  const { env, releaseId, actorUserId } = params;
  const row = await env.DB.prepare(`SELECT * FROM site_releases WHERE id = ?`).bind(releaseId).first<SiteReleaseRow>();
  if (!row?.bundle_snapshot_json) return { ok: false, httpStatus: 404, error: 'Prepared release not found.' };
  if (row.status === 'live') {
    const current = await readSiteDocument(env.DB);
    return current.liveReleaseId === row.id ? { ok: true, release: releaseRecordFromRow(row) }
      : { ok: false, httpStatus: 409, error: 'This is a previous release. Prepare a rollback to activate its content again.' };
  }
  const bundle = JSON.parse(row.bundle_snapshot_json) as ReleaseBundle;
  const settings = await readSiteAccessSettings(env.DB);
  const origins = [settings.publicPrimaryOrigin ?? env.SITE_PRIMARY_ORIGIN, settings.publicFallbackOrigin ?? env.SITE_FALLBACK_ORIGIN];
  if (!origins[0] || !origins[1] || origins[0] === origins[1]) return { ok: false, httpStatus: 409, error: 'Configure distinct primary and fallback static origins before activation.' };
  if (bundle.primaryOrigin !== origins[0] || bundle.fallbackOrigin !== origins[1]) return { ok: false, httpStatus: 409, error: 'Static target configuration changed. Prepare a new release with the intended origins.' };
  for (const origin of origins) {
    const url = new URL(origin!);
    if (url.protocol !== 'https:' || url.origin !== origin || url.username || url.password) return { ok: false, httpStatus: 409, error: 'Static targets must be HTTPS origins.' };
  }
  const claim = await env.DB.prepare(`UPDATE site_documents SET promotion_release_id = ?
    WHERE id = 'default' AND (promotion_release_id IS NULL OR promotion_release_id = ?) AND live_release_id IS ?
    ${env.SITE_RELEASE_PUBLISHER && !params.keepClaimOnFailure ? 'AND NOT EXISTS (SELECT 1 FROM site_editor_publication WHERE release_id=site_documents.promotion_release_id)' : ''}`)
    .bind(releaseId, releaseId, row.parent_release_id).run();
  if (claim.meta.changes !== 1) return { ok: false, httpStatus: 409, error: 'Another activation is in progress or the release parent changed.' };
  const requestToken = crypto.randomUUID();
  const receipts: SiteReleaseTargetReceipt[] = [];
  try {
    const built = await buildReleaseBundle(bundle);
    if (JSON.stringify(built.manifest) !== row.manifest_json) throw new Error('Release archive no longer matches its recorded manifest.');
    const plan = staticVerificationPlan(built.files, built.manifest);
    const contract = JSON.stringify({ origins, contentHash: built.manifest.contentHash, probes: plan });
    await env.DB.prepare(`INSERT OR IGNORE INTO site_release_verification (release_id, contract_json, next_probe, updated_at) VALUES (?, ?, 0, ?)`)
      .bind(releaseId, contract, new Date().toISOString()).run();
    const step = await env.DB.prepare(`UPDATE site_release_verification SET active_request_token = ? WHERE release_id = ? AND contract_json = ? AND active_request_token IS NULL`)
      .bind(requestToken, releaseId, contract).run();
    if (step.meta.changes !== 1) return { ok: false, httpStatus: 409, error: 'A verification request is already running, or its target contract changed.' };
    const progress = await env.DB.prepare(`SELECT next_probe FROM site_release_verification WHERE release_id = ?`).bind(releaseId).first<{ next_probe: number }>();
    let next = progress!.next_probe;
    let budget = 16;
    const manifestProbe = plan.findIndex(probe => probe.artifact === 'release-manifest.json');
    if (next === 0) {
      for (const origin of origins) await verifyStaticTarget({ origin: origin!, ...built, fetcher: params.fetcher ?? fetch, range: { start: manifestProbe, count: 1 } });
      budget -= origins.length;
    }
    while (next < plan.length * origins.length && budget > 0) {
      const index = Math.floor(next / plan.length);
      const start = next % plan.length;
      const count = Math.min(budget, plan.length - start);
      await verifyStaticTarget({ origin: origins[index]!, files: built.files, manifest: built.manifest,
        fetcher: params.fetcher ?? fetch, range: { start, count } });
      next += count; budget -= count;
    }
    if (next < plan.length * origins.length) {
      await env.DB.prepare(`UPDATE site_release_verification SET next_probe = ?, active_request_token = NULL, updated_at = ? WHERE release_id = ? AND active_request_token = ?`)
        .bind(next, new Date().toISOString(), releaseId, requestToken).run();
      await env.DB.prepare(`UPDATE site_releases SET status = 'publishing', error_message = NULL WHERE id = ?`).bind(releaseId).run();
      const pending = await env.DB.prepare(`SELECT * FROM site_releases WHERE id = ?`).bind(releaseId).first<SiteReleaseRow>();
      return { ok: true, pending: true, release: releaseRecordFromRow(pending!) };
    }
    // Recheck manifest identity after all chunks. A target switched between
    // requests cannot inherit the earlier candidate's successful asset checks.
    for (const [index, origin] of origins.entries()) {
      await verifyStaticTarget({ origin: origin!, files: built.files, manifest: built.manifest,
        fetcher: params.fetcher ?? fetch, range: { start: manifestProbe, count: 1 } });
      receipts.push({ target: index === 0 ? 'cloudflare_pages' : 'fallback_origin', status: 'live',
        url: origin!, deploymentId: row.revision_tag, verifiedAt: new Date().toISOString(), errorMessage: null });
    }
    const now = new Date().toISOString();
    // All statements commit together. Draft documents, redirects and authoring
    // statuses are intentionally untouched, including during rollback.
    await env.DB.batch([
      env.DB.prepare(`UPDATE site_documents SET live_release_id = ?, promotion_release_id = NULL,
        updated_by_user_id = ?, updated_at = ? WHERE id = 'default' AND promotion_release_id = ? AND live_release_id IS ?`)
        .bind(releaseId, actorUserId, now, releaseId, row.parent_release_id),
      env.DB.prepare(`UPDATE site_releases SET status = 'live', target_receipts_json = ?, published_at = ?, error_message = NULL
        WHERE id = ? AND EXISTS (SELECT 1 FROM site_documents WHERE id = 'default' AND live_release_id = ?)`)
        .bind(JSON.stringify(receipts), now, releaseId, releaseId),
    ]);
    await env.DB.prepare(`DELETE FROM site_release_verification WHERE release_id = ? AND active_request_token = ?`).bind(releaseId, requestToken).run();
    const saved = await env.DB.prepare(`SELECT * FROM site_releases WHERE id = ?`).bind(releaseId).first<SiteReleaseRow>();
    if (saved?.status !== 'live') throw new Error('Activation could not be recorded; reconcile the static manifests before retrying.');
    return { ok: true, release: releaseRecordFromRow(saved) };
  } catch (error) {
    await env.DB.prepare(`DELETE FROM site_release_verification WHERE release_id = ? AND active_request_token = ?`).bind(releaseId, requestToken).run();
    const message = error instanceof Error ? error.message : 'Release verification failed. Last recorded live release is unchanged.';
    await env.DB.prepare(`UPDATE site_releases SET status = ?, error_message = ?, target_receipts_json = ? WHERE id = ? AND status != 'live'`)
      .bind(receipts.length ? 'partial' : 'prepared', message, JSON.stringify(receipts), releaseId).run();
    if (!params.keepClaimOnFailure) await env.DB.prepare(`UPDATE site_documents SET promotion_release_id = NULL WHERE id = 'default' AND promotion_release_id = ?`).bind(releaseId).run();
    return { ok: false, httpStatus: 409, error: message };
  }
}

export async function rollbackSiteRelease(params: {
  env: Env; targetReleaseId: string; actorUserId: string; appOrigin: string; fetcher?: FetchLike;
}): Promise<{ ok: true; release: SiteReleaseRecord; pages: SitePageRecord[] } | { ok: false; httpStatus: number; error: string }> {
  const { env } = params;
  const source = await env.DB.prepare(`SELECT * FROM site_releases WHERE id = ?`).bind(params.targetReleaseId).first<SiteReleaseRow>();
  if (!source?.bundle_snapshot_json || !source.published_at) return { ok: false, httpStatus: 404, error: 'A previously activated release archive is required.' };
  const { liveReleaseId } = await readSiteDocument(env.DB);
  const bundle = JSON.parse(source.bundle_snapshot_json) as ReleaseBundle;
  const now = new Date().toISOString();
  bundle.revisionTag = `rollback-${crypto.randomUUID().slice(0, 8)}`;
  bundle.createdAt = now;
  const built = await buildReleaseBundle(bundle);
  const id = `srel_${crypto.randomUUID()}`;
  await env.DB.prepare(`INSERT INTO site_releases (id, revision_tag, status, parent_release_id,
    manifest_json, bundle_snapshot_json, target_receipts_json, created_by_user_id, created_at)
    VALUES (?, ?, 'prepared', ?, ?, ?, '[]', ?, ?)`)
    .bind(id, bundle.revisionTag, liveReleaseId, JSON.stringify(built.manifest), built.bundleJson, params.actorUserId, now).run();
  const saved = await env.DB.prepare(`SELECT * FROM site_releases WHERE id = ?`).bind(id).first<SiteReleaseRow>();
  return { ok: true, release: releaseRecordFromRow(saved!), pages: await loadAllSitePages(env.DB) };
}

export async function validateSlugAndRedirectTarget(params: {
  db: D1Database;
  slug: string;
  excludePageId?: string;
}): Promise<{ ok: true; normalized: string } | { ok: false; error: string }> {
  const normalized = normalizePublicSlug(params.slug);
  if (!normalized) {
    return { ok: false, error: 'Enter a valid route path such as /about or /guides/setup.' };
  }
  if (isReservedSiteSlug(normalized)) {
    return { ok: false, error: `Route "${normalized}" is reserved for Intendant dashboard, admin, or system routes.` };
  }
  const existingPage = await params.db
    .prepare(`SELECT id FROM site_pages WHERE slug = ? AND id != ?`)
    .bind(normalized, params.excludePageId ?? '')
    .first<{ id: string }>();
  if (existingPage) {
    return { ok: false, error: `Route "${normalized}" is already assigned to another page.` };
  }
  return { ok: true, normalized };
}
