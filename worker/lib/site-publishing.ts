import {
  collectReferencedMediaIds,
  createStarterPageDocument,
  defaultSiteDocument,
  detectRedirectCycle,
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
import { buildStaticSiteArtifacts, type StaticMediaBinary } from '../../shared/site-static-build';
import { sha256Hex } from './crypto';
import type { FetchLike } from './discord-api';
import { isConfiguredValue } from './http';
import { inspectUploadedImageData } from './media-safety';
import { readSiteAccessSettings } from './site-access';
import type { Env } from '../types';

interface SiteDocumentRow {
  id: string;
  schema_version: number;
  theme_json: string;
  layout_json: string;
  shared_sections_json: string;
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
  bundle_json: string | null;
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
       id, schema_version, theme_json, layout_json, shared_sections_json,
       draft_revision, live_release_id, updated_by_user_id, updated_at
     ) VALUES ('default', 1, ?, ?, ?, 1, NULL, 'system', ?)`,
  )
    .bind(
      JSON.stringify(starterSite.theme),
      JSON.stringify(starterSite.layout),
      JSON.stringify(starterSite.sharedSections),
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
    theme = { ...fallback.theme, ...JSON.parse(docRow.theme_json) };
  } catch { /* fallback */ }
  try {
    layout = { ...fallback.layout, ...JSON.parse(docRow.layout_json) };
  } catch { /* fallback */ }
  try {
    const parsed = JSON.parse(docRow.shared_sections_json);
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
            NULL AS bundle_json, target_receipts_json, error_message, created_by_user_id, created_at, published_at
     FROM site_releases ORDER BY created_at DESC LIMIT 25`,
  ).all<SiteReleaseRow>();
  return rows.results.map(releaseRecordFromRow);
}

export async function loadPublicSiteProjection(db: D1Database, env: Env): Promise<SitePublicProjection> {
  const [{ site, liveReleaseId }, settings, redirects, mediaRows, publishedRows] = await Promise.all([
    readSiteDocument(db),
    readSiteAccessSettings(db),
    loadSiteRedirects(db),
    loadSiteMediaList(db),
    db.prepare(
      `SELECT p.id, p.slug, p.system_key, p.updated_at, r.doc_json AS published_doc_json, p.draft_doc_json
       FROM site_pages p
       LEFT JOIN site_page_revisions r ON r.id = p.published_revision_id
       WHERE p.status = 'published'
       ORDER BY p.is_system DESC, p.slug ASC`,
    ).all<{
      id: string;
      slug: string;
      system_key: SitePageRecord['systemKey'];
      updated_at: string;
      published_doc_json: string | null;
      draft_doc_json: string;
    }>(),
  ]);

  const pages = publishedRows.results.map((r) => {
    const doc = JSON.parse(r.published_doc_json ?? r.draft_doc_json) as PageDocument;
    delete doc.draftNotes;
    return {
      id: r.id,
      slug: r.slug,
      systemKey: r.system_key,
      doc,
      updatedAt: r.updated_at,
    };
  });

  const referencedIds = collectReferencedMediaIds(
    site,
    pages.map((p) => ({ doc: p.doc })),
  );
  const publicMedia = mediaRows
    .filter((m) => referencedIds.has(m.id))
    .map((m) => ({
      id: m.id,
      filename: m.filename,
      contentType: m.contentType,
      width: m.width,
      height: m.height,
      altDefault: m.altDefault,
      decorative: m.decorative,
      previewUrl: m.previewUrl,
      sha256: m.sha256,
    }));

  let liveReleaseTag: string | null = null;
  if (liveReleaseId) {
    const rel = await db.prepare(`SELECT revision_tag FROM site_releases WHERE id = ?`).bind(liveReleaseId).first<{ revision_tag: string }>();
    liveReleaseTag = rel?.revision_tag ?? null;
  }

  return {
    site,
    pages,
    redirects,
    media: publicMedia,
    liveReleaseTag,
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

async function deployToCloudflarePages(params: {
  env: Env;
  files: Map<string, Uint8Array>;
  fetcher: FetchLike;
}): Promise<SiteReleaseTargetReceipt> {
  const { env, files, fetcher } = params;
  if (
    !isConfiguredValue(env.CF_PAGES_ACCOUNT_ID) ||
    !isConfiguredValue(env.CF_PAGES_PROJECT_NAME) ||
    !isConfiguredValue(env.CF_PAGES_DEPLOY_TOKEN)
  ) {
    return {
      target: 'cloudflare_pages',
      status: 'not_configured',
      url: null,
      deploymentId: null,
      verifiedAt: null,
      errorMessage: 'Cloudflare Pages Direct Upload credentials (CF_PAGES_ACCOUNT_ID, CF_PAGES_PROJECT_NAME, CF_PAGES_DEPLOY_TOKEN) are not configured; artifact bundle prepared.',
    };
  }

  const formData = new FormData();
  const manifestObj: Record<string, string> = {};
  for (const [path, bytes] of files.entries()) {
    const cleanPath = path.startsWith('/') ? path : `/${path}`;
    manifestObj[cleanPath] = path;
    const copy = new Uint8Array(bytes.byteLength);
    copy.set(bytes);
    formData.append(path, new Blob([copy.buffer]), path);
  }
  formData.append('manifest', JSON.stringify(manifestObj));

  try {
    const resp = await fetcher(
      `https://api.cloudflare.com/client/v4/accounts/${encodeURIComponent(env.CF_PAGES_ACCOUNT_ID!)}/pages/projects/${encodeURIComponent(env.CF_PAGES_PROJECT_NAME!)}/deployments`,
      {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${env.CF_PAGES_DEPLOY_TOKEN!}`,
        },
        body: formData,
        redirect: 'manual',
        signal: AbortSignal.timeout(15000),
      },
    );

    const payload = (await resp.json().catch(() => null)) as {
      success?: boolean;
      result?: { id?: string; url?: string };
      errors?: Array<{ message?: string }>;
    } | null;

    if (!resp.ok || !payload?.success) {
      return {
        target: 'cloudflare_pages',
        status: 'failed',
        url: null,
        deploymentId: null,
        verifiedAt: null,
        errorMessage: payload?.errors?.[0]?.message ?? `Cloudflare Pages returned HTTP ${resp.status}.`,
      };
    }

    return {
      target: 'cloudflare_pages',
      status: 'live',
      url: payload.result?.url ?? null,
      deploymentId: payload.result?.id ?? null,
      verifiedAt: new Date().toISOString(),
      errorMessage: null,
    };
  } catch (err) {
    return {
      target: 'cloudflare_pages',
      status: 'failed',
      url: null,
      deploymentId: null,
      verifiedAt: null,
      errorMessage: err instanceof Error ? err.message : 'Cloudflare Pages deployment request failed.',
    };
  }
}

export async function publishSiteRelease(params: {
  env: Env;
  actorUserId: string;
  pageIdsToPublish?: string[] | null;
  idempotencyKey?: string | null;
  expectedParentReleaseId?: string | null;
  appOrigin: string;
  fetcher?: FetchLike;
}): Promise<
  | { ok: true; deduplicated: boolean; release: SiteReleaseRecord; pages: SitePageRecord[] }
  | { ok: false; httpStatus: number; code: string; message: string; validationIssues?: unknown }
> {
  const { env, actorUserId, pageIdsToPublish, idempotencyKey, expectedParentReleaseId, appOrigin } = params;
  const fetcher = params.fetcher ?? fetch;
  await ensureDefaultSiteInitialized(env.DB);

  if (idempotencyKey) {
    const existing = await env.DB.prepare(
      `SELECT * FROM site_releases WHERE idempotency_key = ?`,
    )
      .bind(idempotencyKey)
      .first<SiteReleaseRow>();
    if (existing) {
      return {
        ok: true,
        deduplicated: true,
        release: releaseRecordFromRow(existing),
        pages: await loadAllSitePages(env.DB),
      };
    }
  }

  const [{ site, liveReleaseId }, pageRows, redirects, mediaRows, settings] = await Promise.all([
    readSiteDocument(env.DB),
    env.DB.prepare(`SELECT * FROM site_pages ORDER BY is_system DESC, slug ASC`).all<SitePageRow>(),
    loadSiteRedirects(env.DB),
    env.DB.prepare(`SELECT * FROM site_media_assets`).all<SiteMediaAssetRow>(),
    readSiteAccessSettings(env.DB),
  ]);

  if (expectedParentReleaseId !== undefined && expectedParentReleaseId !== liveReleaseId) {
    return {
      ok: false,
      httpStatus: 409,
      code: 'RELEASE_PARENT_CONFLICT',
      message: 'Another release was published or rolled back since you loaded the editor. Refresh releases and confirm before publishing.',
    };
  }

  const cycle = detectRedirectCycle(redirects);
  if (cycle) {
    return {
      ok: false,
      httpStatus: 400,
      code: 'REDIRECT_CYCLE',
      message: `Redirect cycle detected at "${cycle}". Remove the cycle before publishing.`,
    };
  }

  const targetIds = pageIdsToPublish && pageIdsToPublish.length > 0 ? new Set(pageIdsToPublish) : null;
  const mediaIds = new Set(mediaRows.results.map((m) => m.id));
  const pagesToStage = pageRows.results.map((row) => {
    const shouldPublishDraft = row.status === 'published' || (targetIds ? targetIds.has(row.id) : false);
    const doc = JSON.parse(row.draft_doc_json) as PageDocument;
    return {
      row,
      doc,
      willBePublished: shouldPublishDraft && row.status !== 'archived' && row.status !== 'unpublished' ? true : Boolean(targetIds?.has(row.id)),
    };
  });

  const knownPublishedSlugs = new Set(
    pagesToStage.filter((p) => p.willBePublished).map((p) => p.row.slug),
  );

  // Validate all pages that will be included in the release
  const validationFailures: Array<{ pageId: string; slug: string; issues: unknown[] }> = [];
  for (const item of pagesToStage) {
    if (!item.willBePublished) continue;
    const issues = validatePageForPublish({
      page: { slug: item.row.slug, systemKey: item.row.system_key, doc: item.doc },
      site,
      mediaIds,
      knownPublishedSlugs,
    });
    const errors = issues.filter((i) => i.severity === 'error');
    if (errors.length > 0) {
      validationFailures.push({ pageId: item.row.id, slug: item.row.slug, issues: errors });
    }
  }

  if (validationFailures.length > 0) {
    return {
      ok: false,
      httpStatus: 400,
      code: 'PUBLISH_VALIDATION_FAILED',
      message: `Fix ${validationFailures.length} page validation error(s) before publishing.`,
      validationIssues: validationFailures,
    };
  }

  const nowIso = new Date().toISOString();

  // Promote target pages' current drafts into immutable revisions
  const compiledInputPages: Array<{
    id: string;
    slug: string;
    status: SitePageRecord['status'];
    systemKey: SitePageRecord['systemKey'];
    draftRevision: number;
    publishedRevisionNumber: number | null;
    doc: PageDocument;
  }> = [];

  for (const item of pagesToStage) {
    if (item.willBePublished) {
      const nextRevNum = item.row.draft_revision;
      const revId = `rev_${item.row.id}_${nextRevNum}_${crypto.randomUUID().slice(0, 6)}`;
      await env.DB.prepare(
        `INSERT INTO site_page_revisions (
           id, page_id, revision_number, doc_json, summary, created_by_user_id, created_at
         ) VALUES (?, ?, ?, ?, 'Published in release', ?, ?)`,
      )
        .bind(revId, item.row.id, nextRevNum, item.row.draft_doc_json, actorUserId, nowIso)
        .run();

      await env.DB.prepare(
        `UPDATE site_pages
         SET status = 'published', published_revision_id = ?, updated_at = ?
         WHERE id = ?`,
      )
        .bind(revId, nowIso, item.row.id)
        .run();

      compiledInputPages.push({
        id: item.row.id,
        slug: item.row.slug,
        status: 'published',
        systemKey: item.row.system_key,
        draftRevision: item.row.draft_revision,
        publishedRevisionNumber: nextRevNum,
        doc: item.doc,
      });
    } else {
      compiledInputPages.push({
        id: item.row.id,
        slug: item.row.slug,
        status: item.row.status,
        systemKey: item.row.system_key,
        draftRevision: item.row.draft_revision,
        publishedRevisionNumber: null,
        doc: item.doc,
      });
    }
  }

  const revisionTag = `rel-${nowIso.slice(0, 10).replace(/-/g, '')}-${crypto.randomUUID().slice(0, 6)}`;
  const mediaBinaries: StaticMediaBinary[] = mediaRows.results.map((m) => ({
    asset: mediaAssetFromRow(m),
    bytes: base64ToUint8Array(m.data_base64),
  }));

  const primaryOrigin =
    settings.publicPrimaryOrigin ??
    (isConfiguredValue(env.SITE_PRIMARY_ORIGIN) ? env.SITE_PRIMARY_ORIGIN! : null);
  const fallbackOrigin =
    settings.publicFallbackOrigin ??
    (isConfiguredValue(env.SITE_FALLBACK_ORIGIN) ? env.SITE_FALLBACK_ORIGIN! : null);

  const built = await buildStaticSiteArtifacts({
    site,
    pages: compiledInputPages,
    redirects,
    media: mediaBinaries,
    revisionTag,
    createdAt: nowIso,
    liveAppOrigin: appOrigin,
    primaryOrigin,
    fallbackOrigin,
  });

  const cfReceipt = await deployToCloudflarePages({ env, files: built.files, fetcher });
  const localReceipt: SiteReleaseTargetReceipt = {
    target: 'local_bundle',
    status: 'prepared',
    url: `${appOrigin.replace(/\/+$/, '')}/`,
    deploymentId: revisionTag,
    verifiedAt: nowIso,
    errorMessage: null,
  };
  const targetReceipts: SiteReleaseTargetReceipt[] = [cfReceipt, localReceipt];

  const releaseStatus: SiteReleaseRecord['status'] =
    cfReceipt.status === 'live'
      ? 'live'
      : cfReceipt.status === 'failed'
        ? 'failed'
        : 'prepared';

  const releaseId = `srel_${crypto.randomUUID()}`;
  await env.DB.prepare(
    `INSERT INTO site_releases (
       id, revision_tag, status, parent_release_id, idempotency_key, manifest_json,
       bundle_json, target_receipts_json, error_message, created_by_user_id, created_at, published_at
     ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
  )
    .bind(
      releaseId,
      revisionTag,
      releaseStatus,
      liveReleaseId,
      idempotencyKey ?? null,
      JSON.stringify(built.manifest),
      built.bundleJson,
      JSON.stringify(targetReceipts),
      cfReceipt.errorMessage,
      actorUserId,
      nowIso,
      releaseStatus === 'live' || releaseStatus === 'prepared' ? nowIso : null,
    )
    .run();

  if (releaseStatus !== 'failed') {
    await env.DB.prepare(
      `UPDATE site_documents SET live_release_id = ?, updated_by_user_id = ?, updated_at = ? WHERE id = 'default'`,
    )
      .bind(releaseId, actorUserId, nowIso)
      .run();
  }

  const savedRow = await env.DB.prepare(`SELECT * FROM site_releases WHERE id = ?`).bind(releaseId).first<SiteReleaseRow>();
  return {
    ok: true,
    deduplicated: false,
    release: releaseRecordFromRow(savedRow!),
    pages: await loadAllSitePages(env.DB),
  };
}

export async function rollbackSiteRelease(params: {
  env: Env;
  targetReleaseId: string;
  actorUserId: string;
  appOrigin: string;
  fetcher?: FetchLike;
}): Promise<{ ok: true; release: SiteReleaseRecord; pages: SitePageRecord[] } | { ok: false; httpStatus: number; error: string }> {
  const { env, targetReleaseId, actorUserId, appOrigin } = params;
  const relRow = await env.DB.prepare(`SELECT * FROM site_releases WHERE id = ?`).bind(targetReleaseId).first<SiteReleaseRow>();
  if (!relRow || !relRow.bundle_json) {
    return { ok: false, httpStatus: 404, error: 'Target release archive was not found.' };
  }

  const parsedBundle = JSON.parse(relRow.bundle_json) as {
    site: SiteDocument;
    pages: Array<{
      id: string;
      slug: string;
      status: SitePageRecord['status'];
      systemKey: SitePageRecord['systemKey'];
      doc: PageDocument;
    }>;
    redirects: SiteRedirectRecord[];
  };

  const nowIso = new Date().toISOString();

  await env.DB.prepare(
    `UPDATE site_documents
     SET theme_json = ?, layout_json = ?, shared_sections_json = ?,
         draft_revision = draft_revision + 1, updated_by_user_id = ?, updated_at = ?
     WHERE id = 'default'`,
  )
    .bind(
      JSON.stringify(parsedBundle.site.theme),
      JSON.stringify(parsedBundle.site.layout),
      JSON.stringify(parsedBundle.site.sharedSections),
      actorUserId,
      nowIso,
    )
    .run();

  for (const p of parsedBundle.pages) {
    const revId = `rev_${p.id}_rb_${crypto.randomUUID().slice(0, 6)}`;
    const docJson = JSON.stringify(p.doc);
    await env.DB.prepare(
      `INSERT INTO site_pages (
         id, slug, title, status, is_system, system_key, draft_doc_json, draft_revision,
         published_revision_id, last_editor_user_id, created_at, updated_at
       ) VALUES (?, ?, ?, 'published', ?, ?, ?, 1, ?, ?, ?, ?)
       ON CONFLICT(id) DO UPDATE SET
         slug = excluded.slug,
         title = excluded.title,
         status = 'published',
         draft_doc_json = excluded.draft_doc_json,
         draft_revision = site_pages.draft_revision + 1,
         published_revision_id = excluded.published_revision_id,
         last_editor_user_id = excluded.last_editor_user_id,
         updated_at = excluded.updated_at`,
    )
      .bind(
        p.id,
        p.slug,
        p.doc.title,
        p.systemKey ? 1 : 0,
        p.systemKey ?? null,
        docJson,
        revId,
        actorUserId,
        nowIso,
        nowIso,
      )
      .run();

    await env.DB.prepare(
      `INSERT INTO site_page_revisions (
         id, page_id, revision_number, doc_json, summary, created_by_user_id, created_at
       ) VALUES (?, ?, (SELECT draft_revision FROM site_pages WHERE id = ?), ?, ?, ?, ?)`,
    )
      .bind(revId, p.id, p.id, docJson, `Rolled back to ${relRow.revision_tag}`, actorUserId, nowIso)
      .run();
  }

  const republish = await publishSiteRelease({
    env,
    actorUserId,
    pageIdsToPublish: parsedBundle.pages.map((p) => p.id),
    appOrigin,
    fetcher: params.fetcher,
  });
  if (!republish.ok) {
    return { ok: false, httpStatus: republish.httpStatus, error: republish.message };
  }
  return { ok: true, release: republish.release, pages: republish.pages };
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
