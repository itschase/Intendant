import type {
  DiscordNativeAuditResponse,
  GuildAppearanceResponse,
  GuildDetail,
  GuildMembersResponse,
  GuildRoleItem,
  GuildRolesResponse,
  GuildSummary,
  MemberChannelAccessResponse,
  NotificationsWorkspaceResponse,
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
    issues: [
      {
        id: 'iss_alder_role_order',
        guildId: '100000000000000001',
        issueKey: 'bot-role-not-first:100000000000000001',
        ruleKey: 'bot-role-not-first',
        targetId: '100000000000000001',
        severity: 'warning',
        status: 'open',
        title: 'Move Intendant to the top of the role list',
        affectedTarget: 'Role hierarchy',
        reason: '1 server role ranks above Intendant (Community Admin). Discord limits role and member management at or above Intendant’s highest role.',
        expectedResult: '0 server roles above Intendant.',
        observedResult: '1 role sits above Intendant (top role: Community Admin) (simulated).',
        suggestedFix: 'In Discord, open Server Settings -> Roles, move Intendant above Community Admin, and save.',
        evidence: { highestBotRoleName: 'Intendant', highestServerRoleName: 'Community Admin', rolesAboveBot: 1 },
        stale: false,
        firstSeenAt: '2026-12-02T14:10:00Z',
        lastSeenAt: '2026-12-04T19:42:00Z',
        lastVerifiedAt: '2026-12-04T19:42:00Z',
        acknowledgedAt: null,
        acknowledgedByUserId: null,
        resolvedAt: null,
        reopenedAt: null,
        lastAuditEventId: 'fixture-alder-1',
      },
    ],
    unreadNotificationCount: 1,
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
    issues: [
      {
        id: 'iss_birch_channel_access',
        guildId: '200000000000000002',
        issueKey: 'birch-channel-access:200000000000000002',
        ruleKey: 'birch-channel-access',
        targetId: '200000000000000002',
        severity: 'warning',
        status: 'open',
        title: 'Bot channel access could not be verified',
        affectedTarget: '#workshop-ops (Birch Workshop fixture)',
        reason: 'The bot role lacks View Channel at the server baseline, so channel visibility cannot be inspected.',
        expectedResult: 'Bot holds View Channel or Administrator.',
        observedResult: 'Intendant (Limited) lacks View Channel (simulated).',
        suggestedFix: 'Restore Administrator for Intendant in Birch Workshop, then run a check.',
        evidence: { installationStatus: 'installed', viewChannel: false },
        stale: false,
        firstSeenAt: '2026-12-03T11:20:00Z',
        lastSeenAt: '2026-12-04T19:38:00Z',
        lastVerifiedAt: '2026-12-04T19:38:00Z',
        acknowledgedAt: null,
        acknowledgedByUserId: null,
        resolvedAt: null,
        reopenedAt: null,
        lastAuditEventId: 'fixture-birch-1',
      },
      {
        id: 'iss_birch_missing_admin',
        guildId: '200000000000000002',
        issueKey: 'missing-administrator:200000000000000002',
        ruleKey: 'missing-administrator',
        targetId: '200000000000000002',
        severity: 'warning',
        status: 'open',
        title: 'Administrator permission required',
        affectedTarget: 'Server role permissions',
        reason: 'Bot installed, but Administrator is missing (simulated).',
        expectedResult: 'Effective bot role bitfield includes Administrator (8).',
        observedResult: 'Intendant (Limited) does not hold Administrator (simulated).',
        suggestedFix: 'Restore Administrator for the Intendant role in Discord Server Settings -> Roles, then recheck.',
        evidence: { installationStatus: 'installed', hasAdministratorGrant: false },
        stale: false,
        firstSeenAt: '2026-12-03T11:20:00Z',
        lastSeenAt: '2026-12-04T19:38:00Z',
        lastVerifiedAt: '2026-12-04T19:38:00Z',
        acknowledgedAt: null,
        acknowledgedByUserId: null,
        resolvedAt: null,
        reopenedAt: null,
        lastAuditEventId: 'fixture-birch-1',
      },
    ],
    unreadNotificationCount: 1,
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

export const FIXTURE_DISCORD_AUDIT_LOGS: Record<string, DiscordNativeAuditResponse> = {
  '100000000000000001': {
    guildId: '100000000000000001',
    status: 'available',
    retentionNote: 'Discord retains native server audit logs for up to 45 days and requires View Audit Log or Administrator (simulated).',
    message: 'Loaded 2 simulated Discord native audit log entries.',
    entries: [
      {
        id: '950000000000000001',
        source: 'discord_native',
        actionType: 31,
        actionLabel: 'Role updated',
        actorUserId: '900000000000000002',
        actorLabel: 'Alder Owner (Fixture)',
        targetId: '100000000000000102',
        reason: 'Adjusted Moderator thread permissions (simulated)',
        createdAt: '2026-12-04T17:10:00Z',
      },
      {
        id: '950000000000000002',
        source: 'discord_native',
        actionType: 28,
        actionLabel: 'Bot added to server',
        actorUserId: '900000000000000002',
        actorLabel: 'Alder Owner (Fixture)',
        targetId: '999000000000000001',
        reason: null,
        createdAt: '2026-12-02T14:05:00Z',
      },
    ],
  },
  '200000000000000002': {
    guildId: '200000000000000002',
    status: 'missing_permissions',
    retentionNote: 'Discord retains native server audit logs for up to 45 days and requires View Audit Log or Administrator (simulated).',
    message: 'Discord denied native audit-log access because Intendant lacks Administrator / View Audit Log in Birch Workshop (simulated).',
    entries: [],
  },
};

export const FIXTURE_NOTIFICATIONS: Record<string, NotificationsWorkspaceResponse> = {
  '100000000000000001': {
    guild: FIXTURE_GUILDS[0],
    inbox: [
      {
        id: 'notif_alder_1',
        guildId: '100000000000000001',
        issueId: 'iss_alder_role_order',
        auditEventId: 'fixture-alder-1',
        category: 'urgent_change',
        severity: 'warning',
        title: 'Move Intendant to the top of the role list',
        summary: 'Community Admin ranks above Intendant in Alder Community (simulated).',
        readAt: null,
        createdAt: '2026-12-04T19:42:00Z',
      },
    ],
    unreadCount: 1,
    preferences: {
      guildId: '100000000000000001',
      enabledSeverities: ['error', 'warning'],
      mutedRules: [],
      cadence: 'realtime',
      quietHoursStart: '23:00',
      quietHoursEnd: '07:00',
      timezone: 'UTC',
      staffChannelId: '100000000000000902',
      staffChannelName: 'event-stage-prep',
      staffChannelEnabled: true,
      urgentAlertsEnabled: true,
      allowRoleMentions: ['100000000000000102'],
      dmOptIn: false,
      updatedAt: '2026-12-04T19:00:00Z',
    },
    deliveries: [
      {
        id: 'del_alder_1',
        guildId: '100000000000000001',
        destinationType: 'staff_channel',
        destinationId: '100000000000000902',
        destinationLabel: '#event-stage-prep',
        category: 'test',
        payloadSummary: 'Simulated staff-channel verification post',
        allowedRoleIds: ['100000000000000102'],
        status: 'sent',
        providerMessageId: 'sim_msg_1001',
        errorMessage: null,
        attemptCount: 1,
        createdAt: '2026-12-04T19:05:00Z',
        updatedAt: '2026-12-04T19:05:00Z',
      },
    ],
    availableChannels: [
      { id: '100000000000000901', name: 'announcements', botCanSend: true },
      { id: '100000000000000902', name: 'event-stage-prep', botCanSend: true },
    ],
    channelsStatus: 'available',
    channelsNote: 'Showing 2 simulated text channels your account can view in Alder Community.',
    digestPreview: {
      headline: 'Intendant digest — Alder Community (1 active issue)',
      bodyLines: [
        '- [warning] Move Intendant to the top of the role list',
        'Open Issues workspace (authority rechecked on load): /app/servers/100000000000000001/issues',
      ],
      linkUrl: '/app/servers/100000000000000001/issues',
    },
    dmSupportNote:
      'Direct-message personal delivery shares the same subscription schema and requires confirmed DM channel capability from Discord before enabling live sends (simulated).',
  },
  '200000000000000002': {
    guild: FIXTURE_GUILDS[1],
    inbox: [
      {
        id: 'notif_birch_1',
        guildId: '200000000000000002',
        issueId: 'iss_birch_missing_admin',
        auditEventId: 'fixture-birch-1',
        category: 'urgent_change',
        severity: 'warning',
        title: 'Administrator permission required',
        summary: 'Birch Administrator permission was removed or not yet granted (simulated).',
        readAt: null,
        createdAt: '2026-12-04T19:38:00Z',
      },
    ],
    unreadCount: 1,
    preferences: {
      guildId: '200000000000000002',
      enabledSeverities: ['error', 'warning'],
      mutedRules: [],
      cadence: 'daily',
      quietHoursStart: null,
      quietHoursEnd: null,
      timezone: 'UTC',
      staffChannelId: null,
      staffChannelName: null,
      staffChannelEnabled: false,
      urgentAlertsEnabled: true,
      allowRoleMentions: [],
      dmOptIn: false,
      updatedAt: '2026-12-04T18:00:00Z',
    },
    deliveries: [],
    availableChannels: [
      { id: '200000000000000901', name: 'workshop-ops', botCanSend: false },
    ],
    channelsStatus: 'available',
    channelsNote: 'Showing 1 simulated channel. Restore Administrator before sending staff notifications.',
    digestPreview: {
      headline: 'Intendant digest — Birch Workshop (1 active issue)',
      bodyLines: [
        '- [warning] Administrator permission required',
        'Open Issues workspace (authority rechecked on load): /app/servers/200000000000000002/issues',
      ],
      linkUrl: '/app/servers/200000000000000002/issues',
    },
    dmSupportNote:
      'Direct-message personal delivery shares the same subscription schema and requires confirmed DM channel capability from Discord before enabling live sends (simulated).',
  },
};

export const FIXTURE_MEMBERS: Record<string, GuildMembersResponse> = {
  '100000000000000001': {
    guild: { id: '100000000000000001', name: 'Alder Community', iconHash: null },
    status: 'available',
    coverageNote: 'Loaded 3 simulated members for Alder Community (total member count is not fabricated).',
    intentRequirementNote: 'Live member enumeration requires the privileged Server Members Intent (GUILD_MEMBERS). User presence and biographies remain omitted unless a verified source provides them.',
    checkedAt: '2026-12-04T19:42:00Z (simulated)',
    members: [
      {
        userId: '900000000000000002',
        username: 'alder_owner',
        globalName: 'Alder Owner (Fixture)',
        nick: null,
        displayName: 'Alder Owner (Fixture)',
        isBot: false,
        joinedAt: '2024-01-15T10:00:00Z',
        pending: false,
        communicationDisabledUntil: null,
        userAvatarHash: null,
        guildAvatarHash: null,
        userBannerHash: null,
        avatarDecorationData: null,
        roleIds: ['100000000000000105'],
        roles: [{ id: '100000000000000105', name: 'Community Admin', colorHex: '#d97706', position: 5 }],
        highestRoleName: 'Community Admin',
      },
      {
        userId: '900000000000000001',
        username: 'operator_example',
        globalName: 'Example Operator',
        nick: 'Ops Lead',
        displayName: 'Ops Lead',
        isBot: false,
        joinedAt: '2024-04-02T12:30:00Z',
        pending: false,
        communicationDisabledUntil: null,
        userAvatarHash: null,
        guildAvatarHash: null,
        userBannerHash: null,
        avatarDecorationData: { asset: 'sim_frame_01', skuId: 'sim_sku_01' },
        roleIds: ['100000000000000102'],
        roles: [{ id: '100000000000000102', name: 'Moderator', colorHex: '#059669', position: 2 }],
        highestRoleName: 'Moderator',
      },
      {
        userId: '999000000000000001',
        username: 'intendant',
        globalName: 'Intendant',
        nick: null,
        displayName: 'Intendant',
        isBot: true,
        joinedAt: '2026-11-20T09:00:00Z',
        pending: false,
        communicationDisabledUntil: null,
        userAvatarHash: null,
        guildAvatarHash: null,
        userBannerHash: null,
        avatarDecorationData: null,
        roleIds: ['100000000000000104'],
        roles: [{ id: '100000000000000104', name: 'Intendant', colorHex: null, position: 4 }],
        highestRoleName: 'Intendant',
      },
    ],
    hasMore: false,
    nextAfter: null,
    visibleChannels: [
      { id: '100000000000000901', name: 'announcements', type: 5 },
      { id: '100000000000000902', name: 'event-stage-prep', type: 0 },
    ],
    roles: [
      { id: '100000000000000105', name: 'Community Admin', colorHex: '#d97706', position: 5 },
      { id: '100000000000000104', name: 'Intendant', colorHex: null, position: 4 },
      { id: '100000000000000102', name: 'Moderator', colorHex: '#059669', position: 2 },
    ],
  },
  '200000000000000002': {
    guild: { id: '200000000000000002', name: 'Birch Workshop', iconHash: null },
    status: 'available',
    coverageNote: 'Loaded 2 simulated members for Birch Workshop.',
    intentRequirementNote: 'Live member enumeration requires the privileged Server Members Intent (GUILD_MEMBERS).',
    checkedAt: '2026-12-04T19:38:00Z (simulated)',
    members: [
      {
        userId: '900000000000000003',
        username: 'birch_delegate',
        globalName: 'Birch Manager (Fixture)',
        nick: null,
        displayName: 'Birch Manager (Fixture)',
        isBot: false,
        joinedAt: '2024-06-11T15:00:00Z',
        pending: false,
        communicationDisabledUntil: null,
        userAvatarHash: null,
        guildAvatarHash: null,
        userBannerHash: null,
        avatarDecorationData: null,
        roleIds: ['200000000000000203'],
        roles: [{ id: '200000000000000203', name: 'Workshop Lead', colorHex: '#ca8a04', position: 3 }],
        highestRoleName: 'Workshop Lead',
      },
      {
        userId: '900000000000000004',
        username: 'apprentice_member',
        globalName: 'Workshop Apprentice',
        nick: null,
        displayName: 'Workshop Apprentice',
        isBot: false,
        joinedAt: '2025-02-01T11:20:00Z',
        pending: false,
        communicationDisabledUntil: '2027-01-01T00:00:00Z',
        userAvatarHash: null,
        guildAvatarHash: null,
        userBannerHash: null,
        avatarDecorationData: null,
        roleIds: ['200000000000000201'],
        roles: [{ id: '200000000000000201', name: 'Helper', colorHex: null, position: 1 }],
        highestRoleName: 'Helper',
      },
    ],
    hasMore: false,
    nextAfter: null,
    visibleChannels: [
      { id: '200000000000000901', name: 'workshop-ops', type: 0 },
    ],
    roles: [
      { id: '200000000000000203', name: 'Workshop Lead', colorHex: '#ca8a04', position: 3 },
      { id: '200000000000000201', name: 'Helper', colorHex: null, position: 1 },
    ],
  },
};

export function evaluateFixtureMemberAccess(
  guildId: string,
  memberId: string,
  channelId: string,
): MemberChannelAccessResponse | null {
  const membersData = FIXTURE_MEMBERS[guildId];
  if (!membersData) return null;
  const member = membersData.members.find((m) => m.userId === memberId);
  const channel = membersData.visibleChannels.find((c) => c.id === channelId);
  if (!member || !channel) return null;

  const isTimedOut = Boolean(member.communicationDisabledUntil && Date.parse(member.communicationDisabledUntil) > Date.now());
  const hasAdmin = member.roles.some((r) => r.name === 'Community Admin');

  if (hasAdmin) {
    return {
      guildId,
      memberId,
      memberDisplayName: member.displayName,
      channelId,
      channelName: channel.name,
      effectiveViewChannel: true,
      effectiveSendMessages: true,
      isServerOwner: false,
      hasAdministratorBypass: true,
      isTimedOut: false,
      contributingFactors: [
        {
          sourceType: 'administrator',
          label: 'Administrator bypass (Community Admin)',
          effect: 'Administrator grants full access to all channels and bypasses channel denies.',
        },
      ],
      missingInputs: ['Active private threads are not included in channel permission evaluation.'],
      recommendedReview: 'Review Community Admin role in Server Settings -> Roles if restricting access.',
    };
  }

  return {
    guildId,
    memberId,
    memberDisplayName: member.displayName,
    channelId,
    channelName: channel.name,
    effectiveViewChannel: true,
    effectiveSendMessages: !isTimedOut && channel.name !== 'announcements',
    isServerOwner: false,
    hasAdministratorBypass: false,
    isTimedOut,
    contributingFactors: [
      {
        sourceType: 'everyone_base',
        label: '@everyone baseline',
        effect: 'Grants View Channel · Grants Send Messages',
      },
      ...(channel.name === 'announcements'
        ? [
            {
              sourceType: 'everyone_overwrite' as const,
              label: '@everyone overwrite on #announcements',
              effect: 'Denies Send Messages',
            },
            {
              sourceType: 'role_overwrite' as const,
              label: 'Role overwrite (Moderator)',
              effect: 'Allows Send Messages',
            },
          ]
        : []),
      ...(isTimedOut
        ? [
            {
              sourceType: 'timeout' as const,
              label: 'Active member timeout',
              effect: `Timed out until ${member.communicationDisabledUntil}; blocks sending messages.`,
            },
          ]
        : []),
    ],
    missingInputs: ['Active private threads are not included in channel permission evaluation.'],
    recommendedReview: isTimedOut
      ? `Clear the active timeout on ${member.displayName} in Discord to restore message sending.`
      : `Review channel overwrites on #${channel.name} or assigned roles to adjust access.`,
  };
}

export const FIXTURE_APPEARANCE: Record<string, GuildAppearanceResponse> = {
  '100000000000000001': {
    guild: FIXTURE_GUILDS[0],
    settings: {
      guildId: '100000000000000001',
      version: 1,
      presetId: 'neutral_graphite',
      surfaceStyle: 'solid',
      backgroundPattern: 'none',
      customBackgroundUrl: null,
      avatarFrame: 'rounded',
      profileEffect: 'none',
      reducedMotionFallback: true,
      updatedByUserId: '900000000000000001',
      updatedAt: '2026-12-04T19:00:00Z',
    },
    discordAssets: {
      iconUrl: null,
      bannerUrl: null,
      splashUrl: null,
      iconAnimated: false,
      bannerAnimated: false,
    },
    botNickname: {
      current: null,
      editable: true,
      reason: 'Verified Administrator lets authorized managers update Intendant’s Discord server nickname (simulated).',
    },
    discordFieldNotice:
      'Intendant workspace presets, avatar frames, and background effects style only the Intendant dashboard. They never alter Discord user profiles, member avatars, or Discord server icons/banners.',
  },
  '200000000000000002': {
    guild: FIXTURE_GUILDS[1],
    settings: {
      guildId: '200000000000000002',
      version: 1,
      presetId: 'charcoal_contrast',
      surfaceStyle: 'framed',
      backgroundPattern: 'hairline_grid',
      customBackgroundUrl: null,
      avatarFrame: 'square_bordered',
      profileEffect: 'none',
      reducedMotionFallback: true,
      updatedByUserId: '900000000000000003',
      updatedAt: '2026-12-04T18:30:00Z',
    },
    discordAssets: {
      iconUrl: null,
      bannerUrl: null,
      splashUrl: null,
      iconAnimated: false,
      bannerAnimated: false,
    },
    botNickname: {
      current: 'Intendant (Limited)',
      editable: false,
      reason: 'Bot must hold verified Administrator before updating Intendant’s Discord server nickname (simulated).',
    },
    discordFieldNotice:
      'Intendant workspace presets, avatar frames, and background effects style only the Intendant dashboard. They never alter Discord user profiles, member avatars, or Discord server icons/banners.',
  },
};

