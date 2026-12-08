const maxFavorites = 12;
const validId = (value: unknown): value is string => typeof value === 'string' && /^\d{17,20}$/.test(value);

export function favoriteServerKey(accountId: string | undefined, fixture: boolean) {
  return validId(accountId) ? 'intendant:favorite-servers:v1:' + (fixture ? 'fixture:' : 'live:') + accountId : null;
}

export function readFavoriteServers(key: string | null): string[] {
  if (!key) return [];
  try {
    const raw = localStorage.getItem(key);
    if (!raw || raw.length > 512) return [];
    const data: unknown = JSON.parse(raw);
    return Array.isArray(data) ? [...new Set(data.filter(validId))].slice(0, maxFavorites) : [];
  } catch { return []; }
}

export function toggleFavoriteServer(key: string, id: string): string[] | 'full' | null {
  if (!validId(id)) return null;
  const saved = readFavoriteServers(key);
  if (!saved.includes(id) && saved.length >= maxFavorites) return 'full';
  const next = saved.includes(id) ? saved.filter(value => value !== id) : [...saved, id];
  try {
    if (next.length) localStorage.setItem(key, JSON.stringify(next));
    else localStorage.removeItem(key);
    return next;
  } catch { return null; }
}
