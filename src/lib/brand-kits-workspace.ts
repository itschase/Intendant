import { brandFixtureKey, brandKitRequest, readBrandFixture } from './brand-kits-client';
import type { BrandKitInput, BrandKitRevision, BrandOverrides, BrandPlacement, BrandWorkspace } from '../../shared/brand-kits';

type PlacementKey = Pick<BrandPlacement, 'surface' | 'target' | 'generation'>;
export type BrandAction =
  | { action: 'create'; draft: BrandKitInput }
  | { action: 'revise'; draft: BrandKitInput; kitId: string; version: number }
  | { action: 'assign'; target: PlacementKey; kitId: string; version: number; overrides: BrandOverrides }
  | { action: 'remove'; target: PlacementKey }
  | { action: 'upgrade'; kitId: string; version: number; targets: PlacementKey[] };
export type BrandActionResult = { kit?: BrandKitRevision; upgraded?: PlacementKey[]; unchanged?: PlacementKey[] };
export async function loadBrandWorkspace(guild: string, fixture: boolean, signal?: AbortSignal): Promise<BrandWorkspace> {
  if (!fixture) return brandKitRequest(guild, undefined, { signal });
  const { versions, placements } = readBrandFixture(guild);
  return { kits: [...new Map(versions.map(item => [item.id, item])).values()], placements, canEdit: true };
}

export async function loadBrandVersions(guild: string, kit: string, fixture: boolean, signal?: AbortSignal): Promise<BrandKitRevision[]> {
  if (fixture) return readBrandFixture(guild).versions.filter(item => item.id === kit).reverse();
  return (await brandKitRequest<{ versions: BrandKitRevision[] }>(guild, new URLSearchParams({ kit }), { signal })).versions;
}

export async function writeBrandAction(guild: string, fixture: boolean, csrf: string | (() => Promise<string>) | null | undefined,
  action: BrandAction): Promise<BrandActionResult> {
  if (!fixture) return brandKitRequest(guild, undefined, { method: 'POST', headers: {
    'Content-Type': 'application/json', 'X-CSRF-Token': typeof csrf === 'function' ? await csrf() : csrf ?? '',
  }, body: JSON.stringify(action) });
  const db = readBrandFixture(guild), result: BrandActionResult = {};
  const toIndex = (key: PlacementKey) => db.placements.findIndex(p => p.surface === key.surface && p.target === key.target);
  const kitFor = (id: string, version: number) => db.versions.find(kit => kit.id === id && kit.version === version);
  const fail = () => { throw new Error('That version or placement changed, or the library is full. Reload and try again.'); };
  if (action.action === 'create' || action.action === 'revise') {
    if (action.action === 'create' && db.versions.filter(item => item.version === 1).length >= 20) fail();
    if (action.action === 'revise' && (db.versions.findLast(kit => kit.id === action.kitId)?.version !== action.version || action.version >= 30)) fail();
    const kit = { ...action.draft, id: action.action === 'create' ? crypto.randomUUID() : action.kitId,
      version: action.action === 'create' ? 1 : action.version + 1, createdAt: new Date().toISOString() };
    result.kit = kit;
    db.versions.push(kit);
  } else if (action.action === 'assign' || action.action === 'remove') {
    const i = toIndex(action.target);
    if ((db.placements[i]?.generation ?? 0) !== action.target.generation) fail();
    if (action.action === 'remove') {
      if (i === -1) fail();
      db.placements.splice(i, 1);
    } else {
      const kit = kitFor(action.kitId, action.version);
      if (!kit || (i === -1 && db.placements.length >= 60)) return fail();
      const pin = { ...action.target, generation: action.target.generation + 1, kitId: kit.id,
        version: kit.version, overrides: action.overrides, kit };
      if (i === -1) db.placements.push(pin); else db.placements[i] = pin;
    }
  } else {
    const kit = kitFor(action.kitId, action.version);
    result.upgraded = []; result.unchanged = [];
    for (const key of action.targets) {
      const i = toIndex(key), current = db.placements[i];
      if (kit && current?.kitId === kit.id && current.generation === key.generation && current.version < kit.version) {
        db.placements[i] = { ...current, kit, version: kit.version, generation: current.generation + 1 };
        result.upgraded.push(key);
      } else result.unchanged.push(key);
    }
  }
  localStorage.setItem(brandFixtureKey(guild), JSON.stringify(db));
  return result;
}
