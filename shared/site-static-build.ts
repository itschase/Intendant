import {
  collectReferencedMediaIds,
  createStarterPageDocument,
  detectRedirectCycle,
  normalizePublicSlug,
  isReservedSiteSlug,
  type PageDocument,
  type SiteDocument,
  type SiteMediaAsset,
  type SitePageRecord,
  type SiteRedirectRecord,
  type SiteReleaseManifest,
} from './site-pages';
import { buildStaticSiteStylesheet, escapeHtml, renderStaticPageHtml } from './site-page-renderer';
import { assertPublicSiteDocument, publicPageDocument } from './site-document-safety';

export interface StaticMediaBinary {
  asset: SiteMediaAsset;
  bytes: Uint8Array;
}

export interface StaticBuildInput {
  site: SiteDocument;
  pages: Array<{
    id: string;
    slug: string;
    status: SitePageRecord['status'];
    systemKey: SitePageRecord['systemKey'];
    draftRevision: number;
    publishedRevisionNumber: number | null;
    doc: PageDocument;
  }>;
  redirects: SiteRedirectRecord[];
  media: StaticMediaBinary[];
  revisionTag: string;
  createdAt: string;
  liveAppOrigin?: string | null;
  primaryOrigin?: string | null;
  fallbackOrigin?: string | null;
}

export interface StaticBuildOutput {
  files: Map<string, Uint8Array>;
  manifest: SiteReleaseManifest;
  bundleJson: string;
}

async function sha256HexBytes(data: Uint8Array): Promise<string> {
  const copy = new Uint8Array(data.byteLength);
  copy.set(data);
  const digest = await crypto.subtle.digest('SHA-256', copy.buffer);
  return Array.from(new Uint8Array(digest), (b) => b.toString(16).padStart(2, '0')).join('');
}

function encodeUtf8(str: string): Uint8Array {
  return new TextEncoder().encode(str);
}

function extFromContentType(ct: SiteMediaAsset['contentType']): string {
  switch (ct) {
    case 'image/png': return 'png';
    case 'image/jpeg': return 'jpg';
    case 'image/gif': return 'gif';
    case 'image/webp': return 'webp';
  }
}

export function routeSlugToStaticFilePath(slug: string): string {
  if (normalizePublicSlug(slug) !== slug || isReservedSiteSlug(slug)) throw new Error('Invalid public artifact route.');
  if (slug === '/') return 'index.html';
  const clean = slug.replace(/^\/+/, '').replace(/\/+$/, '');
  return `${clean}/index.html`;
}

export async function buildStaticSiteArtifacts(input: StaticBuildInput): Promise<StaticBuildOutput> {
  assertPublicSiteDocument(input.site);
  input = { ...input, pages: input.pages.map(page => ({ ...page, doc: publicPageDocument(page.doc) })) };
  for (const redirect of input.redirects) {
    if (normalizePublicSlug(redirect.fromPath) !== redirect.fromPath || isReservedSiteSlug(redirect.fromPath) ||
      normalizePublicSlug(redirect.toPath) !== redirect.toPath || isReservedSiteSlug(redirect.toPath) ||
      (redirect.statusCode !== 301 && redirect.statusCode !== 302)) throw new Error('Invalid public redirect.');
  }
  const seen = new Set<string>();
  for (const page of input.pages) {
    routeSlugToStaticFilePath(page.slug);
    if (seen.has(page.slug)) throw new Error(`Duplicate route: ${page.slug}`);
    seen.add(page.slug);
  }
  const cycle = detectRedirectCycle(input.redirects);
  if (cycle) {
    throw new Error(`Redirect loop detected starting at "${cycle}".`);
  }

  const publishedPages = input.pages
    .filter((p) => p.status === 'published' && p.systemKey !== 'not_found')
    .sort((a, b) => a.slug.localeCompare(b.slug));

  const notFoundPage = input.pages.find((p) => p.systemKey === 'not_found') ?? {
    id: 'sys-not-found',
    slug: '/404',
    status: 'published' as const,
    systemKey: 'not_found' as const,
    draftRevision: 1,
    publishedRevisionNumber: 1,
    doc: createStarterPageDocument('not_found', '/404'),
  };

  const referencedIds = collectReferencedMediaIds(
    input.site,
    [...publishedPages, notFoundPage].map((p) => ({ doc: p.doc })),
  );

  const files = new Map<string, Uint8Array>();

  // 1. Deterministic shared stylesheet
  const cssText = buildStaticSiteStylesheet(input.site.theme);
  const cssBytes = encodeUtf8(cssText);
  const cssHash = (await sha256HexBytes(cssBytes)).slice(0, 12);
  const cssFilePath = `assets/site.${cssHash}.css`;
  files.set(cssFilePath, cssBytes);

  // 2. Copy referenced media binaries strictly without unused/draft assets or hotlinking
  const mediaPublicMap = new Map<string, string>();
  const manifestAssets: SiteReleaseManifest['assets'] = [];
  const sortedMedia = [...input.media]
    .filter((m) => referencedIds.has(m.asset.id))
    .sort((a, b) => a.asset.id.localeCompare(b.asset.id));
  for (const id of referencedIds) {
    if (!sortedMedia.some(m => m.asset.id === id)) throw new Error(`Missing local image bytes for ${id}.`);
  }

  for (const item of sortedMedia) {
    if (!/^[A-Za-z0-9_-]{1,100}$/.test(item.asset.id)) throw new Error('Invalid media identifier.');
    const hash = await sha256HexBytes(item.bytes);
    const ext = extFromContentType(item.asset.contentType);
    const publicPath = `assets/media/${item.asset.id}-${hash.slice(0, 10)}.${ext}`;
    files.set(publicPath, item.bytes);
    mediaPublicMap.set(item.asset.id, `/${publicPath}`);
    manifestAssets.push({
      id: item.asset.id,
      publicPath: `/${publicPath}`,
      contentType: item.asset.contentType,
      byteSize: item.bytes.byteLength,
      sha256: hash,
    });
  }

  const resolveMediaUrl = (assetId: string) => mediaPublicMap.get(assetId) ?? null;

  // 3. Render every published route HTML
  const manifestRoutes: SiteReleaseManifest['routes'] = [];
  for (const page of publishedPages) {
    const html = renderStaticPageHtml({
      site: input.site,
      page: { slug: page.slug, doc: page.doc },
      resolveMediaUrl,
      cssHref: `/${cssFilePath}`,
      liveAppOrigin: input.liveAppOrigin,
      canonOrigin: input.primaryOrigin,
    });
    const htmlBytes = encodeUtf8(html);
    const filePath = routeSlugToStaticFilePath(page.slug);
    files.set(filePath, htmlBytes);
    manifestRoutes.push({
      slug: page.slug,
      filePath,
      title: page.doc.title,
      pageId: page.id,
      revisionNumber: page.publishedRevisionNumber ?? page.draftRevision,
      noindex: Boolean(page.doc.noindex),
      sha256: await sha256HexBytes(htmlBytes),
    });
  }

  // 4. Render 404.html
  const notFoundHtml = renderStaticPageHtml({
    site: input.site,
    page: { slug: '/404', doc: { ...notFoundPage.doc, noindex: true } },
    resolveMediaUrl,
    cssHref: `/${cssFilePath}`,
    liveAppOrigin: input.liveAppOrigin,
    canonOrigin: input.primaryOrigin,
  });
  const notFoundBytes = encodeUtf8(notFoundHtml);
  files.set('404.html', notFoundBytes);
  manifestRoutes.push({
    slug: '/404',
    filePath: '404.html',
    title: notFoundPage.doc.title,
    pageId: notFoundPage.id,
    revisionNumber: notFoundPage.publishedRevisionNumber ?? notFoundPage.draftRevision,
    noindex: true,
    sha256: await sha256HexBytes(notFoundBytes),
  });

  // 5. Generate sitemap.xml, robots.txt, and _redirects
  const originBase = (input.primaryOrigin ?? input.fallbackOrigin ?? 'https://intendant.example').replace(/\/+$/, '');
  const indexableRoutes = manifestRoutes.filter((r) => !r.noindex && r.slug !== '/404');
  const sitemapXml = `<?xml version="1.0" encoding="UTF-8"?>
<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">
${indexableRoutes.map((r) => `  <url><loc>${escapeHtml(`${originBase}${r.slug}`)}</loc></url>`).join('\n')}
</urlset>
`;
  files.set('sitemap.xml', encodeUtf8(sitemapXml));

  const robotsTxt = `User-agent: *
Allow: /
Disallow: /app
Disallow: /admin
Disallow: /api
Sitemap: ${originBase}/sitemap.xml
`;
  files.set('robots.txt', encodeUtf8(robotsTxt));

  const redirectsLines = [...input.redirects]
    .sort((a, b) => a.fromPath.localeCompare(b.fromPath))
    .map((r) => `${r.fromPath} ${r.toPath} ${r.statusCode}`);
  files.set('_redirects', encodeUtf8(redirectsLines.join('\n') + (redirectsLines.length ? '\n' : '')));
  // Overlapping Pages header rules combine values. Keep the global rule free
  // of Cache-Control so hashed assets never inherit max-age=0.
  const pageCacheRules = manifestRoutes.flatMap(route => route.slug === '/404' ? [] :
    [...new Set([route.slug, route.slug === '/' ? '/' : `${route.slug}/`])].map(path => `${path}\n  Cache-Control: public, max-age=0, must-revalidate`));
  files.set('_headers', encodeUtf8([
    '/*\n  X-Content-Type-Options: nosniff\n  Referrer-Policy: strict-origin-when-cross-origin',
    '/assets/*\n  Cache-Control: public, max-age=31536000, immutable',
    ...pageCacheRules,
    '/release-manifest.json\n  Cache-Control: no-store',
    '/artifact-integrity.json\n  Cache-Control: no-store',
  ].join('\n') + '\n'));

  // 6. Compute deterministic contentHash across routes + assets
  const digestSeed = JSON.stringify({
    routes: manifestRoutes.map((r) => ({ slug: r.slug, sha256: r.sha256 })),
    assets: manifestAssets.map((a) => ({ publicPath: a.publicPath, sha256: a.sha256 })),
    files: await Promise.all([...files].sort(([a], [b]) => a.localeCompare(b)).map(async ([path, bytes]) => ({ path, sha256: await sha256HexBytes(bytes) }))),
  });
  const contentHash = await sha256HexBytes(encodeUtf8(digestSeed));

  const manifest: SiteReleaseManifest = {
    schemaVersion: 1,
    revisionTag: input.revisionTag,
    contentHash,
    createdAt: input.createdAt,
    routes: manifestRoutes,
    redirects: input.redirects.map((r) => ({ fromPath: r.fromPath, toPath: r.toPath, statusCode: r.statusCode })),
    assets: manifestAssets,
  };

  files.set('release-manifest.json', encodeUtf8(JSON.stringify(manifest, null, 2)));

  // 7. Portable bundle JSON (excludes internal notes, draft pages, secrets, or applicant data)
  const sanitizedPages = [...publishedPages, notFoundPage].map((p) => {
    const cleanDoc: PageDocument = { ...p.doc };
    delete cleanDoc.draftNotes;
    return {
      id: p.id,
      slug: p.slug,
      status: p.status,
      systemKey: p.systemKey,
      revisionNumber: p.publishedRevisionNumber ?? p.draftRevision,
      doc: cleanDoc,
    };
  });

  const bundle = {
    schemaVersion: 1,
    revisionTag: input.revisionTag,
    createdAt: input.createdAt,
    site: input.site,
    pages: sanitizedPages,
    redirects: manifest.redirects,
    manifest,
    liveAppOrigin: input.liveAppOrigin ?? null,
    primaryOrigin: input.primaryOrigin ?? null,
    fallbackOrigin: input.fallbackOrigin ?? null,
    mediaFiles: sortedMedia.map(m => ({
      asset: m.asset,
      base64: btoa(Array.from(m.bytes, b => String.fromCharCode(b)).join('')),
    })),
  };
  const bundleJson = JSON.stringify(bundle, null, 2);
  files.set('site-bundle.json', encodeUtf8(bundleJson));

  // Covers every file, including CSS, redirects and the editable portable bundle.
  const integrity = await Promise.all([...files].sort(([a], [b]) => a.localeCompare(b)).map(async ([path, bytes]) => ({
    path, byteSize: bytes.length, sha256: await sha256HexBytes(bytes),
  })));
  files.set('artifact-integrity.json', encodeUtf8(JSON.stringify({ schemaVersion: 1, revisionTag: input.revisionTag, files: integrity }, null, 2)));

  return { files, manifest, bundleJson };
}
