export const maxStudioCollections = 8;
export const maxStudioCollectionTemplates = 50;
export const maxStudioCollectionName = 40;

export interface StudioTemplateCollection {
  id: string;
  name: string;
  templateIds: string[];
}

export type StudioCollectionStorage = {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  removeItem(key: string): void;
};

const safeCollectionId = /^[a-f0-9-]{36}$/;
const safeTemplateId = /^[A-Za-z0-9_:-]{1,128}$/;

export function studioCollectionsKey(accountId: string | undefined, guildId: string | undefined, fixture: boolean) {
  if (!accountId || !guildId || accountId.length > 80 || guildId.length > 80) return null;
  return ['intendant:studio-collections:v1', fixture ? 'fixture' : 'live', encodeURIComponent(accountId), encodeURIComponent(guildId)].join(':');
}

export function studioCollectionName(value: string) {
  return value.trim().replace(/\s+/g, ' ');
}

export function matchesStudioCollectionName(left: string, right: string) {
  return left.normalize('NFKC').toLowerCase() === right.normalize('NFKC').toLowerCase();
}

export function readStudioCollections(storage: StudioCollectionStorage, key: string | null): StudioTemplateCollection[] {
  try {
    const stored = key && storage.getItem(key);
    if (!stored || stored.length > 100_000) return [];
    const raw: unknown = JSON.parse(stored);
    if (!Array.isArray(raw)) return [];
    const result: StudioTemplateCollection[] = [];
    for (const item of raw.slice(0, maxStudioCollections)) {
      if (!item || typeof item !== 'object') continue;
      const { id, name, templateIds } = item as Record<string, unknown>;
      if (typeof id !== 'string' || !safeCollectionId.test(id) || typeof name !== 'string' || !Array.isArray(templateIds)) continue;
      const title = studioCollectionName(name);
      if (!title || title.length > maxStudioCollectionName || result.some(row => row.id === id || matchesStudioCollectionName(row.name, title))) continue;
      result.push({
        id, name: title,
        templateIds: [...new Set(templateIds.filter((entry): entry is string => typeof entry === 'string' && safeTemplateId.test(entry)))]
          .slice(0, maxStudioCollectionTemplates),
      });
    }
    return result;
  } catch {
    return [];
  }
}

export function writeStudioCollections(storage: StudioCollectionStorage, key: string | null, collections: readonly StudioTemplateCollection[]) {
  if (!key) return false;
  try {
    if (collections.length) storage.setItem(key, JSON.stringify(collections));
    else storage.removeItem(key);
    return true;
  } catch {
    return false;
  }
}

export function isStudioCollectionTemplateId(id: string) {
  return safeTemplateId.test(id);
}
