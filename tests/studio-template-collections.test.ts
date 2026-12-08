import { expect, it } from 'vitest';
import { maxStudioCollections, maxStudioCollectionTemplates, readStudioCollections, studioCollectionsKey } from '../src/lib/studio-template-collections';

it('separates collection scope and sanitizes bounded metadata from browser storage', () => {
  const data = new Map<string, string>();
  const storage = { getItem: (key: string) => data.get(key) ?? null, setItem: (key: string, value: string) => { data.set(key, value); }, removeItem: (key: string) => { data.delete(key); } };
  const live = studioCollectionsKey('owner:a', 'guild:one', false)!;
  const fixture = studioCollectionsKey('owner:a', 'guild:one', true)!;
  const otherGuild = studioCollectionsKey('owner:a', 'guild:two', false)!;
  const otherAccount = studioCollectionsKey('owner', 'a:guild:one', false)!;
  expect(new Set([live, fixture, otherGuild, otherAccount]).size).toBe(4);
  expect(studioCollectionsKey(undefined, 'guild:one', false)).toBeNull();
  const id = 'e0b5d30a-493c-47cb-9576-dd178467a80d';
  storage.setItem(live, JSON.stringify([
    { id, name: ' alpha   launch ', templateIds: [...Array.from({ length: 60 }, (_, i) => 'template_' + i), null] },
    { id: 'e0b5d30a-493c-47cb-9576-dd178467a80e', name: 'ALPHA LAUNCH', templateIds: [] },
    ...Array.from({ length: 10 }, (_, i) => ({ id: '00000000-0000-0000-0000-00000000000' + i, name: 'group ' + i, templateIds: ['valid', 'valid', 'invalid name'] })),
  ]));
  const rows = readStudioCollections(storage, live);
  expect(rows.length).toBeLessThanOrEqual(maxStudioCollections);
  expect(rows[0]).toMatchObject({ id, name: 'alpha launch' });
  expect(rows[0].templateIds).toHaveLength(maxStudioCollectionTemplates);
  expect(rows[1].templateIds).toEqual(['valid']);
  expect(readStudioCollections(storage, fixture)).toEqual([]);
  expect(readStudioCollections(storage, otherGuild)).toEqual([]);
  expect(readStudioCollections(storage, otherAccount)).toEqual([]);
  storage.setItem(live, 'not valid JSON');
  expect(readStudioCollections(storage, live)).toEqual([]);
});
