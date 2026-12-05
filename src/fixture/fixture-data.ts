import type {
  GuildDetail,
  GuildRoleItem,
  GuildRolesResponse,
  GuildSummary,
  SessionUser,
} from '../../shared/types';

export type FixturePersonaId = 'dual_operator' | 'alder_owner' | 'birch_manager';

export type FixtureReviewState =
  | 'normal'
  | 'not_installed'
  | 'large_roles'
  | 'loading'
  | 'empty'
  | 'denied'
  | 'unavailable';

export const FIXTURE_PERSONAS: Record<
  FixturePersonaId,
  { label: string; user: SessionUser; allowedGuildIds: string[] }
> = {
  dual_operator: {
    label: 'Dual-Server Operator (Alder & Birch)',
    user: {
      id: '900000000000000001',
      username: 'operator_example',
      globalName: 'Example Operator',
      avatarHash: null,
    },
    allowedGuildIds: ['100000000000000001', '200000000000000002'],
  },
  alder_owner: {
    label: 'Alder Owner Only',
    user: {
      id: '900000000000000002',
      username: 'alder_owner',
      globalName: 'Alder Owner (Fixture)',
      avatarHash: null,
    },
    allowedGuildIds: ['100000000000000001'],
  },
  birch_manager: {
    label: 'Birch Manager Only',
    user: {
      id: '900000000000000003',
      username: 'birch_delegate',
      globalName: 'Birch Manager (Fixture)',
      avatarHash: null,
    },
    allowedGuildIds: ['200000000000000002'],
  },
};

export const FIXTURE_GUILDS: GuildSummary[] = [
  {
    id: '100000000000000001',
    name: 'Alder Community',
    iconHash: null,
    authorityReason: 'owner',
    installationStatus: 'installed',
    diagnosticStatus: 'healthy',
    diagnosticsEnabled: true,
    lastDiagnosticAt: '2026-12-04T19:42:00Z (simulated)',
    lastSuccessfulCheckAt: '2026-12-04T19:42:00Z (simulated)',
  },
  {
    id: '200000000000000002',
    name: 'Birch Workshop',
    iconHash: null,
    authorityReason: 'manage_guild',
    installationStatus: 'installed',
    diagnosticStatus: 'missing_permissions',
    diagnosticsEnabled: true,
    lastDiagnosticAt: '2026-12-04T19:38:00Z (simulated)',
    lastSuccessfulCheckAt: '2026-12-04T19:38:00Z (simulated)',
  },
];

export const FIXTURE_GUILD_DETAILS: Record<string, GuildDetail> = {
  '100000000000000001': {
    guild: FIXTURE_GUILDS[0],
    userAuthority: {
      authorized: true,
      reason: 'owner',
      checkedAt: '2026-12-04T19:42:00Z (simulated)',
    },
    botAccess: {
      installationStatus: 'installed',
      hasAdministratorGrant: true,
      roleHierarchy: {
        highestBotRoleName: 'Intendant',
        highestServerRoleName: 'Community Admin',
        rolesAboveBot: 1,
      },
      checkedAt: '2026-12-04T19:42:00Z (simulated)',
      lastSuccessfulCheckAt: '2026-12-04T19:42:00Z (simulated)',
      summary:
        'Bot installed with Administrator; server-level access verified (simulated).',
      channelScopeNote:
        'Server-level bot roles are verified below. Visible channel overwrites are inspected on Roles & Permissions (private threads remain unknown).',
      permissions: [
        {
          key: 'application_commands',
          label: 'Slash command responses',
          requiredForPhase0: true,
          status: 'granted',
          explanation:
            'Allows /intendant check to reply privately to the member who ran it without posting in channels.',
        },
        {
          key: 'view_channel',
          label: 'View Channel (server baseline)',
          requiredForPhase0: false,
          status: 'granted',
          explanation:
            'Granted at the server role level. Visible channel overwrites are checked on Roles & Permissions.',
        },
        {
          key: 'read_message_history',
          label: 'Read Message History (server baseline)',
          requiredForPhase0: false,
          status: 'granted',
          explanation:
            'Granted at the server role level.',
        },
        {
          key: 'channel_overwrites',
          label: 'Private threads & hidden channels',
          requiredForPhase0: false,
          status: 'unknown',
          explanation:
            'Private threads and restricted channels are never assumed from guild role bits.',
        },
      ],
    },
    installSupport: {
      canGenerateInvite: false,
      inviteUrl: null,
      adminInviteUrl: null,
      integrationType: 0,
      scopes: ['bot', 'applications.commands'],
      requestedPermissionsBitfield: '8',
      requestedPermissionLabels: ['Administrator'],
      note: 'Server-specific invite links are disabled in local fixture preview.',
    },
    module: {
      id: 'diagnostics',
      name: 'Diagnostics',
      enabled: true,
      description:
        'Read-only installation, access, and permission checks run from Discord (/intendant check) or the dashboard.',
    },
    attention: [
      {
        id: 'bot-role-not-first',
        severity: 'warning',
        title: 'Move Intendant to the top of the role list',
        affectedTarget: 'Role hierarchy',
        checkedAt: '2026-12-04T19:42:00Z (simulated)',
        reason: 'Community Admin ranks above Intendant in this example.',
        nextStep: 'Ask the server owner to move Intendant above Community Admin in Server Settings → Roles.',
      },
    ],
    auditEvents: [
      {
        id: 'fixture-alder-1',
        guildId: '100000000000000001',
        interactionId: '810000000000000001',
        source: 'interaction',
        action: 'intendant.check',
        actorUserId: '900000000000000001',
        actorLabel: 'Example Operator',
        outcome: 'ok',
        summary:
          'Alder Administrator permissions verified (simulated).',
        detail: { fixture: true },
        createdAt: '2026-12-04T19:42:00Z (simulated)',
      },
      {
        id: 'fixture-alder-2',
        guildId: '100000000000000001',
        interactionId: null,
        source: 'dashboard',
        action: 'diagnostics.refresh',
        actorUserId: '900000000000000002',
        actorLabel: 'Alder Owner (Fixture)',
        outcome: 'unknown',
        summary:
          'Channel overwrite state could not be verified and remains marked unknown (simulated).',
        detail: { fixture: true },
        createdAt: '2026-12-04T18:15:00Z (simulated)',
      },
    ],
  },
  '200000000000000002': {
    guild: FIXTURE_GUILDS[1],
    userAuthority: {
      authorized: true,
      reason: 'manage_guild',
      checkedAt: '2026-12-04T19:38:00Z (simulated)',
    },
    botAccess: {
      installationStatus: 'installed',
      hasAdministratorGrant: false,
      roleHierarchy: {
        highestBotRoleName: 'Intendant (Limited)',
        highestServerRoleName: 'Workshop Lead',
        rolesAboveBot: 1,
      },
      checkedAt: '2026-12-04T19:38:00Z (simulated)',
      lastSuccessfulCheckAt: '2026-12-04T19:38:00Z (simulated)',
      summary:
        'Bot installed, but Administrator is missing (simulated).',
      channelScopeNote:
        'Server-level bot roles are verified below. Channel overwrites cannot be verified while View Channel is missing.',
      permissions: [
        {
          key: 'application_commands',
          label: 'Slash command responses',
          requiredForPhase0: true,
          status: 'granted',
          explanation:
            'Slash command replies work privately without requiring channel Send Messages.',
        },
        {
          key: 'view_channel',
          label: 'View Channel (server baseline)',
          requiredForPhase0: false,
          status: 'missing',
          explanation:
            'Missing from server-level roles. Open Server Settings → Roles → Intendant in Discord and enable View Channel.',
        },
        {
          key: 'channel_overwrites',
          label: 'Per-channel overwrites (#workshop-ops)',
          requiredForPhase0: false,
          status: 'unknown',
          explanation:
            'Bot channel access could not be verified because View Channel is missing.',
        },
      ],
    },
    installSupport: {
      canGenerateInvite: false,
      inviteUrl: null,
      adminInviteUrl: null,
      integrationType: 0,
      scopes: ['bot', 'applications.commands'],
      requestedPermissionsBitfield: '8',
      requestedPermissionLabels: ['Administrator'],
      note: 'Server-specific invite links are disabled in local fixture preview.',
    },
    module: {
      id: 'diagnostics',
      name: 'Diagnostics',
      enabled: true,
      description:
        'Read-only installation, access, and permission checks run from Discord (/intendant check) or the dashboard.',
    },
    attention: [
      {
        id: 'birch-channel-access',
        severity: 'warning',
        title: 'Bot channel access could not be verified',
        affectedTarget: '#workshop-ops (Birch Workshop fixture)',
        checkedAt: '2026-12-04T19:38:00Z (simulated)',
        reason:
          'The bot role lacks View Channel at the server baseline, so channel visibility cannot be inspected.',
        nextStep:
          'Restore Administrator for Intendant in Birch Workshop, then run a check.',
      },
    ],
    auditEvents: [
      {
        id: 'fixture-birch-1',
        guildId: '200000000000000002',
        interactionId: '820000000000000001',
        source: 'interaction',
        action: 'intendant.check',
        actorUserId: '900000000000000003',
        actorLabel: 'Birch Manager (Fixture)',
        outcome: 'missing_permissions',
        summary:
          'Birch Administrator permission is missing (simulated).',
        detail: { fixture: true },
        createdAt: '2026-12-04T19:38:00Z (simulated)',
      },
    ],
  },
};

export const FIXTURE_GUILD_ROLES: Record<string, GuildRolesResponse> = {
  '100000000000000001': {
    guild: {
      id: '100000000000000001',
      name: 'Alder Community',
      iconHash: null,
    },
    checkedAt: '2026-12-04T19:42:00Z (simulated)',
    lastSuccessfulCheckAt: '2026-12-04T19:42:00Z (simulated)',
    userAuthority: {
      authorized: true,
      reason: 'owner',
      checkedAt: '2026-12-04T19:42:00Z (simulated)',
    },
    installationStatus: 'installed',
    rateLimited: false,
    retryAfterSeconds: null,
    statusMessage:
      'Loaded 6 simulated roles. Intendant’s ceiling is Intendant (position 4).',
    botRoleContext: {
      botHasAdministrator: false,
      botHasManageRoles: true,
      botHasViewChannel: true,
      botHighestRoleId: '100000000000000104',
      botHighestRoleName: 'Intendant',
      botHighestRolePosition: 4,
      botRoleIds: ['100000000000000104'],
    },
    channelCoverage: {
      status: 'partial_verified',
      checkedVisibleChannels: 6,
      summary:
        'Checked overwrites across 6 simulated visible channels. Role permissions alone never prove a member’s effective channel access.',
      unverifiedScopes: [
        'Active and private threads are not covered by guild role inspection.',
        'Member-specific overrides and timeouts can alter individual access.',
      ],
    },
    roles: [
      {
        id: '100000000000000105',
        name: 'Community Admin',
        position: 5,
        colorHex: '#d97706',
        hoist: true,
        mentionable: false,
        isEveryone: false,
        managed: false,
        managedReason: null,
        botHoldsRole: false,
        isBotHighestRole: false,
        hierarchyRelation: 'above_bot',
        hierarchyExplanation:
          'Position 5 sits above Intendant’s highest role (Intendant, position 4). Discord blocks all bot changes at or above its own top role.',
        manageability: 'blocked_hierarchy',
        manageabilityExplanation:
          'Blocked by role hierarchy: move Intendant’s role above Community Admin in Server Settings → Roles if needed (elevated Admin roles are normally kept above bots).',
        rawPermissions: '8',
        hasAdministrator: true,
        meaningfulPermissions: [
          {
            key: 'administrator',
            label: 'Administrator',
            category: 'elevated',
            description:
              'Grants full server-wide control and bypasses all channel permission denies. Does not override role hierarchy above this role.',
          },
        ],
        channelOverwrites: [],
      },
      {
        id: '100000000000000104',
        name: 'Intendant',
        position: 4,
        colorHex: null,
        hoist: false,
        mentionable: false,
        isEveryone: false,
        managed: true,
        managedReason: 'Integration role bound automatically to a Discord bot application.',
        botHoldsRole: true,
        isBotHighestRole: true,
        hierarchyRelation: 'bot_highest',
        hierarchyExplanation:
          'This is Intendant’s own highest role (position 4). Discord does not allow a bot to modify its own highest role.',
        manageability: 'blocked_managed',
        manageabilityExplanation:
          'Integration role bound automatically to Intendant; cannot be assigned manually.',
        rawPermissions: String((1n << 28n) | (1n << 10n) | (1n << 16n)),
        hasAdministrator: false,
        meaningfulPermissions: [
          {
            key: 'manage_roles',
            label: 'Manage Roles',
            category: 'management',
            description:
              'Can create, edit, and assign roles strictly below this member’s highest role.',
          },
          {
            key: 'view_channel',
            label: 'View Channels (server baseline)',
            category: 'general',
            description:
              'Allows seeing non-restricted channels by default unless overridden by a channel overwrite.',
          },
        ],
        channelOverwrites: [],
      },
      {
        id: '100000000000000103',
        name: 'Server Booster',
        position: 3,
        colorHex: '#ec4899',
        hoist: true,
        mentionable: false,
        isEveryone: false,
        managed: true,
        managedReason: 'Server Booster role managed automatically by Discord.',
        botHoldsRole: false,
        isBotHighestRole: false,
        hierarchyRelation: 'below_bot',
        hierarchyExplanation:
          'Position 3 sits below Intendant’s highest role (Intendant, position 4), but this role is Discord-managed.',
        manageability: 'blocked_managed',
        manageabilityExplanation:
          'Server Booster role managed automatically by Discord; bots cannot assign or remove it.',
        rawPermissions: '0',
        hasAdministrator: false,
        meaningfulPermissions: [],
        channelOverwrites: [],
      },
      {
        id: '100000000000000102',
        name: 'Moderator',
        position: 2,
        colorHex: '#059669',
        hoist: true,
        mentionable: false,
        isEveryone: false,
        managed: false,
        managedReason: null,
        botHoldsRole: false,
        isBotHighestRole: false,
        hierarchyRelation: 'below_bot',
        hierarchyExplanation:
          'Position 2 sits below Intendant’s highest role (Intendant, position 4).',
        manageability: 'manageable',
        manageabilityExplanation:
          'Below Intendant’s highest role and Intendant holds Manage Roles (this page is read-only).',
        rawPermissions: String((1n << 13n) | (1n << 40n) | (1n << 34n)),
        hasAdministrator: false,
        meaningfulPermissions: [
          {
            key: 'moderate_members',
            label: 'Timeout Members',
            category: 'moderation',
            description:
              'Can temporarily mute members across text and voice channels.',
          },
          {
            key: 'manage_messages',
            label: 'Manage Messages',
            category: 'moderation',
            description:
              'Can delete other members’ messages and pin or unpin messages.',
          },
          {
            key: 'manage_threads',
            label: 'Manage Threads',
            category: 'moderation',
            description:
              'Can rename, archive, delete, and view all private threads in accessible channels.',
          },
        ],
        channelOverwrites: [
          {
            channelId: '100000000000000901',
            channelName: 'announcements',
            channelType: 'announcement',
            allowedLabels: ['Send Messages', 'Manage Messages'],
            deniedLabels: [],
          },
        ],
      },
      {
        id: '100000000000000101',
        name: 'Event Crew',
        position: 1,
        colorHex: '#737373',
        hoist: false,
        mentionable: true,
        isEveryone: false,
        managed: false,
        managedReason: null,
        botHoldsRole: false,
        isBotHighestRole: false,
        hierarchyRelation: 'below_bot',
        hierarchyExplanation:
          'Position 1 sits below Intendant’s highest role (Intendant, position 4).',
        manageability: 'manageable',
        manageabilityExplanation:
          'Below Intendant’s highest role and Intendant holds Manage Roles (this page is read-only).',
        rawPermissions: '0',
        hasAdministrator: false,
        meaningfulPermissions: [],
        channelOverwrites: [
          {
            channelId: '100000000000000902',
            channelName: 'event-stage-prep',
            channelType: 'text',
            allowedLabels: ['View Channel', 'Send Messages'],
            deniedLabels: [],
          },
        ],
      },
      {
        id: '100000000000000001',
        name: '@everyone',
        position: 0,
        colorHex: null,
        hoist: false,
        mentionable: false,
        isEveryone: true,
        managed: false,
        managedReason: null,
        botHoldsRole: true,
        isBotHighestRole: false,
        hierarchyRelation: 'everyone',
        hierarchyExplanation:
          '@everyone is the default baseline role at position 0 and applies to all server members.',
        manageability: 'blocked_everyone',
        manageabilityExplanation:
          '@everyone cannot be assigned or deleted. Only its permissions or channel overwrites can differ.',
        rawPermissions: String((1n << 10n) | (1n << 11n)),
        hasAdministrator: false,
        meaningfulPermissions: [
          {
            key: 'view_channel',
            label: 'View Channels (server baseline)',
            category: 'general',
            description:
              'Allows seeing non-restricted channels by default unless overridden by a channel overwrite.',
          },
          {
            key: 'send_messages',
            label: 'Send Messages (server baseline)',
            category: 'general',
            description:
              'Allows posting messages in text channels by default unless denied by a channel overwrite.',
          },
        ],
        channelOverwrites: [
          {
            channelId: '100000000000000901',
            channelName: 'announcements',
            channelType: 'announcement',
            allowedLabels: [],
            deniedLabels: ['Send Messages'],
          },
        ],
      },
    ],
  },
  '200000000000000002': {
    guild: {
      id: '200000000000000002',
      name: 'Birch Workshop',
      iconHash: null,
    },
    checkedAt: '2026-12-04T19:38:00Z (simulated)',
    lastSuccessfulCheckAt: '2026-12-04T19:38:00Z (simulated)',
    userAuthority: {
      authorized: true,
      reason: 'manage_guild',
      checkedAt: '2026-12-04T19:38:00Z (simulated)',
    },
    installationStatus: 'installed',
    rateLimited: false,
    retryAfterSeconds: null,
    statusMessage:
      'Loaded 4 simulated roles. Intendant does not hold Manage Roles or View Channel, so edits and channel inspection are blocked.',
    botRoleContext: {
      botHasAdministrator: false,
      botHasManageRoles: false,
      botHasViewChannel: false,
      botHighestRoleId: '200000000000000202',
      botHighestRoleName: 'Intendant (Limited)',
      botHighestRolePosition: 2,
      botRoleIds: ['200000000000000202'],
    },
    channelCoverage: {
      status: 'unknown',
      checkedVisibleChannels: 0,
      summary:
        'Channel overwrites could not be verified because the bot role is missing View Channel (simulated).',
      unverifiedScopes: [
        'Bot lacks baseline View Channel permission in Birch Workshop.',
        'Private channels and active threads remain Unknown.',
      ],
    },
    roles: [
      {
        id: '200000000000000203',
        name: 'Workshop Lead',
        position: 3,
        colorHex: '#ca8a04',
        hoist: true,
        mentionable: false,
        isEveryone: false,
        managed: false,
        managedReason: null,
        botHoldsRole: false,
        isBotHighestRole: false,
        hierarchyRelation: 'above_bot',
        hierarchyExplanation:
          'Position 3 sits above Intendant’s highest role (Intendant (Limited), position 2).',
        manageability: 'blocked_hierarchy',
        manageabilityExplanation:
          'Blocked by role hierarchy: sits above Intendant’s highest role.',
        rawPermissions: String((1n << 5n) | (1n << 28n)),
        hasAdministrator: false,
        meaningfulPermissions: [
          {
            key: 'manage_guild',
            label: 'Manage Server',
            category: 'management',
            description:
              'Can change server name, invites, discovery, and integration settings.',
          },
          {
            key: 'manage_roles',
            label: 'Manage Roles',
            category: 'management',
            description:
              'Can create, edit, and assign roles strictly below this member’s highest role.',
          },
        ],
        channelOverwrites: [],
      },
      {
        id: '200000000000000202',
        name: 'Intendant (Limited)',
        position: 2,
        colorHex: null,
        hoist: false,
        mentionable: false,
        isEveryone: false,
        managed: true,
        managedReason: 'Integration role bound automatically to a Discord bot application.',
        botHoldsRole: true,
        isBotHighestRole: true,
        hierarchyRelation: 'bot_highest',
        hierarchyExplanation:
          'This is Intendant’s own highest role (position 2).',
        manageability: 'blocked_managed',
        manageabilityExplanation:
          'Integration role bound automatically to Intendant; cannot be assigned manually.',
        rawPermissions: '0',
        hasAdministrator: false,
        meaningfulPermissions: [],
        channelOverwrites: [],
      },
      {
        id: '200000000000000201',
        name: 'Helper',
        position: 1,
        colorHex: null,
        hoist: false,
        mentionable: false,
        isEveryone: false,
        managed: false,
        managedReason: null,
        botHoldsRole: false,
        isBotHighestRole: false,
        hierarchyRelation: 'below_bot',
        hierarchyExplanation:
          'Position 1 sits below Intendant’s highest role (position 2).',
        manageability: 'blocked_missing_permission',
        manageabilityExplanation:
          'Position is below Intendant’s highest role, but Intendant currently lacks Manage Roles in Discord.',
        rawPermissions: String(1n << 13n),
        hasAdministrator: false,
        meaningfulPermissions: [
          {
            key: 'manage_messages',
            label: 'Manage Messages',
            category: 'moderation',
            description:
              'Can delete other members’ messages and pin or unpin messages.',
          },
        ],
        channelOverwrites: [],
      },
      {
        id: '200000000000000002',
        name: '@everyone',
        position: 0,
        colorHex: null,
        hoist: false,
        mentionable: false,
        isEveryone: true,
        managed: false,
        managedReason: null,
        botHoldsRole: true,
        isBotHighestRole: false,
        hierarchyRelation: 'everyone',
        hierarchyExplanation:
          '@everyone is the default baseline role at position 0 and applies to all server members.',
        manageability: 'blocked_everyone',
        manageabilityExplanation:
          '@everyone cannot be assigned or deleted.',
        rawPermissions: String(1n << 11n),
        hasAdministrator: false,
        meaningfulPermissions: [
          {
            key: 'send_messages',
            label: 'Send Messages (server baseline)',
            category: 'general',
            description:
              'Allows posting messages in text channels by default unless denied by a channel overwrite.',
          },
        ],
        channelOverwrites: [],
      },
    ],
  },
};

export function generateLargeFixtureRoles(guildId: string, guildName: string): GuildRolesResponse {
  const base = FIXTURE_GUILD_ROLES['100000000000000001'];
  const syntheticRoles: GuildRoleItem[] = [
    {
      ...base.roles[0],
      position: 58,
    },
    {
      ...base.roles[1],
      position: 57,
      hierarchyExplanation:
        'This is Intendant’s own highest role (position 57). Discord does not allow a bot to modify its own highest role.',
    },
    {
      ...base.roles[2],
      position: 56,
    },
    {
      ...base.roles[3],
      position: 55,
    },
  ];

  for (let i = 54; i >= 1; i -= 1) {
    syntheticRoles.push({
      id: `100000000000001${String(i).padStart(3, '0')}`,
      name: i % 7 === 0 ? `Topic · Hardware #${i}` : `Community Tag ${i}`,
      position: i,
      colorHex: null,
      hoist: false,
      mentionable: false,
      isEveryone: false,
      managed: false,
      managedReason: null,
      botHoldsRole: false,
      isBotHighestRole: false,
      hierarchyRelation: 'below_bot',
      hierarchyExplanation: `Position ${i} sits below Intendant’s highest role (Intendant, position 57).`,
      manageability: 'manageable',
      manageabilityExplanation:
        'Below Intendant’s highest role and Intendant holds Manage Roles (this page is read-only).',
      rawPermissions: '0',
      hasAdministrator: false,
      meaningfulPermissions: [],
      channelOverwrites: [],
    });
  }

  syntheticRoles.push(base.roles[5]); // @everyone at position 0

  return {
    ...base,
    guild: {
      id: guildId,
      name: guildName,
      iconHash: null,
    },
    statusMessage: `Loaded ${syntheticRoles.length} simulated roles to exercise large-list filtering and scrolling.`,
    botRoleContext: {
      ...base.botRoleContext,
      botHighestRolePosition: 57,
    },
    roles: syntheticRoles,
  };
}
