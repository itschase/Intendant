import type { GuildPalette, PaletteDraft, PalettePage } from '../../shared/color-palettes';
interface Row { id: string; name: string; colors_json: string; version: number }

export async function listColorPalettes(db: D1Database, guildId: string, after: string): Promise<PalettePage> {
  const { results } = await db.prepare(`SELECT id, name, colors_json, version FROM guild_color_palettes
    WHERE guild_id = ? AND id > ? ORDER BY id LIMIT 25`).bind(guildId, after).all<Row>();
  const palettes: GuildPalette[] = results.slice(0, 24).map(row =>
    ({ id: row.id, name: row.name, colors: JSON.parse(row.colors_json), version: row.version }));
  return { palettes, next: results.length > 24 ? palettes[23].id : null };
}

export async function createColorPalette(db: D1Database, guildId: string, actor: string, draft: PaletteDraft): Promise<GuildPalette> {
  const id = crypto.randomUUID();
  await db.prepare(`INSERT INTO guild_color_palettes (guild_id, id, name, colors_json, updated_by_user_id)
    VALUES (?, ?, ?, ?, ?)`).bind(guildId, id, draft.name, JSON.stringify(draft.colors), actor).run();
  return { ...draft, id, version: 1 };
}

export async function updateColorPalette(db: D1Database, guildId: string, actor: string,
  id: string, version: number, draft: PaletteDraft): Promise<GuildPalette | null> {
  const { meta } = await db.prepare(`UPDATE guild_color_palettes SET name=?, colors_json=?, updated_by_user_id=?, version=version+1
    WHERE guild_id=? AND id=? AND version=?`).bind(draft.name, JSON.stringify(draft.colors), actor, guildId, id, version).run();
  return meta.changes === 1 ? { ...draft, id, version: version + 1 } : null;
}

export async function deleteColorPalette(db: D1Database, guildId: string, id: string, version: number): Promise<boolean> {
  const { meta } = await db.prepare('DELETE FROM guild_color_palettes WHERE guild_id=? AND id=? AND version=?')
    .bind(guildId, id, version).run();
  return meta.changes === 1;
}