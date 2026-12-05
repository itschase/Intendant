import { describe, expect, it, vi } from 'vitest';
import { executeCommunityRoleAction, previewCommunityRoleAction, type CommunityRoleAction, type CommunityRoleActionAdapter } from '../worker/lib/community-role-actions';

function fixture(): CommunityRoleAction {
  return {
    guild: { id: '100', name: 'Server', icon: null, owner_id: '200', roles: [
      { id: '100', name: '@everyone', position: 0, permissions: '1024' },
      { id: '300', name: 'Events', position: 2, permissions: '0' },
      { id: '400', name: 'Bot', position: 5, permissions: '268435456', managed: true },
    ] },
    channels: [{ id: '500', type: 0, permission_overwrites: [] }],
    bot: { user: { id: '600', username: 'Bot', avatar: null }, roles: ['400'] },
    member: { user: { id: '700', username: 'Member', avatar: null }, roles: [] },
    roleId: '300', protectedRoleIds: new Set(),
    source: { kind: 'auto', enabled: true, verifiedJoin: true, configuredRoleIds: new Set(['300']) },
  };
}

describe('community role action boundary', () => {
  it('explains an eligible auto role and preserves a manually existing assignment', async () => {
    const input = fixture();
    expect(previewCommunityRoleAction(input)).toMatchObject({ ok: true, changeRequired: true });
    input.member!.roles = ['300'];
    const adapter: CommunityRoleActionAdapter = { claim: vi.fn().mockResolvedValue(true), loadCurrent: vi.fn().mockResolvedValue(input), addRole: vi.fn(), finish: vi.fn() };
    expect(await executeCommunityRoleAction(adapter, '100', 'event')).toMatchObject({ status: 'skipped' });
    expect(adapter.addRole).not.toHaveBeenCalled();
  });

  it('binds panel to the bot-authored message, guild, channel and member', () => {
    const input = fixture();
    input.source = { kind: 'panel', enabled: true, configuredRoleIds: new Set(['300']), guildId: '100', channelId: '500', messageId: '800', authorId: '600', actorId: '700', interactionGuildId: '100', interactionChannelId: '500', interactionMessageId: '800', interactionActorId: '700' };
    expect(previewCommunityRoleAction(input).ok).toBe(true);
    for (const field of ['guildId', 'channelId', 'messageId', 'authorId', 'actorId', 'interactionGuildId', 'interactionChannelId', 'interactionMessageId', 'interactionActorId'] as const) {
      expect(previewCommunityRoleAction({ ...input, source: { ...input.source, [field]: '999' } })).toMatchObject({ ok: false, reason: 'invalid_source' });
    }
  });

  it('checks fresh hierarchy and role permissions before calling Discord', async () => {
    const input = fixture();
    input.guild.roles[1].position = 5;
    const adapter: CommunityRoleActionAdapter = { claim: vi.fn().mockResolvedValue(true), loadCurrent: vi.fn().mockResolvedValue(input), addRole: vi.fn(), finish: vi.fn() };
    expect(await executeCommunityRoleAction(adapter, '100', 'event')).toMatchObject({ status: 'skipped', preview: { reason: 'hierarchy' } });
    expect(adapter.addRole).not.toHaveBeenCalled();
    expect(adapter.finish).toHaveBeenCalledWith('100', 'event', 'skipped');
  });

  it('does not replay claims and records a thrown write as uncertain', async () => {
    const adapter: CommunityRoleActionAdapter = { claim: vi.fn().mockResolvedValueOnce(false).mockResolvedValueOnce(true), loadCurrent: vi.fn().mockResolvedValue(fixture()), addRole: vi.fn().mockRejectedValue(new Error('timeout')), finish: vi.fn() };
    expect(await executeCommunityRoleAction(adapter, '100', 'event')).toEqual({ status: 'duplicate' });
    expect(adapter.loadCurrent).not.toHaveBeenCalled();
    await expect(executeCommunityRoleAction(adapter, '100', 'other')).rejects.toThrow('timeout');
    expect(adapter.finish).toHaveBeenCalledWith('100', 'other', 'uncertain');
  });

  it('rejects disabled and unverified joins and cross-guild work', async () => {
    const input = fixture();
    if (input.source.kind !== 'auto') throw new Error('fixture');
    expect(previewCommunityRoleAction({ ...input, source: { ...input.source, enabled: false } })).toMatchObject({ reason: 'disabled' });
    expect(previewCommunityRoleAction({ ...input, source: { ...input.source, verifiedJoin: false } })).toMatchObject({ reason: 'invalid_source' });
    const adapter: CommunityRoleActionAdapter = { claim: vi.fn().mockResolvedValue(true), loadCurrent: vi.fn().mockResolvedValue(input), addRole: vi.fn(), finish: vi.fn() };
    expect(await executeCommunityRoleAction(adapter, '999', 'event')).toEqual({ status: 'skipped' });
    expect(adapter.addRole).not.toHaveBeenCalled();
  });
});
