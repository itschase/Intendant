import { describe, expect, it } from 'vitest';
import {
  buildGuildRolesInspection,
  canViewerSeeChannel,
  compareRolesHighestFirst,
  FULL_DISCORD_PERMISSIONS,
} from '../worker/lib/roles';
import type { DiscordChannel, DiscordGuild, DiscordMember } from '../worker/types';

const GUILD_ID = '100000000000000001';
const VIEWER_ID = '500000000000000009';

function makeGuild(): DiscordGuild {
  return {
    id: GUILD_ID,
    name: 'Test Guild',
    icon: null,
    owner_id: '500000000000000001',
    roles: [
      {
        id: GUILD_ID,
        name: '@everyone',
        permissions: String(FULL_DISCORD_PERMISSIONS.VIEW_CHANNEL),
        position: 0,
      },
      {
        id: '100000000000000102',
        name: 'Member Low',
        permissions: '0',
        position: 1,
      },
      {
        id: '100000000000000101',
        name: 'Member Tie',
        permissions: '0',
        position: 1,
      },
      {
        id: '100000000000000103',
        name: 'Server Booster',
        permissions: '0',
        position: 2,
        managed: true,
        tags: { premium_subscriber: null },
      },
      {
        id: '100000000000000104',
        name: 'Intendant',
        permissions: String(
          FULL_DISCORD_PERMISSIONS.ADMINISTRATOR |
            FULL_DISCORD_PERMISSIONS.MANAGE_ROLES |
            FULL_DISCORD_PERMISSIONS.VIEW_CHANNEL,
        ),
        position: 3,
        managed: true,
        tags: { bot_id: '111111111111111111' },
      },
      {
        id: '100000000000000105',
        name: 'Lead Admin',
        permissions: String(FULL_DISCORD_PERMISSIONS.ADMINISTRATOR),
        position: 4,
      },
    ],
  };
}

describe('worker/lib/roles pure hierarchy, permissions, and anti-leak logic', () => {
  it('sorts Discord roles descending by position with lower snowflake ID winning ties', () => {
    const guild = makeGuild();
    const sorted = [...guild.roles].sort(compareRolesHighestFirst);
    expect(sorted.map((r) => r.name)).toEqual([
      'Lead Admin',
      'Intendant',
      'Server Booster',
      'Member Tie', // position 1, id ...101 < ...102
      'Member Low',
      '@everyone',
    ]);
  });

  it('keeps hierarchy ceiling separate from Administrator and Manage Roles bits', () => {
    const guild = makeGuild();
    const botMember: DiscordMember = {
      roles: ['100000000000000104'], // Intendant (has ADMINISTRATOR + MANAGE_ROLES)
    };

    const inspection = buildGuildRolesInspection({
      guild,
      botMember,
      channels: [],
      channelsErrorReason: null,
      viewerUserId: '500000000000000001',
      viewerAuthorityReason: 'owner',
      viewerMember: null,
      viewerIsOwnerFromOAuth: true,
      viewerGuildPermsFromOAuth: FULL_DISCORD_PERMISSIONS.ADMINISTRATOR,
      checkedAt: '2026-12-04T20:00:00Z',
      lastSuccessfulCheckAt: '2026-12-04T20:00:00Z',
    });

    const byName = new Map(inspection.roles.map((r) => [r.name, r]));

    // Even with ADMINISTRATOR, Lead Admin (pos 4 > 3) and Intendant itself (pos 3) are NOT manageable
    expect(inspection.botRoleContext.botHasAdministrator).toBe(true);
    expect(byName.get('Lead Admin')?.hierarchyRelation).toBe('above_bot');
    expect(byName.get('Lead Admin')?.manageability).toBe('blocked_hierarchy');
    expect(byName.get('Intendant')?.hierarchyRelation).toBe('bot_highest');
    expect(byName.get('Intendant')?.manageability).toBe('blocked_managed');
    expect(byName.get('Server Booster')?.manageability).toBe('blocked_managed');
    expect(byName.get('@everyone')?.manageability).toBe('blocked_everyone');
    expect(byName.get('Member Low')?.manageability).toBe('manageable');

    // When bot lacks Manage Roles, roles below bot still report blocked_missing_permission (separate from below_bot hierarchy)
    const guildWithoutManageRoles = makeGuild();
    guildWithoutManageRoles.roles[4].permissions = String(
      FULL_DISCORD_PERMISSIONS.VIEW_CHANNEL,
    );
    const noManageInspection = buildGuildRolesInspection({
      guild: guildWithoutManageRoles,
      botMember,
      channels: [],
      channelsErrorReason: null,
      viewerUserId: '500000000000000001',
      viewerAuthorityReason: 'owner',
      viewerMember: null,
      viewerIsOwnerFromOAuth: true,
      viewerGuildPermsFromOAuth: 0n,
      checkedAt: '2026-12-04T20:00:00Z',
      lastSuccessfulCheckAt: '2026-12-04T20:00:00Z',
    });
    const limitedMemberLow = noManageInspection.roles.find(
      (r) => r.name === 'Member Low',
    );
    expect(limitedMemberLow?.hierarchyRelation).toBe('below_bot');
    expect(limitedMemberLow?.manageability).toBe('blocked_missing_permission');
  });

  it('excludes private channels a non-Admin Manage Guild viewer cannot see, and fails closed when viewer membership is missing', () => {
    const guild = makeGuild();
    const channels: DiscordChannel[] = [
      {
        id: '900000000000000001',
        name: 'general',
        type: 0,
        permission_overwrites: [
          {
            id: '100000000000000102', // Member Low
            type: 0,
            allow: String(FULL_DISCORD_PERMISSIONS.SEND_MESSAGES),
            deny: '0',
          },
        ],
      },
      {
        id: '900000000000000002',
        name: 'executive-only',
        type: 0,
        permission_overwrites: [
          {
            id: GUILD_ID, // @everyone denied View Channel
            type: 0,
            allow: '0',
            deny: String(FULL_DISCORD_PERMISSIONS.VIEW_CHANNEL),
          },
          {
            id: '100000000000000105', // Lead Admin allowed
            type: 0,
            allow: String(FULL_DISCORD_PERMISSIONS.VIEW_CHANNEL),
            deny: '0',
          },
          {
            id: '100000000000000102', // Member Low overwrite in secret channel
            type: 0,
            allow: String(FULL_DISCORD_PERMISSIONS.SEND_MESSAGES),
            deny: '0',
          },
        ],
      },
    ];

    const nonAdminManager: DiscordMember = {
      roles: ['100000000000000102'],
    };

    expect(
      canViewerSeeChannel({
        channel: channels[0],
        guild,
        viewerUserId: VIEWER_ID,
        viewerMember: nonAdminManager,
        viewerIsOwnerFromOAuth: false,
        viewerGuildPermsFromOAuth: FULL_DISCORD_PERMISSIONS.MANAGE_GUILD,
      }),
    ).toBe(true);

    expect(
      canViewerSeeChannel({
        channel: channels[1],
        guild,
        viewerUserId: VIEWER_ID,
        viewerMember: nonAdminManager,
        viewerIsOwnerFromOAuth: false,
        viewerGuildPermsFromOAuth: FULL_DISCORD_PERMISSIONS.MANAGE_GUILD,
      }),
    ).toBe(false);

    // Fails closed when viewerMember is null for a non-Admin
    expect(
      canViewerSeeChannel({
        channel: channels[0],
        guild,
        viewerUserId: VIEWER_ID,
        viewerMember: null,
        viewerIsOwnerFromOAuth: false,
        viewerGuildPermsFromOAuth: FULL_DISCORD_PERMISSIONS.MANAGE_GUILD,
      }),
    ).toBe(false);

    const inspection = buildGuildRolesInspection({
      guild,
      botMember: { roles: ['100000000000000104'] },
      channels,
      channelsErrorReason: null,
      viewerUserId: VIEWER_ID,
      viewerAuthorityReason: 'manage_guild',
      viewerMember: nonAdminManager,
      viewerIsOwnerFromOAuth: false,
      viewerGuildPermsFromOAuth: FULL_DISCORD_PERMISSIONS.MANAGE_GUILD,
      checkedAt: '2026-12-04T20:00:00Z',
      lastSuccessfulCheckAt: '2026-12-04T20:00:00Z',
    });

    expect(inspection.channelCoverage.status).toBe('partial_verified');
    expect(inspection.channelCoverage.checkedVisibleChannels).toBe(1);
    const serialized = JSON.stringify(inspection);
    expect(serialized).toContain('general');
    expect(serialized).not.toContain('executive-only');
  });
});

it('never returns a hidden category name for an otherwise visible delivery channel', () => {
  const guild=makeGuild();
  const rows=buildGuildRolesInspection({
    guild,botMember:{roles:['100000000000000104']},channelsErrorReason:null,viewerUserId:VIEWER_ID,
    viewerAuthorityReason:'manage_guild',viewerMember:{roles:[]},viewerIsOwnerFromOAuth:false,
    viewerGuildPermsFromOAuth:FULL_DISCORD_PERMISSIONS.MANAGE_GUILD,checkedAt:'2026-12-09T18:00:00Z',lastSuccessfulCheckAt:null,
    channels:[
      {id:'1',type:0,name:'updates',parent_id:'2'},
      {id:'3',type:0,name:'updates',parent_id:'4'},
      {id:'2',type:4,name:'Creator operations'},
      {id:'4',type:4,name:'Private staff',permission_overwrites:[{id:GUILD_ID,type:0,allow:'0',deny:'1024'}]},
    ],
    inspectDeliveryChannel:()=>({canSend:true,canEmbed:true,canAttach:true,canManageWebhooks:false}),
  }).deliveryChannels!;
  expect(rows.map(({id,categoryName})=>({id,categoryName}))).toEqual([
    {id:'1',categoryName:'Creator operations'},{id:'3',categoryName:undefined},
  ]);
});
