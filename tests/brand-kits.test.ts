import { URL } from 'node:url';
import { readFile } from 'node:fs/promises';
import { Miniflare } from 'miniflare';
import { expect, it } from 'vitest';
import { diffBrandStyle, parseBrandKit, parseBrandOverrides, resolveBrandStyle, type BrandKitInput } from '../shared/brand-kits';
import { createBrandKit, getBrandPlacement, getBrandVersions, getBrandWorkspace, removeBrandPlacement, saveBrandPlacement,
  saveBrandRevision, upgradeBrandPlacements } from '../worker/lib/brand-kits';

const draft: BrandKitInput = { name: '  Intendant  ', colors: { background: '#141414', foreground: '#F7F7F7', accent: '#409EFF' },
  assets: { cover: 'https://images.example/cover.webp', logo: 'https://images.example/logo.webp' }, cta: 'See work', layout: 'stacked' };

it('validates values, isolates mutable copies, and allows overriding or hiding one asset', () => {
  const parsed = parseBrandKit(draft)!;
  expect(parsed.name).toBe('Intendant');
  expect(parsed.colors.foreground).toBe('#f7f7f7');
  expect(parseBrandKit({ ...draft, assets: { avatar: 'javascript:alert(1)' } })).toBeNull();
  expect(parseBrandKit({ ...draft, assets: { avatar: 'https://token@images.example/avatar.webp' } })).toBeNull();
  expect(parseBrandKit({ ...draft, layout: 'none' })).toBeNull();
  expect(parseBrandOverrides({ channelId: '123' })).toBeNull();
  const resolved = resolveBrandStyle(parsed, { cta: '', assets: { cover: null, avatar: 'https://images.example/avatar.webp' } });
  expect(resolved.cta).toBe('');
  expect(resolved.assets).toEqual({ avatar: 'https://images.example/avatar.webp', logo: draft.assets.logo });
  resolved.colors.accent = '#000000';
  expect(parsed.colors.accent).toBe('#409eff');
  expect(diffBrandStyle(parsed, { ...parsed, layout: 'compact', cta: 'Play' })).toEqual(['CTA label', 'Layout']);
});

it('isolates tenants, maintains pinned revisions and upgrades only checked placements with intact overrides', async () => {
  const mf = new Miniflare({ modules: true, script: 'export default { fetch() { return new Response() } }', d1Databases: { DB: 'kits' } });
  try {
    const db = await mf.getD1Database('DB') as unknown as D1Database;
    for (const filename of ['0001_initial.sql', '0026_brand_kits.sql']) {
      const sql = await readFile(new URL('../migrations/' + filename, import.meta.url), 'utf8');
      for (const statement of sql.replace(/^--.*$/gm, '').split(';').filter(s => s.trim())) await db.prepare(statement).run();
    }
    for (const guild of ['a', 'b']) await db.prepare('INSERT INTO guilds (id,name,created_at,updated_at) VALUES (?,?,?,?)')
      .bind(guild, guild, '2000-01-01', '2000-01-01').run();
    const first = (await createBrandKit(db, 'a', 'owner', draft))!;
    const second = (await createBrandKit(db, 'a', 'owner', { ...draft, name: 'Independent kit' }))!;
    const studio = { surface: 'studio', target: 'draft-a', generation: 0 } as const;
    const hub = { surface: 'creator-hub', target: 'main', generation: 0 } as const;
    const directory = { surface: 'directory', target: 'main', generation: 0 } as const;
    const overrides = { cta: 'Studio only', assets: { cover: null }, layout: 'compact' } as const;
    expect(await saveBrandPlacement(db, 'a', studio, first.id, 1, overrides)).toBe(true);
    expect(await saveBrandPlacement(db, 'a', studio, first.id, 1, overrides)).toBe(false);
    expect(await saveBrandPlacement(db, 'b', studio, first.id, 1, overrides)).toBe(false);
    expect(await saveBrandPlacement(db, 'a', hub, first.id, 1, {})).toBe(true);
    expect(await saveBrandPlacement(db, 'a', directory, second.id, 1, {})).toBe(true);
    const originalSentPayload = structuredClone(resolveBrandStyle(first, overrides));
    const edited = { ...draft, cta: 'Changed', colors: { ...draft.colors, accent: '#67e8f9' } };
    const changed = await saveBrandRevision(db, 'a', 'owner', first.id, 1, edited);
    expect(changed).toMatchObject({ id: first.id, version: 2 });
    expect(await saveBrandRevision(db, 'a', 'owner', first.id, 1, draft)).toBeNull();
    expect(await saveBrandRevision(db, 'b', 'owner', first.id, 2, draft)).toBeNull();
    expect((await getBrandWorkspace(db, 'a')).kits).toEqual(expect.arrayContaining([changed, second]));
    expect(await getBrandWorkspace(db, 'b')).toEqual({ kits: [], placements: [] });
    expect(await getBrandVersions(db, 'a', first.id)).toMatchObject([{ version: 2 }, { version: 1 }]);
    expect(await getBrandVersions(db, 'b', first.id)).toEqual([]);
    expect(await getBrandPlacement(db, 'a', 'studio', studio.target)).toMatchObject({ version: 1, kit: first });
    const selected = { ...studio, generation: 1 }, wrongKit = { ...directory, generation: 1 };
    expect(await upgradeBrandPlacements(db, 'b', first.id, 2, [selected])).toEqual({ upgraded: [], unchanged: [selected] });
    expect(await upgradeBrandPlacements(db, 'a', first.id, 2, [selected, wrongKit])).toEqual({ upgraded: [selected], unchanged: [wrongKit] });
    const upgraded = (await getBrandPlacement(db, 'a', 'studio', studio.target))!;
    expect(upgraded).toMatchObject({ version: 2, generation: 2, overrides, kit: changed });
    expect(resolveBrandStyle(upgraded.kit, upgraded.overrides)).toEqual({ ...originalSentPayload, colors: edited.colors });
    expect(originalSentPayload.colors.accent).toBe('#409EFF');
    expect(await getBrandPlacement(db, 'a', 'creator-hub', hub.target)).toMatchObject({ version: 1, kit: first });
    expect(await getBrandPlacement(db, 'a', 'directory', directory.target)).toMatchObject({ version: 1, kit: second });
    expect(await removeBrandPlacement(db, 'a', selected)).toBe(false);
    expect(await removeBrandPlacement(db, 'a', { ...selected, generation: 2 })).toBe(true);
    expect(await getBrandPlacement(db, 'a', 'studio', studio.target)).toBeNull();
  } finally { await mf.dispose(); }
});
