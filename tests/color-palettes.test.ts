// @vitest-environment node
import { URL } from 'node:url';
import { readFile } from 'node:fs/promises';
import { Miniflare } from 'miniflare';
import { expect, it } from 'vitest';
import { parsePalette } from '../shared/color-palettes';
import { createColorPalette, deleteColorPalette, listColorPalettes, updateColorPalette } from '../worker/lib/color-palettes';

const colors = { background: '#112233', foreground: '#FFEEDD', accent: '#2299AA', gradientEnd: '#000000' };
it('normalizes color input and rejects non-hex paint and blank labels', () => {
  expect(parsePalette({ name: '  Night  ', colors })).toEqual({ name: 'Night',
    colors: { ...colors, foreground: '#ffeedd', accent: '#2299aa' } });
  expect(parsePalette({ name: '', colors })).toBeNull();
  expect(parsePalette({ name: 'Night', colors: { ...colors, gradientEnd: 'url(https://example.com)' } })).toBeNull();
});

it('paginates beyond a single page, isolates servers, and rejects stale updates and deletions', async () => {
  const mf = new Miniflare({ modules: true, script: 'export default { fetch() { return new Response() } }', d1Databases: { DB: 'palettes' } });
  try {
    const db = await mf.getD1Database('DB') as unknown as D1Database;
    for (const filename of ['0001_initial.sql', '0015_guild_color_palettes.sql']) {
      const sql = await readFile(new URL('../migrations/' + filename, import.meta.url), 'utf8');
      for (const statement of sql.replace(/^--.*$/gm, '').split(';').filter(s => s.trim())) await db.prepare(statement).run();
    }
    for (const id of ['a', 'b']) await db.prepare('INSERT INTO guilds (id,name,created_at,updated_at) VALUES (?,?,?,?)')
      .bind(id, id, '2000-01-01', '2000-01-01').run();
    const draft = { name: 'Night', colors };
    const created = await createColorPalette(db, 'a', 'owner', draft);
    for (let i = 0; i < 27; i++) await createColorPalette(db, 'a', 'owner', { ...draft, name: 'Palette ' + i });
    expect(await listColorPalettes(db, 'b', '')).toEqual({ palettes: [], next: null });
    const first = await listColorPalettes(db, 'a', '');
    expect(first.palettes).toHaveLength(24);
    const last = await listColorPalettes(db, 'a', first.next!);
    expect(last.next).toBeNull();
    expect(new Set([...first.palettes, ...last.palettes].map(item => item.id)).size).toBe(28);
    expect(await updateColorPalette(db, 'b', 'different-owner', created.id, 1, draft)).toBeNull();
    expect(await deleteColorPalette(db, 'b', created.id, 1)).toBe(false);
    expect(await updateColorPalette(db, 'a', 'owner', created.id, 1, { ...draft, name: 'Renamed' })).toMatchObject({ version: 2, name: 'Renamed' });
    expect(await updateColorPalette(db, 'a', 'owner', created.id, 1, draft)).toBeNull();
    expect(await deleteColorPalette(db, 'a', created.id, 1)).toBe(false);
    expect(await deleteColorPalette(db, 'a', created.id, 2)).toBe(true);
  } finally { await mf.dispose(); }
});