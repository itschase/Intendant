import type { BrandKitRevision, BrandPlacement, BrandSurface } from '../../shared/brand-kits';

export const brandKitPath = (guildId: string) => '/api/guilds/' + encodeURIComponent(guildId) + '/brand-kits';

export async function brandKitRequest<T>(guildId: string, parms: URLSearchParams = new URLSearchParams(), init: RequestInit = {}): Promise<T> {
  const url = brandKitPath(guildId) + (parms.size ? '?' + parms : '');
  const response = await fetch(url, { credentials: 'same-origin', ...init });
  const value = await response.json().catch(() => null);
  if (!response.ok || !value) throw new Error(value?.error ?? 'Could not load brand kits.');
  return value as T;
}

export type BrandFixtureLibrary = { versions: BrandKitRevision[]; placements: BrandPlacement[] };
export const brandFixtureKey = (guild: string) => 'intendant:fixture:brand-kits:' + guild;

export function readBrandFixture(guild: string): BrandFixtureLibrary {
  try { return JSON.parse(localStorage.getItem(brandFixtureKey(guild)) ?? '{"versions":[],"placements":[]}') as BrandFixtureLibrary; }
  catch { return { versions: [], placements: [] }; }
}

export async function fetchBrandPlacement(guildId: string, surface: BrandSurface, target: string, fixture = false, signal?: AbortSignal): Promise<BrandPlacement | null> {
  if (fixture) return readBrandFixture(guildId).placements.find(p => p.surface === surface && p.target === target) ?? null;
  return (await brandKitRequest<{ placement: BrandPlacement | null }>(guildId, new URLSearchParams({ surface, target }), { signal })).placement;
}
