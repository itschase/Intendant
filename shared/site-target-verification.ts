import type { SiteReleaseManifest } from './site-pages';

export interface StaticProbe {
  path: string;
  kind: 'body' | 'redirect';
  status: number[];
  artifact?: string;
  contentType?: string;
  location?: string;
  immutable?: boolean;
}

export function staticVerificationPlan(files: Map<string, Uint8Array>, manifest: SiteReleaseManifest): StaticProbe[] {
  const probes: StaticProbe[] = [];
  const routeFiles = new Set(manifest.routes.map(route => route.filePath));
  for (const route of manifest.routes) {
    if (route.filePath === '404.html') {
      probes.push({ path: '/__intendant_unmatched_release_probe__', kind: 'body', status: [404], artifact: route.filePath, contentType: 'text/html' });
      continue;
    }
    const path = route.slug === '/' ? '/' : `${route.slug}/`;
    probes.push({ path, kind: 'body', status: [200], artifact: route.filePath, contentType: 'text/html' });
    probes.push({ path: `/${route.filePath}`, kind: 'redirect', status: [301, 308], location: path });
  }
  for (const path of files.keys()) {
    // Provider instructions are package inputs, not ordinary HTTP resources.
    if (path === '_headers' || path === '_redirects' || routeFiles.has(path)) continue;
    const asset = manifest.assets.find(item => item.publicPath === `/${path}`);
    const contentType = asset?.contentType ?? (path.endsWith('.css') ? 'text/css' : path.endsWith('.json') ? 'application/json' : path.endsWith('.xml') ? 'application/xml' : 'text/plain');
    probes.push({ path: `/${path}`, kind: 'body', status: [200], artifact: path, contentType, immutable: path.startsWith('assets/') });
  }
  for (const redirect of manifest.redirects) probes.push({ path: redirect.fromPath, kind: 'redirect', status: [redirect.statusCode], location: redirect.toPath });
  return probes;
}

export async function verifyStaticTarget(params: {
  origin: string; files: Map<string, Uint8Array>; manifest: SiteReleaseManifest;
  fetcher?: typeof fetch;
  range?: { start: number; count: number };
}): Promise<{ origin: string; revisionTag: string; contentHash: string; probes: number; verifiedAt: string; next: number; total: number }> {
  const origin = new URL(params.origin);
  if (origin.protocol !== 'https:' || origin.origin !== params.origin || origin.username || origin.password) throw new Error('Verification requires an exact HTTPS origin.');
  const probes = staticVerificationPlan(params.files, params.manifest);
  const start = params.range?.start ?? 0;
  const end = Math.min(probes.length, start + (params.range?.count ?? probes.length));
  if (!Number.isSafeInteger(start) || start < 0 || start > probes.length || end < start) throw new Error('Invalid verification range.');
  for (const probe of probes.slice(start, end)) {
    const url = new URL(probe.path, origin);
    const response = await (params.fetcher ?? fetch)(url.href, { redirect: 'manual', cache: 'no-store', signal: AbortSignal.timeout(8000) });
    if (response.url && new URL(response.url).origin !== origin.origin) throw new Error('Static verification escaped the configured origin.');
    if (response.redirected || !probe.status.includes(response.status)) throw new Error(`Unexpected HTTP ${response.status} at ${probe.path}.`);
    if (probe.kind === 'redirect') {
      const location = response.headers.get('location');
      const resolved = location ? new URL(location, url) : null;
      const expected = new URL(probe.location!, origin);
      if (!resolved || resolved.origin !== origin.origin || resolved.href !== expected.href) throw new Error(`Unsafe or incorrect redirect at ${probe.path}.`);
      continue;
    }
    const contentType = response.headers.get('content-type')?.split(';')[0].trim().toLowerCase();
    if (contentType !== probe.contentType && !(probe.contentType === 'application/xml' && contentType === 'text/xml')) throw new Error(`Unexpected response type at ${probe.path}.`);
    if (response.headers.get('x-content-type-options')?.toLowerCase() !== 'nosniff') throw new Error(`Missing nosniff header at ${probe.path}.`);
    if (probe.immutable) {
      const cache = response.headers.get('cache-control') ?? '';
      if (!/\bimmutable\b/i.test(cache) || !/\bmax-age=31536000\b/i.test(cache) || /\bmax-age=0\b/i.test(cache)) throw new Error(`Incorrect immutable asset caching at ${probe.path}.`);
    }
    const expected = params.files.get(probe.artifact!)!;
    const mismatch = (detail: string) => probe.artifact === 'release-manifest.json'
      ? 'This host is not serving the prepared release. Deploy the matching package to both static hosts before activation.'
      : detail;
    const reader = response.body?.getReader();
    if (!reader) throw new Error(`Missing response body at ${probe.path}.`);
    const chunks: Uint8Array[] = []; let size = 0;
    while (true) {
      const part = await reader.read(); if (part.done) break;
      size += part.value.length;
      if (size > expected.length) { await reader.cancel(); throw new Error(mismatch(`Oversized response at ${probe.path}.`)); }
      chunks.push(part.value);
    }
    const actual = new Uint8Array(size); let offset = 0;
    for (const chunk of chunks) { actual.set(chunk, offset); offset += chunk.length; }
    if (size !== expected.length) throw new Error(mismatch(`Artifact size mismatch at ${probe.path}.`));
    const hash = async (bytes: Uint8Array) => new Uint8Array(await crypto.subtle.digest('SHA-256', new Uint8Array(bytes).buffer));
    const [a, b] = await Promise.all([hash(actual), hash(expected)]);
    if (!a.every((value, index) => value === b[index])) throw new Error(mismatch(`Artifact digest mismatch at ${probe.path}.`));
  }
  return { origin: origin.origin, revisionTag: params.manifest.revisionTag, contentHash: params.manifest.contentHash, probes: end - start, verifiedAt: new Date().toISOString(), next: end, total: probes.length };
}
