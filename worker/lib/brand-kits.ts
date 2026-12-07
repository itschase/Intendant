import type { BrandKitInput, BrandKitRevision, BrandOverrides, BrandPlacement, BrandSurface } from '../../shared/brand-kits';

const MAX_KITS = 20;
const MAX_PLACEMENTS = 60;
interface RevisionRow { kit_id: string; version: number; draft_json: string; created_at: string }
interface PlacementRow extends RevisionRow { surface: BrandSurface; target: string; overrides_json: string; generation: number }
export type PlacementKey = Pick<BrandPlacement, 'surface' | 'target' | 'generation'>;

function revision(row: RevisionRow): BrandKitRevision {
  return { ...(JSON.parse(row.draft_json) as BrandKitInput), id: row.kit_id, version: row.version, createdAt: row.created_at };
}

function placement(row: PlacementRow): BrandPlacement {
  return { surface: row.surface, target: row.target, kitId: row.kit_id, version: row.version, generation: row.generation,
    overrides: JSON.parse(row.overrides_json) as BrandOverrides, kit: revision(row) };
}

const placementSelect = `SELECT p.surface, p.target, p.kit_id, p.version, p.overrides_json, p.generation, r.draft_json, r.created_at
  FROM brand_kit_placements p JOIN brand_kit_revisions r
  ON r.guild_id=p.guild_id AND r.kit_id=p.kit_id AND r.version=p.version WHERE p.guild_id=?`;

export async function getBrandWorkspace(db: D1Database, guild: string) {
  const [latest, allPlacements] = await db.batch<RevisionRow | PlacementRow>([
    db.prepare(`SELECT r.kit_id,r.version,r.draft_json,r.created_at FROM brand_kits b JOIN brand_kit_revisions r
      ON r.guild_id=b.guild_id AND r.kit_id=b.id AND r.version=(SELECT MAX(v.version) FROM brand_kit_revisions v WHERE v.guild_id=b.guild_id AND v.kit_id=b.id)
      WHERE b.guild_id=? ORDER BY b.id LIMIT ?`).bind(guild, MAX_KITS),
    db.prepare(placementSelect + ' ORDER BY p.surface,p.target LIMIT ?').bind(guild, MAX_PLACEMENTS),
  ]);
  return { kits: (latest.results as RevisionRow[]).map(revision), placements: (allPlacements.results as PlacementRow[]).map(placement) };
}

export async function getBrandVersions(db: D1Database, guild: string, kitId: string): Promise<BrandKitRevision[]> {
  const rows = await db.prepare(`SELECT kit_id,version,draft_json,created_at FROM brand_kit_revisions
    WHERE guild_id=? AND kit_id=? ORDER BY version DESC LIMIT 30`).bind(guild, kitId).all<RevisionRow>();
  return rows.results.map(revision);
}

export async function getBrandPlacement(db: D1Database, guild: string, surface: BrandSurface, target: string): Promise<BrandPlacement | null> {
  const row = await db.prepare(placementSelect + ' AND p.surface=? AND p.target=?').bind(guild, surface, target).first<PlacementRow>();
  return row ? placement(row) : null;
}

export async function createBrandKit(db: D1Database, guild: string, actor: string, draft: BrandKitInput): Promise<BrandKitRevision | null> {
  const id = crypto.randomUUID();
  const createdAt = new Date().toISOString();
  const [, saved] = await db.batch([
    db.prepare(`INSERT INTO brand_kits (guild_id,id)
      SELECT ?,? WHERE (SELECT COUNT(*) FROM brand_kits WHERE guild_id=?) < ?`).bind(guild, id, guild, MAX_KITS),
    db.prepare(`INSERT INTO brand_kit_revisions (guild_id,kit_id,version,draft_json,created_by,created_at)
      SELECT ?,?,1,?,?,? WHERE EXISTS(SELECT 1 FROM brand_kits WHERE guild_id=? AND id=?)`)
      .bind(guild, id, JSON.stringify(draft), actor, createdAt, guild, id),
  ]);
  return saved.meta.changes === 1 ? { ...draft, id, version: 1, createdAt } : null;
}

export async function saveBrandRevision(db: D1Database, guild: string, actor: string, kitId: string, expected: number, draft: BrandKitInput): Promise<BrandKitRevision | null> {
  const createdAt = new Date().toISOString();
  const saved = await db.prepare(`INSERT INTO brand_kit_revisions (guild_id,kit_id,version,draft_json,created_by,created_at)
    SELECT ?,?,?,?,?,? WHERE ? = (SELECT MAX(version) FROM brand_kit_revisions WHERE guild_id=? AND kit_id=?) AND ? < 30`)
    .bind(guild, kitId, expected + 1, JSON.stringify(draft), actor, createdAt, expected, guild, kitId, expected).run();
  return saved.meta.changes === 1 ? { ...draft, id: kitId, version: expected + 1, createdAt } : null;
}

export async function saveBrandPlacement(db: D1Database, guild: string, key: PlacementKey, kitId: string, version: number, overrides: BrandOverrides) {
  const { surface, target, generation } = key;
  const values = JSON.stringify(overrides);
  if (!generation) {
    const result = await db.prepare(`INSERT INTO brand_kit_placements (guild_id,surface,target,kit_id,version,overrides_json)
      SELECT ?,?,?,?,?,? WHERE (SELECT COUNT(*) FROM brand_kit_placements WHERE guild_id=?) < ?
      AND EXISTS(SELECT 1 FROM brand_kit_revisions WHERE guild_id=? AND kit_id=? AND version=?)
      ON CONFLICT(guild_id,surface,target) DO NOTHING`).bind(guild, surface, target, kitId, version, values, guild, MAX_PLACEMENTS, guild, kitId, version).run();
    return result.meta.changes === 1;
  }
  const result = await db.prepare(`UPDATE brand_kit_placements SET kit_id=?, version=?, overrides_json=?, generation=generation+1
    WHERE guild_id=? AND surface=? AND target=? AND generation=?
    AND EXISTS(SELECT 1 FROM brand_kit_revisions WHERE guild_id=? AND kit_id=? AND version=?)`)
    .bind(kitId, version, values, guild, surface, target, generation, guild, kitId, version).run();
  return result.meta.changes === 1;
}

export async function removeBrandPlacement(db: D1Database, guild: string, key: PlacementKey) {
  const result = await db.prepare('DELETE FROM brand_kit_placements WHERE guild_id=? AND surface=? AND target=? AND generation=?')
    .bind(guild, key.surface, key.target, key.generation).run();
  return result.meta.changes === 1;
}

export async function upgradeBrandPlacements(db: D1Database, guild: string, kitId: string, version: number, keys: PlacementKey[]) {
  const results = await db.batch(keys.map(key => db.prepare(`UPDATE brand_kit_placements SET version=?, generation=generation+1
    WHERE guild_id=? AND surface=? AND target=? AND generation=? AND kit_id=? AND version<?
    AND EXISTS(SELECT 1 FROM brand_kit_revisions WHERE guild_id=? AND kit_id=? AND version=?)`)
    .bind(version, guild, key.surface, key.target, key.generation, kitId, version, guild, kitId, version)));
  return { upgraded: keys.filter((_, i) => results[i].meta.changes === 1), unchanged: keys.filter((_, i) => results[i].meta.changes !== 1) };
}
