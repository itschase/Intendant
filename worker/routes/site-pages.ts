import { checkEditorPublisher, runEditorPublishStep } from '../lib/site-editor-publication';
import {
  collectReferencedMediaIds,
  createStarterPageDocument,
  detectRedirectCycle,
  isReservedSiteSlug,
  normalizePublicSlug,
  type PageDocument,
  type SiteDocument,
} from '../../shared/site-pages';
import type { FetchLike } from '../lib/discord-api';
import {
  errorResponse,
  isConfiguredValue,
  jsonResponse,
  verifyCsrfHeader,
  verifySameOrigin,
} from '../lib/http';
import { authorizeMasterAdminRequest } from '../lib/site-access';
import {
  activatePreparedSiteRelease,
  ensureDefaultSiteInitialized,
  loadAllSitePages,
  loadPageWithRevisions,
  loadPublicSiteProjection,
  loadSiteMediaList,
  loadSiteRedirects,
  loadSiteReleases,
  pageRecordFromRow,
  publishSiteRelease,
  readSiteDocument,
  rollbackSiteRelease,
  storeSiteMediaAsset,
  saveSitePageDraft,
  validateSlugAndRedirectTarget,
  type SiteMediaAssetRow,
  type SitePageRow,
} from '../lib/site-publishing';
import type { Env } from '../types';

function resolveOrigin(request: Request, env: Env): string {
  if (isConfiguredValue(env.APP_ORIGIN)) {
    try {
      return new URL(env.APP_ORIGIN).origin;
    } catch { /* fall through */ }
  }
  return new URL(request.url).origin;
}

async function readJsonBody(request: Request, maxBytes = 256 * 1024): Promise<Record<string, unknown> | null> {
  if (Number(request.headers.get('content-length')) > maxBytes) return null;
  const text = await request.text();
  if (text.length > maxBytes) return null;
  try {
    const parsed: unknown = JSON.parse(text);
    return parsed && typeof parsed === 'object' && !Array.isArray(parsed)
      ? (parsed as Record<string, unknown>)
      : null;
  } catch {
    return null;
  }
}

export async function handlePublicSiteProjection(_request: Request, env: Env): Promise<Response> {
  const projection = await loadPublicSiteProjection(env.DB, env);
  return jsonResponse(projection, {
    headers: {
      'Cache-Control': 'public, max-age=60, stale-while-revalidate=300',
    },
  });
}

export async function handleServeSiteMedia(
  request: Request,
  env: Env,
  mediaId: string,
): Promise<Response> {
  const row = await env.DB.prepare(
    `SELECT * FROM site_media_assets WHERE id = ?`,
  )
    .bind(mediaId)
    .first<SiteMediaAssetRow>();

  if (!row) {
    return errorResponse(404, 'Media asset not found.', 'MEDIA_NOT_FOUND');
  }

  // Verify asset is either referenced on a published public page/layout OR requester is the authorized owner previewing drafts
  const projection = await loadPublicSiteProjection(env.DB, env);
  const publicReferenced = collectReferencedMediaIds(projection.site, projection.pages);

  const isPubliclyReferenced = publicReferenced.has(mediaId);
  if (!isPubliclyReferenced) {
    const admin = await authorizeMasterAdminRequest(request, env);
    if (!admin.ok) {
      return errorResponse(404, 'Media asset is not published.', 'MEDIA_NOT_PUBLISHED');
    }
  }

  const bin = atob(row.data_base64);
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i += 1) bytes[i] = bin.charCodeAt(i);

  return new Response(bytes, {
    status: 200,
    headers: {
      'Content-Type': row.content_type,
      'Content-Length': String(bytes.byteLength),
      'X-Content-Type-Options': 'nosniff',
      'Cache-Control': isPubliclyReferenced ? 'public, max-age=86400' : 'no-store',
    },
  });
}

export async function handleAdminGetPagesWorkspace(request: Request, env: Env): Promise<Response> {
  const admin = await authorizeMasterAdminRequest(request, env);
  if (!admin.ok) return admin.response;

  const [siteState, pages, redirects, media, releases] = await Promise.all([
    readSiteDocument(env.DB),
    loadAllSitePages(env.DB),
    loadSiteRedirects(env.DB),
    loadSiteMediaList(env.DB),
    loadSiteReleases(env.DB),
  ]);

  return jsonResponse({
    site: siteState.site,
    siteDraftRevision: siteState.draftRevision,
    liveReleaseId: siteState.liveReleaseId,
    directPublishingAvailable: Boolean(env.SITE_RELEASE_PUBLISHER && siteState.liveReleaseId),
    pendingEditorReleaseId: env.SITE_RELEASE_PUBLISHER ? (await env.DB.prepare(
      "SELECT d.promotion_release_id AS id FROM site_documents d JOIN site_editor_publication p ON p.release_id=d.promotion_release_id WHERE d.id='default'"
    ).first<{id:string}>())?.id ?? null : null,
    pages,
    redirects,
    media,
    releases,
  });
}

export async function handleAdminCreatePage(request: Request, env: Env): Promise<Response> {
  const admin = await authorizeMasterAdminRequest(request, env);
  if (!admin.ok) return admin.response;
  if (!verifySameOrigin(request, env) || !(await verifyCsrfHeader(request, admin.auth.session.csrf_token_hash))) {
    return errorResponse(403, 'Request verification failed.', 'CSRF_INVALID');
  }

  await ensureDefaultSiteInitialized(env.DB);
  const body = await readJsonBody(request, 64 * 1024);
  if (!body) return errorResponse(400, 'Invalid JSON body.', 'INVALID_JSON');

  const rawSlug = typeof body.slug === 'string' ? body.slug : '';
  const slugCheck = await validateSlugAndRedirectTarget({ db: env.DB, slug: rawSlug });
  if (!slugCheck.ok) {
    return errorResponse(400, slugCheck.error, 'INVALID_SLUG');
  }

  const template = body.template === 'features' || body.template === 'apply' ? body.template : 'blank';
  const starter = createStarterPageDocument(template, slugCheck.normalized);
  const title = typeof body.title === 'string' && body.title.trim() ? body.title.trim().slice(0, 100) : starter.title;
  const navLabel = typeof body.navLabel === 'string' && body.navLabel.trim() ? body.navLabel.trim().slice(0, 40) : title;
  const doc: PageDocument = {
    ...starter,
    title,
    navLabel,
    canonicalPath: slugCheck.normalized,
  };

  const pageId = `pg_${crypto.randomUUID().replace(/-/g, '').slice(0, 14)}`;
  const revId = `rev_${pageId}_1`;
  const nowIso = new Date().toISOString();
  const docJson = JSON.stringify(doc);

  await env.DB.prepare(
    `INSERT INTO site_pages (
       id, slug, title, status, is_system, system_key, draft_doc_json,
       draft_revision, published_revision_id, last_editor_user_id, created_at, updated_at
     ) VALUES (?, ?, ?, 'draft', 0, NULL, ?, 1, NULL, ?, ?, ?)`,
  )
    .bind(pageId, slugCheck.normalized, title, docJson, admin.auth.session.user_id, nowIso, nowIso)
    .run();

  await env.DB.prepare(
    `INSERT INTO site_page_revisions (
       id, page_id, revision_number, doc_json, summary, created_by_user_id, created_at
     ) VALUES (?, ?, 1, ?, ?, ?, ?)`,
  )
    .bind(revId, pageId, docJson, `Created from ${template} starter`, admin.auth.session.user_id, nowIso)
    .run();

  const detail = await loadPageWithRevisions(env.DB, pageId);
  return jsonResponse({ page: detail?.page, revisions: detail?.revisions ?? [], pages: await loadAllSitePages(env.DB) }, { status: 201 });
}

export async function handleAdminGetPageDetail(request: Request, env: Env, pageId: string): Promise<Response> {
  const admin = await authorizeMasterAdminRequest(request, env);
  if (!admin.ok) return admin.response;

  const detail = await loadPageWithRevisions(env.DB, pageId);
  if (!detail) {
    return errorResponse(404, 'Page not found.', 'PAGE_NOT_FOUND');
  }
  return jsonResponse(detail);
}

export async function handleAdminUpdatePage(request: Request, env: Env, pageId: string): Promise<Response> {
  const admin = await authorizeMasterAdminRequest(request, env);
  if (!admin.ok) return admin.response;
  if (!verifySameOrigin(request, env) || !(await verifyCsrfHeader(request, admin.auth.session.csrf_token_hash))) {
    return errorResponse(403, 'Request verification failed.', 'CSRF_INVALID');
  }

  const row = await env.DB.prepare(`SELECT * FROM site_pages WHERE id = ?`).bind(pageId).first<SitePageRow>();
  if (!row) {
    return errorResponse(404, 'Page not found.', 'PAGE_NOT_FOUND');
  }

  const body = await readJsonBody(request, 256 * 1024);
  if (!body) return errorResponse(400, 'Invalid or oversized page payload.', 'INVALID_JSON');

  const nowIso = new Date().toISOString();

  // Duplicate existing page
  if (body.action === 'duplicate') {
    const candidateSlug = typeof body.slug === 'string' && body.slug.trim()
      ? body.slug
      : `${row.slug === '/' ? '/home' : row.slug}-copy-${crypto.randomUUID().slice(0, 4)}`;
    const slugCheck = await validateSlugAndRedirectTarget({ db: env.DB, slug: candidateSlug });
    if (!slugCheck.ok) return errorResponse(400, slugCheck.error, 'INVALID_SLUG');

    const newId = `pg_${crypto.randomUUID().replace(/-/g, '').slice(0, 14)}`;
    const doc = JSON.parse(row.draft_doc_json) as PageDocument;
    doc.title = `${doc.title} (Copy)`.slice(0, 100);
    doc.canonicalPath = slugCheck.normalized;
    const docJson = JSON.stringify(doc);

    await env.DB.prepare(
      `INSERT INTO site_pages (
         id, slug, title, status, is_system, system_key, draft_doc_json,
         draft_revision, published_revision_id, last_editor_user_id, created_at, updated_at
       ) VALUES (?, ?, ?, 'draft', 0, NULL, ?, 1, NULL, ?, ?, ?)`,
    )
      .bind(newId, slugCheck.normalized, doc.title, docJson, admin.auth.session.user_id, nowIso, nowIso)
      .run();

    return jsonResponse({
      page: (await loadPageWithRevisions(env.DB, newId))?.page,
      pages: await loadAllSitePages(env.DB),
    }, { status: 201 });
  }

  // Restore specific historical revision as current draft
  if (body.action === 'restore_revision' && typeof body.revisionId === 'string') {
    const rev = await env.DB.prepare(
      `SELECT doc_json, revision_number FROM site_page_revisions WHERE id = ? AND page_id = ?`,
    )
      .bind(body.revisionId, pageId)
      .first<{ doc_json: string; revision_number: number }>();
    if (!rev) return errorResponse(404, 'Revision not found.', 'REVISION_NOT_FOUND');

    const parsedDoc = JSON.parse(rev.doc_json) as PageDocument;
    const nextRev = row.draft_revision + 1;
    await env.DB.prepare(
      `UPDATE site_pages
       SET draft_doc_json = ?, title = ?, draft_revision = ?, last_editor_user_id = ?, updated_at = ?
       WHERE id = ?`,
    )
      .bind(rev.doc_json, parsedDoc.title, nextRev, admin.auth.session.user_id, nowIso, pageId)
      .run();

    await env.DB.prepare(
      `INSERT INTO site_page_revisions (
         id, page_id, revision_number, doc_json, summary, created_by_user_id, created_at
       ) VALUES (?, ?, ?, ?, ?, ?, ?)`,
    )
      .bind(`rev_${pageId}_${nextRev}`, pageId, nextRev, rev.doc_json, `Restored draft from revision #${rev.revision_number}`, admin.auth.session.user_id, nowIso)
      .run();

    const detail = await loadPageWithRevisions(env.DB, pageId);
    return jsonResponse({ ...detail, pages: await loadAllSitePages(env.DB) });
  }

  // Status transitions (unpublish / archive / restore_draft)
  if (body.action === 'unpublish' || body.action === 'archive' || body.action === 'restore_draft') {
    if (row.is_system === 1 && body.action !== 'restore_draft') {
      return errorResponse(400, 'System routes (/, /features, /apply, /404) cannot be unpublished or archived.', 'SYSTEM_PAGE_PROTECTED');
    }
    const nextStatus = body.action === 'archive' ? 'archived' : body.action === 'unpublish' ? 'unpublished' : 'draft';
    await env.DB.prepare(
      `UPDATE site_pages SET status = ?, last_editor_user_id = ?, updated_at = ? WHERE id = ?`,
    )
      .bind(nextStatus, admin.auth.session.user_id, nowIso, pageId)
      .run();
    const detail = await loadPageWithRevisions(env.DB, pageId);
    return jsonResponse({ ...detail, pages: await loadAllSitePages(env.DB) });
  }

  // Slug rename with optional automatic 301 redirect + collision/cycle guard
  if (typeof body.newSlug === 'string' && body.newSlug.trim()) {
    if (row.is_system === 1) {
      return errorResponse(400, 'System route slugs cannot be renamed.', 'SYSTEM_PAGE_PROTECTED');
    }
    const slugCheck = await validateSlugAndRedirectTarget({ db: env.DB, slug: body.newSlug, excludePageId: pageId });
    if (!slugCheck.ok) return errorResponse(400, slugCheck.error, 'INVALID_SLUG');

    const oldSlug = row.slug;
    const currentDoc = JSON.parse(row.draft_doc_json) as PageDocument;
    currentDoc.canonicalPath = slugCheck.normalized;

    if (body.createRedirect === true && oldSlug !== slugCheck.normalized) {
      const existingRedirects = await loadSiteRedirects(env.DB);
      const cycle = detectRedirectCycle([
        ...existingRedirects.filter((r) => r.fromPath !== oldSlug),
        { fromPath: oldSlug, toPath: slugCheck.normalized },
      ]);
      if (cycle) {
        return errorResponse(400, `Creating a redirect from ${oldSlug} to ${slugCheck.normalized} creates a redirect loop.`, 'REDIRECT_CYCLE');
      }
      await env.DB.prepare(
        `INSERT INTO site_redirects (from_path, to_path, status_code, created_by_user_id, created_at)
         VALUES (?, ?, 301, ?, ?)
         ON CONFLICT(from_path) DO UPDATE SET to_path = excluded.to_path, status_code = 301`,
      )
        .bind(oldSlug, slugCheck.normalized, admin.auth.session.user_id, nowIso)
        .run();
    }

    await env.DB.prepare(
      `UPDATE site_pages
       SET slug = ?, draft_doc_json = ?, draft_revision = draft_revision + 1,
           last_editor_user_id = ?, updated_at = ?
       WHERE id = ?`,
    )
      .bind(slugCheck.normalized, JSON.stringify(currentDoc), admin.auth.session.user_id, nowIso, pageId)
      .run();

    const detail = await loadPageWithRevisions(env.DB, pageId);
    return jsonResponse({ ...detail, redirects: await loadSiteRedirects(env.DB), pages: await loadAllSitePages(env.DB) });
  }

  // Standard draft update with optimistic revision check (HTTP 409 on conflict)
  if (!body.doc || typeof body.doc !== 'object') {
    return errorResponse(400, 'Page document payload is required.', 'INVALID_PAGE_DOC');
  }

  if (typeof body.expectedDraftRevision === 'number' && body.expectedDraftRevision !== row.draft_revision) {
    const latest = pageRecordFromRow(row);
    return jsonResponse(
      {
        error: `Page was modified elsewhere (your revision #${body.expectedDraftRevision}, server at #${row.draft_revision}).`,
        code: 'REVISION_CONFLICT',
        latestPage: latest,
      },
      { status: 409 },
    );
  }

  if (!Number.isSafeInteger(body.expectedDraftRevision) || Number(body.expectedDraftRevision) < 1) {
    return errorResponse(428, 'The current draft revision is required for every save.', 'DRAFT_REVISION_REQUIRED');
  }
  const nextDoc = body.doc as PageDocument;
  if (typeof nextDoc.title !== 'string' || !Array.isArray(nextDoc.blocks) || nextDoc.blocks.length > 200 || nextDoc.canonicalPath !== row.slug) {
    return errorResponse(400, 'Invalid page document structure.', 'INVALID_PAGE_DOC');
  }
  nextDoc.title = nextDoc.title.trim().slice(0, 120) || row.title;
  nextDoc.schemaVersion = 1;
  const saved = await saveSitePageDraft({
    db: env.DB, pageId, expectedRevision: Number(body.expectedDraftRevision), doc: nextDoc,
    actorUserId: admin.auth.session.user_id, recordRevision: body.recordRevision === true,
    summary: typeof body.summary === 'string' ? body.summary.slice(0, 120) : undefined,
  });
  if (!saved) return errorResponse(409, 'Another edit was saved first. Reload or download your local draft.', 'REVISION_CONFLICT');

  const detail = await loadPageWithRevisions(env.DB, pageId);
  return jsonResponse({ ...detail, pages: await loadAllSitePages(env.DB) });
}

export async function handleAdminDeletePage(request: Request, env: Env, pageId: string): Promise<Response> {
  const admin = await authorizeMasterAdminRequest(request, env);
  if (!admin.ok) return admin.response;
  if (!verifySameOrigin(request, env) || !(await verifyCsrfHeader(request, admin.auth.session.csrf_token_hash))) {
    return errorResponse(403, 'Request verification failed.', 'CSRF_INVALID');
  }

  const row = await env.DB.prepare(`SELECT is_system, status FROM site_pages WHERE id = ?`).bind(pageId).first<{ is_system: number; status: string }>();
  if (!row) return errorResponse(404, 'Page not found.', 'PAGE_NOT_FOUND');
  if (row.is_system === 1) return errorResponse(400, 'System routes cannot be deleted.', 'SYSTEM_PAGE_PROTECTED');
  if (row.status === 'published') return errorResponse(409, 'Unpublish or archive this page before deleting.', 'PAGE_PUBLISHED');

  await env.DB.prepare(`DELETE FROM site_pages WHERE id = ?`).bind(pageId).run();
  return jsonResponse({ ok: true, pages: await loadAllSitePages(env.DB) });
}

export async function handleAdminUpdateSiteLayout(request: Request, env: Env): Promise<Response> {
  const admin = await authorizeMasterAdminRequest(request, env);
  if (!admin.ok) return admin.response;
  if (!verifySameOrigin(request, env) || !(await verifyCsrfHeader(request, admin.auth.session.csrf_token_hash))) {
    return errorResponse(403, 'Request verification failed.', 'CSRF_INVALID');
  }

  await ensureDefaultSiteInitialized(env.DB);
  const body = await readJsonBody(request, 128 * 1024);
  if (!body) return errorResponse(400, 'Invalid JSON body.', 'INVALID_JSON');

  const current = await readSiteDocument(env.DB);
  const nextSite: SiteDocument = {
    schemaVersion: 1,
    theme: body.theme && typeof body.theme === 'object' ? { ...current.site.theme, ...(body.theme as object) } : current.site.theme,
    layout: body.layout && typeof body.layout === 'object' ? { ...current.site.layout, ...(body.layout as object) } : current.site.layout,
    ownerProfile: current.site.ownerProfile,
    sharedSections: Array.isArray(body.sharedSections) ? (body.sharedSections as SiteDocument['sharedSections']) : current.site.sharedSections,
  };

  const nowIso = new Date().toISOString();
  await env.DB.prepare(
    `UPDATE site_documents
     SET draft_config_json = ?,
         draft_revision = draft_revision + 1, updated_by_user_id = ?, updated_at = ?
     WHERE id = 'default'`,
  )
    .bind(
      JSON.stringify(nextSite),
      admin.auth.session.user_id,
      nowIso,
    )
    .run();

  const updated = await readSiteDocument(env.DB);
  return jsonResponse({
    site: updated.site,
    siteDraftRevision: updated.draftRevision,
  });
}

export async function handleAdminRedirects(request: Request, env: Env): Promise<Response> {
  const admin = await authorizeMasterAdminRequest(request, env);
  if (!admin.ok) return admin.response;
  if (!verifySameOrigin(request, env) || !(await verifyCsrfHeader(request, admin.auth.session.csrf_token_hash))) {
    return errorResponse(403, 'Request verification failed.', 'CSRF_INVALID');
  }

  const body = await readJsonBody(request, 8192);
  if (!body || typeof body.fromPath !== 'string') {
    return errorResponse(400, 'fromPath is required.', 'INVALID_REDIRECT');
  }

  const fromNorm = normalizePublicSlug(body.fromPath);
  if (!fromNorm || isReservedSiteSlug(fromNorm)) {
    return errorResponse(400, 'Redirect source must be a valid non-reserved route.', 'RESERVED_SLUG');
  }

  if (request.method === 'DELETE') {
    await env.DB.prepare(`DELETE FROM site_redirects WHERE from_path = ?`).bind(fromNorm).run();
    return jsonResponse({ redirects: await loadSiteRedirects(env.DB) });
  }

  const toNorm = typeof body.toPath === 'string' ? normalizePublicSlug(body.toPath) : null;
  if (!toNorm || isReservedSiteSlug(toNorm) || toNorm === fromNorm) {
    return errorResponse(400, 'Redirect destination must be a different valid public route.', 'INVALID_REDIRECT_TARGET');
  }

  const statusCode = body.statusCode === 302 ? 302 : 301;
  const existing = await loadSiteRedirects(env.DB);
  const cycle = detectRedirectCycle([
    ...existing.filter((r) => r.fromPath !== fromNorm),
    { fromPath: fromNorm, toPath: toNorm },
  ]);
  if (cycle) {
    return errorResponse(400, `Redirect loop detected involving "${cycle}".`, 'REDIRECT_CYCLE');
  }

  await env.DB.prepare(
    `INSERT INTO site_redirects (from_path, to_path, status_code, created_by_user_id, created_at)
     VALUES (?, ?, ?, ?, ?)
     ON CONFLICT(from_path) DO UPDATE SET to_path = excluded.to_path, status_code = excluded.status_code`,
  )
    .bind(fromNorm, toNorm, statusCode, admin.auth.session.user_id, new Date().toISOString())
    .run();

  return jsonResponse({ redirects: await loadSiteRedirects(env.DB) });
}

export async function handleAdminUploadSiteMedia(request: Request, env: Env): Promise<Response> {
  const admin = await authorizeMasterAdminRequest(request, env);
  if (!admin.ok) return admin.response;
  if (!verifySameOrigin(request, env) || !(await verifyCsrfHeader(request, admin.auth.session.csrf_token_hash))) {
    return errorResponse(403, 'Request verification failed.', 'CSRF_INVALID');
  }

  const body = await readJsonBody(request, 1024 * 1024);
  if (!body || typeof body.dataUri !== 'string') {
    return errorResponse(400, 'Image payload is required.', 'INVALID_MEDIA_PAYLOAD');
  }

  const stored = await storeSiteMediaAsset({
    db: env.DB,
    name: typeof body.name === 'string' ? body.name : 'Uploaded image',
    filename: typeof body.filename === 'string' ? body.filename : 'image.png',
    dataUri: body.dataUri,
    altDefault: typeof body.altDefault === 'string' ? body.altDefault : '',
    decorative: Boolean(body.decorative),
    actorUserId: admin.auth.session.user_id,
  });

  if (!stored.ok) {
    return errorResponse(400, stored.error, 'INVALID_MEDIA_FILE');
  }

  return jsonResponse({ asset: stored.asset, media: await loadSiteMediaList(env.DB) }, { status: 201 });
}

export async function handleAdminDeleteSiteMedia(request: Request, env: Env, mediaId: string): Promise<Response> {
  const admin = await authorizeMasterAdminRequest(request, env);
  if (!admin.ok) return admin.response;
  if (!verifySameOrigin(request, env) || !(await verifyCsrfHeader(request, admin.auth.session.csrf_token_hash))) {
    return errorResponse(403, 'Request verification failed.', 'CSRF_INVALID');
  }

  const [{ site }, pages] = await Promise.all([readSiteDocument(env.DB), loadAllSitePages(env.DB)]);
  const referenced = collectReferencedMediaIds(
    site,
    pages.map((p) => ({ doc: p.draftDoc })),
  );

  if (referenced.has(mediaId)) {
    return errorResponse(
      409,
      'This image is still referenced by one or more pages or site layout settings. Remove references before deleting.',
      'MEDIA_IN_USE',
    );
  }

  // Retained release archives remain recoverable, including prior live imagery.
  const retained = await env.DB.prepare(`SELECT bundle_snapshot_json FROM site_releases`).all<{ bundle_snapshot_json: string }>();
  if (retained.results.some(r => {
    const bundle = JSON.parse(r.bundle_snapshot_json) as { mediaFiles?: Array<{ asset: { id: string } }> };
    return bundle.mediaFiles?.some(m => m.asset.id === mediaId);
  })) return errorResponse(409, 'This image belongs to a retained release archive.', 'MEDIA_IN_RELEASE');

  const res = await env.DB.prepare(`DELETE FROM site_media_assets WHERE id = ?`).bind(mediaId).run();
  if ((res.meta?.changes ?? 0) !== 1) {
    return errorResponse(404, 'Media asset not found.', 'MEDIA_NOT_FOUND');
  }

  return jsonResponse({ ok: true, media: await loadSiteMediaList(env.DB) });
}

export async function handleAdminPublishRelease(
  request: Request,
  env: Env,
  fetcher: FetchLike = fetch,
): Promise<Response> {
  const admin = await authorizeMasterAdminRequest(request, env);
  if (!admin.ok) return admin.response;
  if (!verifySameOrigin(request, env) || !(await verifyCsrfHeader(request, admin.auth.session.csrf_token_hash))) {
    return errorResponse(403, 'Request verification failed.', 'CSRF_INVALID');
  }

  const body = await readJsonBody(request, 16 * 1024);
  const result = await publishSiteRelease({
    env,
    actorUserId: admin.auth.session.user_id,
    pageIdsToPublish: Array.isArray(body?.pageIds) ? body!.pageIds.filter((x): x is string => typeof x === 'string') : null,
    idempotencyKey: typeof body?.idempotencyKey === 'string' ? body.idempotencyKey : null,
    expectedParentReleaseId: typeof body?.expectedParentReleaseId === 'string' || body?.expectedParentReleaseId === null
      ? body.expectedParentReleaseId
      : undefined,
    expectedPageDraftRevision: typeof body?.expectedPageDraftRevision === 'number' ? body.expectedPageDraftRevision : undefined,
    appOrigin: resolveOrigin(request, env),
    fetcher,
  });

  if (!result.ok) {
    return jsonResponse(
      { error: result.message, code: result.code, validationIssues: result.validationIssues ?? [] },
      { status: result.httpStatus },
    );
  }

  return jsonResponse({
    ok: true,
    deduplicated: result.deduplicated,
    release: result.release,
    releases: await loadSiteReleases(env.DB),
    pages: result.pages,
  });
}

export async function handleAdminRollbackRelease(
  request: Request,
  env: Env,
  releaseId: string,
  fetcher: FetchLike = fetch,
): Promise<Response> {
  const admin = await authorizeMasterAdminRequest(request, env);
  if (!admin.ok) return admin.response;
  if (!verifySameOrigin(request, env) || !(await verifyCsrfHeader(request, admin.auth.session.csrf_token_hash))) {
    return errorResponse(403, 'Request verification failed.', 'CSRF_INVALID');
  }

  const result = await rollbackSiteRelease({
    env,
    targetReleaseId: releaseId,
    actorUserId: admin.auth.session.user_id,
    appOrigin: resolveOrigin(request, env),
    fetcher,
  });
  if (!result.ok) {
    return errorResponse(result.httpStatus, result.error, 'ROLLBACK_FAILED');
  }

  return jsonResponse({
    ok: true,
    release: result.release,
    releases: await loadSiteReleases(env.DB),
    pages: result.pages,
  });
}

export async function handleAdminActivateRelease(request: Request, env: Env, releaseId: string, fetcher: FetchLike = fetch): Promise<Response> {
  const admin = await authorizeMasterAdminRequest(request, env);
  if (!admin.ok) return admin.response;
  if (!verifySameOrigin(request, env) || !(await verifyCsrfHeader(request, admin.auth.session.csrf_token_hash))) {
    return errorResponse(403, 'Request verification failed.', 'CSRF_INVALID');
  }
  if (env.SITE_RELEASE_PUBLISHER && await env.DB.prepare('SELECT 1 FROM site_editor_publication WHERE release_id=?').bind(releaseId).first()) {
    return errorResponse(409, 'Resume Publish from the editor rather than manually activating this release.', 'EDITOR_PUBLISH_IN_PROGRESS');
  }
  const result = await activatePreparedSiteRelease({ env, releaseId, actorUserId: admin.auth.session.user_id, fetcher });
  if (!result.ok) return errorResponse(result.httpStatus, result.error, 'ACTIVATION_NOT_VERIFIED');
  return jsonResponse({ ok: true, pending: result.pending ?? false, release: result.release, releases: await loadSiteReleases(env.DB) }, { status: result.pending ? 202 : 200 });
}

export async function handleAdminEditorPublisherStatus(request: Request, env: Env, fetcher: FetchLike = fetch): Promise<Response> {
  const admin = await authorizeMasterAdminRequest(request, env);
  if (!admin.ok) return admin.response;
  const ready = await checkEditorPublisher(env, fetcher).catch(() => false);
  return jsonResponse({ ready }, { status: ready ? 200 : 503 });
}

export async function handleAdminEditorPublishStep(request: Request, env: Env, releaseId: string, fetcher: FetchLike = fetch,
  ctx?: { waitUntil(promise: Promise<unknown>): void }): Promise<Response> {
  const admin = await authorizeMasterAdminRequest(request, env);
  if (!admin.ok) return admin.response;
  if (!verifySameOrigin(request, env) || !(await verifyCsrfHeader(request, admin.auth.session.csrf_token_hash))) {
    return errorResponse(403, 'Request verification failed.', 'CSRF_INVALID');
  }
  const step = runEditorPublishStep(env, releaseId, admin.auth.session.user_id, fetcher);
  ctx?.waitUntil(step.catch(() => undefined));
  const result = await step;
  if (!result.ok) return errorResponse(result.status, result.message, 'EDITOR_PUBLISH_PAUSED');
  return jsonResponse(result, { status: result.pending ? 202 : 200 });
}

export async function handleAdminExportSiteArchive(request: Request, env: Env): Promise<Response> {
  const admin = await authorizeMasterAdminRequest(request, env);
  if (!admin.ok) return admin.response;

  const url = new URL(request.url);
  const releaseId = url.searchParams.get('releaseId');
  if (releaseId) {
    const row = await env.DB.prepare(`SELECT bundle_snapshot_json FROM site_releases WHERE id = ?`).bind(releaseId).first<{ bundle_snapshot_json: string | null }>();
    if (!row?.bundle_snapshot_json) return errorResponse(404, 'Release archive not found.', 'RELEASE_NOT_FOUND');
    return new Response(row.bundle_snapshot_json, {
      status: 200,
      headers: {
        'Content-Type': 'application/json; charset=utf-8',
        'Content-Disposition': `attachment; filename="intendant-site-${releaseId}.json"`,
        'Cache-Control': 'no-store',
      },
    });
  }

  const [siteState, pages, redirects, media] = await Promise.all([
    readSiteDocument(env.DB),
    loadAllSitePages(env.DB),
    loadSiteRedirects(env.DB),
    loadSiteMediaList(env.DB),
  ]);

  const archive = {
    schemaVersion: 1,
    exportedAt: new Date().toISOString(),
    site: siteState.site,
    pages: pages.map((p) => ({
      id: p.id,
      slug: p.slug,
      status: p.status,
      systemKey: p.systemKey,
      doc: p.draftDoc,
    })),
    redirects,
    media,
  };

  return new Response(JSON.stringify(archive, null, 2), {
    status: 200,
    headers: {
      'Content-Type': 'application/json; charset=utf-8',
      'Content-Disposition': 'attachment; filename="intendant-site-backup.json"',
      'Cache-Control': 'no-store',
    },
  });
}

export async function handleAdminImportSiteArchive(request: Request, env: Env): Promise<Response> {
  const admin = await authorizeMasterAdminRequest(request, env);
  if (!admin.ok) return admin.response;
  if (!verifySameOrigin(request, env) || !(await verifyCsrfHeader(request, admin.auth.session.csrf_token_hash))) {
    return errorResponse(403, 'Request verification failed.', 'CSRF_INVALID');
  }

  const body = await readJsonBody(request, 512 * 1024);
  if (!body || !body.site || !Array.isArray(body.pages)) {
    return errorResponse(400, 'Archive must include valid site and pages objects.', 'INVALID_ARCHIVE');
  }

  const nowIso = new Date().toISOString();
  const importedSite = body.site as SiteDocument;
  await env.DB.prepare(
    `UPDATE site_documents
     SET draft_config_json = ?,
         draft_revision = draft_revision + 1, updated_by_user_id = ?, updated_at = ?
     WHERE id = 'default'`,
  )
    .bind(
      JSON.stringify(importedSite),
      admin.auth.session.user_id,
      nowIso,
    )
    .run();

  for (const item of body.pages as Array<{ id: string; slug: string; systemKey?: string | null; doc: PageDocument }>) {
    if (!item || typeof item.slug !== 'string' || !item.doc) continue;
    const normalized = normalizePublicSlug(item.slug);
    if (!normalized) continue;
    const id = typeof item.id === 'string' && item.id.length <= 64 ? item.id : `pg_${crypto.randomUUID().slice(0, 14)}`;
    const docJson = JSON.stringify(item.doc);
    await env.DB.prepare(
      `INSERT INTO site_pages (
         id, slug, title, status, is_system, system_key, draft_doc_json,
         draft_revision, published_revision_id, last_editor_user_id, created_at, updated_at
       ) VALUES (?, ?, ?, 'draft', ?, ?, ?, 1, NULL, ?, ?, ?)
       ON CONFLICT(id) DO UPDATE SET
         title = excluded.title,
         draft_doc_json = excluded.draft_doc_json,
         draft_revision = site_pages.draft_revision + 1,
         last_editor_user_id = excluded.last_editor_user_id,
         updated_at = excluded.updated_at`,
    )
      .bind(
        id,
        normalized,
        item.doc.title ?? 'Imported page',
        item.systemKey ? 1 : 0,
        item.systemKey ?? null,
        docJson,
        admin.auth.session.user_id,
        nowIso,
        nowIso,
      )
      .run();
  }

  return jsonResponse({
    ok: true,
    pages: await loadAllSitePages(env.DB),
    site: (await readSiteDocument(env.DB)).site,
  });
}
