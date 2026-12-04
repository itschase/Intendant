import type { GuildDetail, GuildSummary, SessionUser } from '../../shared/types';

export type FixturePersonaId = 'dual_operator' | 'alder_owner' | 'birch_manager';

export type FixtureReviewState =
  | 'normal'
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
      hasAdministratorGrant: false,
      checkedAt: '2026-12-04T19:42:00Z (simulated)',
      summary:
        'Bot installed with minimal permissions; server-level baseline verified (simulated).',
      channelScopeNote:
        'Server-level bot roles are verified below. Per-channel overwrites are not queried yet and are marked unknown.',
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
            'Granted at the server role level. Per-channel overwrites are not evaluated yet.',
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
          label: 'Per-channel overwrites (#announcements)',
          requiredForPhase0: false,
          status: 'unknown',
          explanation:
            'Channel-specific overwrites are not checked yet and remain marked unknown.',
        },
      ],
    },
    module: {
      id: 'diagnostics',
      name: 'Diagnostics',
      enabled: true,
      description:
        'Read-only installation, access, and permission checks run from Discord (/intendant check) or the dashboard.',
    },
    attention: [],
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
          'Alder server-level permissions verified with minimal access (simulated).',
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
      checkedAt: '2026-12-04T19:38:00Z (simulated)',
      summary:
        'Bot installed, but baseline View Channel permission is missing at the server role level (simulated).',
      channelScopeNote:
        'Server-level bot roles are verified below. Per-channel overwrites are not queried yet and are marked unknown.',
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
            'Missing from server-level roles. Channel visibility checks will report unavailable until granted.',
        },
        {
          key: 'channel_overwrites',
          label: 'Per-channel overwrites (#workshop-ops)',
          requiredForPhase0: false,
          status: 'unknown',
          explanation:
            'Bot channel access could not be verified because View Channel is missing and channel overwrites are not evaluated yet.',
        },
      ],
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
          'Grant View Channel to the Intendant bot role in Birch Workshop without adding Administrator.',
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
          'Birch baseline View Channel permission is missing (simulated).',
        detail: { fixture: true },
        createdAt: '2026-12-04T19:38:00Z (simulated)',
      },
    ],
  },
};
