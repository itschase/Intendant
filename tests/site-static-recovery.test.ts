import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { mkdtempSync, readFileSync, writeFileSync, rmSync, unlinkSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { afterEach, expect, it } from 'vitest';
import { buildStaticSiteArtifacts } from '../shared/site-static-build';
import { createStarterPageDocument, defaultSiteDocument } from '../shared/site-pages';
import { defaultOwnerPublicProfile } from '../shared/site-access';

const dirs: string[] = [];
afterEach(() => { for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true }); });

it('exports with native Node, restores and re-exports exact media, theme, routes and redirects without an application runtime', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'intendant-static-')); dirs.push(dir);
  const site = defaultSiteDocument(defaultOwnerPublicProfile());
  site.theme.backgroundHex = '#141414';
  const doc = createStarterPageDocument('blank', '/custom-page');
  doc.title = 'Authored release A'; doc.draftNotes = 'Never ship these private draft notes';
  doc.blocks.push({ id: 'photo', type: 'image', assetId: 'image_one', alt: 'Sample local image', decorative: false,
    aspect: 'auto', focalX: 50, focalY: 50, objectFit: 'contain' });
  const bytes = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+aC1kAAAAASUVORK5CYII=', 'base64');
  const asset = { id: 'image_one', name: 'Local image', filename: 'image.png', contentType: 'image/png' as const, byteSize: bytes.length,
    width: 1, height: 1, sha256: 'source', altDefault: 'Sample', decorative: false, previewUrl: '/api/site/media/image_one', createdAt: '2026-12-10T00:00:00.000Z' };
  const input = { site, pages: [{ id: 'custom', slug: '/custom-page', status: 'published' as const, systemKey: null, draftRevision: 3, publishedRevisionNumber: 3, doc }],
    redirects: [{ fromPath: '/old', toPath: '/custom-page', statusCode: 301 as const, createdByUserId: 'owner', createdAt: '2026-12-10' }],
    media: [{ asset, bytes }], revisionTag: 'release-A', createdAt: '2026-12-10T00:00:00.000Z',
    liveAppOrigin: 'https://app.example', primaryOrigin: 'https://public.example', fallbackOrigin: 'https://fallback.example' };
  const built = await buildStaticSiteArtifacts(input);
  const secondBuild = await buildStaticSiteArtifacts(input);
  expect(secondBuild.bundleJson).toBe(built.bundleJson);
  expect(JSON.stringify([...built.files].map(([path, value]) => [path, [...value]]))).toBe(JSON.stringify([...secondBuild.files].map(([path, value]) => [path, [...value]])));
  expect(built.bundleJson).not.toContain('Never ship');
  const archive = join(dir, 'archive.json'); writeFileSync(archive, built.bundleJson);
  const cli = resolve('scripts/site-release.mjs');
  const run = (...args: string[]) => execFileSync(process.execPath, [cli, ...args], { encoding: 'utf8' });
  const output = join(dir, 'public'); const restored = join(dir, 'restored.json'); const reexport = join(dir, 'reexport');
  expect(run('export', '--input', archive, '--out', output)).toContain('Exported');
  expect(run('verify', '--dir', output)).toContain('Verified');
  expect(readFileSync(join(output, 'custom-page/index.html'), 'utf8')).toContain('Authored release A');
  expect(readFileSync(join(output, 'custom-page/index.html'), 'utf8')).not.toMatch(/<script|\/api\/site\/media/);
  expect(run('restore', '--dir', output, '--out', restored)).toContain('Restored');
  run('export', '--input', restored, '--out', reexport);
  expect(readFileSync(join(reexport, 'release-manifest.json'), 'utf8')).toBe(readFileSync(join(output, 'release-manifest.json'), 'utf8'));
  const mediaPath = built.manifest.assets[0].publicPath.slice(1);
  expect(readFileSync(join(reexport, mediaPath))).toEqual(bytes);
  // An attacker recomputing the unsigned inventory still cannot turn a static
  // archive into a Pages Functions deployment through the publication runner.
  const worker = Buffer.from('export default { fetch() { return new Response("unexpected runtime") } }');
  writeFileSync(join(reexport, '_worker.js'), worker);
  const inventoryPath = join(reexport, 'artifact-integrity.json');
  const inventory = JSON.parse(readFileSync(inventoryPath, 'utf8'));
  inventory.files.push({ path: '_worker.js', byteSize: worker.length, sha256: createHash('sha256').update(worker).digest('hex') });
  writeFileSync(inventoryPath, JSON.stringify(inventory));
  expect(() => run('verify', '--dir', reexport)).toThrow();
  unlinkSync(join(reexport, '_worker.js')); inventory.files.pop();
  writeFileSync(join(reexport, '_worker.bundle'), worker);
  inventory.files.push({ path: '_worker.bundle', byteSize: worker.length, sha256: createHash('sha256').update(worker).digest('hex') });
  writeFileSync(inventoryPath, JSON.stringify(inventory));
  expect(() => run('verify', '--dir', reexport)).toThrow();
  writeFileSync(join(output, '_redirects'), '/old /evil 301\n');
  expect(() => run('verify', '--dir', output)).toThrow();
});

it('rejects artifact traversal and missing local image bytes', async () => {
  const site = defaultSiteDocument(defaultOwnerPublicProfile());
  const doc = createStarterPageDocument('blank', '/safe');
  const input = { site, pages: [{ id: 'bad', slug: '/../private', status: 'published' as const, systemKey: null, draftRevision: 1, publishedRevisionNumber: 1, doc }],
    redirects: [], media: [], revisionTag: 'bad', createdAt: '2026-12-10' };
  await expect(buildStaticSiteArtifacts(input)).rejects.toThrow('Invalid public artifact route');
  input.pages[0].slug = '/safe'; doc.ogImageAssetId = 'missing';
  await expect(buildStaticSiteArtifacts(input)).rejects.toThrow('Missing local image bytes');
});

it('rejects unknown private fields in imported public documents', async () => {
  const site = defaultSiteDocument(defaultOwnerPublicProfile());
  Object.assign(site, { sessionState: { token: 'synthetic-private-value' } });
  await expect(buildStaticSiteArtifacts({ site, pages: [], redirects: [], media: [], revisionTag: 'bad', createdAt: '2026-12-10' })).rejects.toThrow('Unsupported public document field');
});
