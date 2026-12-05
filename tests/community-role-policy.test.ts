import { describe, expect, it } from 'vitest';
import { evaluateCommunityRoleChange } from '../worker/lib/community-role-policy';
import type { DiscordChannel, DiscordGuild, DiscordMember } from '../worker/types';

function context() {
  const guild: DiscordGuild = { id: '100', name: 'Guild', icon: null, owner_id: '200', roles: [
    { id: '100', name: '@everyone', position: 0, permissions: '1024' },
    { id: '300', name: 'Community role', position: 2, permissions: '0' },
    { id: '400', name: 'Bot', position: 5, permissions: '268435456', managed: true },
  ] };
  return {
    guild,
    channels: [{ id: '500', type: 0, permission_overwrites: [] }] as DiscordChannel[] | null,
    bot: { user: { id: '600', username: 'Intendant', avatar: null }, roles: ['400'] } as DiscordMember,
    member: { user: { id: '700', username: 'Member', avatar: null }, roles: [] } as DiscordMember,
    roleId: '300',
    configuredRoleIds: new Set(['300']),
    protectedRoleIds: new Set<string>(),
    ownedRoleIds: new Set<string>(),
    operation: 'add' as 'add' | 'remove',
  };
}

describe('community role safety', () => {
  it('allows a configured neutral role and leaves existing assignments untouched', () => {
    const input = context();
    expect(evaluateCommunityRoleChange(input)).toEqual({ ok: true, changeRequired: true });
    input.member.roles = ['300'];
    expect(evaluateCommunityRoleChange(input)).toEqual({ ok: true, changeRequired: false });
    expect(evaluateCommunityRoleChange({ ...input, operation: 'remove' })).toEqual({ ok: false, reason: 'unowned_assignment' });
    input.ownedRoleIds.add('300');
    expect(evaluateCommunityRoleChange({ ...input, operation: 'remove' })).toEqual({ ok: true, changeRequired: true });
  });

  it('rejects arbitrary roles, stale hierarchy and missing channel data', () => {
    const input = context();
    expect(evaluateCommunityRoleChange({ ...input, roleId: '400' })).toEqual({ ok: false, reason: 'unconfigured_role' });
    expect(evaluateCommunityRoleChange({ ...input, protectedRoleIds: new Set(['300']) })).toEqual({ ok: false, reason: 'protected_role' });
    expect(evaluateCommunityRoleChange({ ...input, channels: null })).toEqual({ ok: false, reason: 'unverified_state' });
    input.guild.roles[1].position = 5;
    expect(evaluateCommunityRoleChange(input)).toEqual({ ok: false, reason: 'hierarchy' });
  });

  it('blocks dangerous, unknown, and channel-level privileges', () => {
    const input = context();
    for (const permission of [8n, 1n << 28n, 1n << 100n]) {
      input.guild.roles[1].permissions = String(permission);
      expect(evaluateCommunityRoleChange(input)).toEqual({ ok: false, reason: 'guild_privilege' });
    }
    input.guild.roles[1].permissions = '0';
    input.channels![0].permission_overwrites = [
      { id: '100', type: 0, allow: '0', deny: '1024' }, { id: '300', type: 0, allow: '1024', deny: '0' },
    ];
    expect(evaluateCommunityRoleChange(input)).toEqual({ ok: false, reason: 'channel_privilege' });
    input.channels![0].permission_overwrites = [{ id: '300', type: 0, allow: '0', deny: '1024' }];
    expect(evaluateCommunityRoleChange({ ...input, operation: 'remove' })).toEqual({ ok: false, reason: 'channel_privilege' });
  });
});
