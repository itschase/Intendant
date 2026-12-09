import { expect, it } from 'vitest';
import { buildDestinationChannelsForViewer } from '../worker/lib/publisher';
import type { DiscordChannel, DiscordGuild, DiscordMember } from '../worker/types';

it('labels duplicate channel names without leaking a category the operator cannot see', () => {
  const guild = { id: '100', owner_id: 'owner', roles: [{ id: '100', permissions: '1024' }, { id: 'bot-role', permissions: '8' }] } as DiscordGuild;
  const channels: DiscordChannel[] = [
    { id: 'public', type: 4, name: 'Creator operations' },
    { id: 'hidden', type: 4, name: 'Private staff category', permission_overwrites: [{ id: '100', type: 0, deny: '1024', allow: '0' }] },
    { id: '1', type: 0, name: 'updates', parent_id: 'public' },
    { id: '2', type: 0, name: 'updates', parent_id: 'hidden' },
    { id: '3', type: 0, name: 'hidden-channel', parent_id: 'public', permission_overwrites: [{ id: '100', type: 0, deny: '1024', allow: '0' }] },
  ];
  const rows = buildDestinationChannelsForViewer({ guild, channels, threads: [], viewerUserId: 'member',
    viewerGuild: { id: '100', name: 'Fixture', permissions: '0', icon: null, owner: false },
    viewerMember: { roles: [] } as DiscordMember, botMember: { roles: ['bot-role'] } as DiscordMember });
  expect(rows.map(row=>({id:row.id,category:row.categoryName}))).toEqual([
    { id: '1', category: 'Creator operations' }, { id: '2', category: undefined },
  ]);
});
