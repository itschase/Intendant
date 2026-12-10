import assert from 'node:assert/strict';
import test from 'node:test';
import {
  bulkSelectableRoleIds,
  filterChannelChoices,
  filterRoleChoices,
  filterThreadsForChannel,
  groupChannelChoices,
  resolveSelectedThreadForChannel,
} from './picker-filters.ts';

test('filterChannelChoices matches channel names, categories, mentions, and Discord URLs', () => {
  const channels = [
    { id: '100000000000000001', name: 'announcements', categoryName: 'Community' },
    { id: '100000000000000002', name: 'updates', categoryName: 'Creators', detail: 'bot cannot send' },
    { id: '100000000000000003', name: 'updates', categoryName: 'Staff' },
  ];

  assert.deepEqual(
    filterChannelChoices(channels, 'creators #updates', false).map((c) => c.id),
    ['100000000000000002'],
  );
  assert.deepEqual(
    filterChannelChoices(channels, '<#100000000000000001>', false).map((c) => c.id),
    ['100000000000000001'],
  );
  assert.deepEqual(
    filterChannelChoices(
      channels,
      'https://discord.com/channels/999000000000000000/100000000000000003/888000000000000001',
      false,
    ).map((c) => c.id),
    ['100000000000000003'],
  );
});

test('groupChannelChoices keeps flat group without categories and preserves sequential flatIndex with categories', () => {
  const flat = groupChannelChoices([
    { id: '1', name: 'general' },
    { id: '2', name: 'events' },
  ]);
  assert.equal(flat.length, 1);
  assert.equal(flat[0].category, null);
  assert.deepEqual(
    flat[0].items.map((item) => item.flatIndex),
    [0, 1],
  );

  const grouped = groupChannelChoices([
    { id: '1', name: 'announcements', categoryName: 'Community' },
    { id: '2', name: 'bot-logs', categoryName: 'Operations' },
    { id: '3', name: 'welcome', categoryName: 'Community' },
    { id: '4', name: 'sandbox' },
  ]);
  assert.deepEqual(
    grouped.map((g) => ({ category: g.category, ids: g.items.map((i) => i.choice.id), idxs: g.items.map((i) => i.flatIndex) })),
    [
      { category: 'Community', ids: ['1', '3'], idxs: [0, 1] },
      { category: 'Operations', ids: ['2'], idxs: [2] },
      { category: 'Uncategorized', ids: ['4'], idxs: [3] },
    ],
  );
});

test('filterThreadsForChannel and resolveSelectedThreadForChannel isolate child threads to their parent channel', () => {
  const channels = [
    { id: '10', isThread: false, parentId: null },
    { id: '20', isThread: false, parentId: null },
    { id: '101', isThread: true, parentId: '10' },
    { id: '201', isThread: true, parentId: '20' },
  ];

  assert.deepEqual(
    filterThreadsForChannel(channels, '10').map((t) => t.id),
    ['101'],
  );
  assert.deepEqual(filterThreadsForChannel(channels, ''), []);
  assert.equal(resolveSelectedThreadForChannel(channels, '10', '101'), '101');
  assert.equal(resolveSelectedThreadForChannel(channels, '20', '101'), 'none');
  assert.equal(resolveSelectedThreadForChannel(channels, '20', '201'), '201');
});

test('filterRoleChoices and bulkSelectableRoleIds filter by @name/ID and enforce exclusions & cap', () => {
  const roles = [
    { id: '100000000000000010', name: 'Stream Alerts' },
    { id: '100000000000000011', name: 'Video Crew' },
    { id: '100000000000000012', name: 'Community Member' },
  ];

  assert.deepEqual(
    filterRoleChoices(roles, '@video').map((r) => r.id),
    ['100000000000000011'],
  );
  assert.deepEqual(
    filterRoleChoices(roles, '100000000000000012', new Set(['100000000000000012'])),
    [],
  );

  const selected = bulkSelectableRoleIds(
    roles,
    ['100000000000000010'],
    new Set(['100000000000000012']),
    2,
    ['100000000000000010', '100000000000000012', '100000000000000011'],
  );
  assert.deepEqual(selected, ['100000000000000010', '100000000000000011']);
});
