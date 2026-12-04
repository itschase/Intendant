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
        'Bot installed with minimal Phase 0 permissions; guild-level baseline verified (simulated).',
      channelScopeNote:
        'Fixture preview: Phase 0 evaluates guild-level bot roles. Per-channel overwrites are marked unknown.',
      permissions: [
        {
          key: 'application_commands',
          label: 'Slash command registration & responses',
          requiredForPhase0: true,
          status: 'granted',
          explanation:
            'Simulated healthy status for /intendant check ephemeral replies.',
        },
        {
          key: 'view_channel',
          label: 'View Channel (guild baseline)',
          requiredForPhase0: false,
          status: 'granted',
          explanation:
            'Granted at the guild role level in this Alder fixture.',
        },
        {
          key: 'read_message_history',
          label: 'Read Message History (guild baseline)',
          requiredForPhase0: false,
          status: 'granted',
          explanation:
            'Granted at the guild role level in this Alder fixture.',
        },
        {
          key: 'channel_overwrites',
          label: 'Per-channel overwrite check (#announcements)',
          requiredForPhase0: false,
          status: 'unknown',
          explanation:
            'Channel-specific overwrites are not queried in Phase 0 and remain marked unknown.',
        },
      ],
    },
    module: {
      id: 'diagnostics',
      name: 'Diagnostics',
      enabled: true,
      description:
        'Read-only installation, authority, and permission diagnostics triggered by /intendant check or dashboard refresh.',
    },
    attention: [],
    auditEvents: [
      {
        id: 'fixture-alder-1',
        guildId: '100000000000000001',
        interactionId: '810000000000000001',
        source: 'interaction',
        action: 'Permission check requested (/intendant check)',
        actorUserId: '900000000000000001',
        actorLabel: 'Example Operator',
        outcome: 'ok',
        summary:
          'Simulated Alder baseline diagnostic passed with minimal permissions.',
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
          'Example audit record: channel overwrite state remained unknown in Phase 0.',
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
        'Bot installed, but baseline View Channel permission is missing at the guild role level (simulated).',
      channelScopeNote:
        'Fixture preview: Phase 0 evaluates guild-level bot roles. Per-channel overwrites are marked unknown.',
      permissions: [
        {
          key: 'application_commands',
          label: 'Slash command registration & responses',
          requiredForPhase0: true,
          status: 'granted',
          explanation:
            'Slash command interactions work without channel Send Messages.',
        },
        {
          key: 'view_channel',
          label: 'View Channel (guild baseline)',
          requiredForPhase0: false,
          status: 'missing',
          explanation:
            'Missing in this Birch fixture. Future channel diagnostics cannot inspect channel visibility.',
        },
        {
          key: 'channel_overwrites',
          label: 'Per-channel overwrite check (#workshop-ops)',
          requiredForPhase0: false,
          status: 'unknown',
          explanation:
            'Bot channel access could not be verified because View Channel is missing and Phase 0 does not evaluate channel overwrites.',
        },
      ],
    },
    module: {
      id: 'diagnostics',
      name: 'Diagnostics',
      enabled: true,
      description:
        'Read-only installation, authority, and permission diagnostics triggered by /intendant check or dashboard refresh.',
    },
    attention: [
      {
        id: 'birch-channel-access',
        severity: 'warning',
        title: 'Bot channel access could not be verified',
        affectedTarget: '#workshop-ops (Birch Workshop fixture)',
        checkedAt: '2026-12-04T19:38:00Z (simulated)',
        reason:
          'The bot role lacks View Channel at the server baseline, so future channel diagnostics cannot read channel configuration.',
        nextStep:
          'Grant View Channel to the bot role on Birch Workshop (do not grant Administrator unless explicitly testing broad access).',
      },
    ],
    auditEvents: [
      {
        id: 'fixture-birch-1',
        guildId: '200000000000000002',
        interactionId: '820000000000000001',
        source: 'interaction',
        action: 'Permission check requested (/intendant check)',
        actorUserId: '900000000000000003',
        actorLabel: 'Birch Manager (Fixture)',
        outcome: 'missing_permissions',
        summary:
          'Example audit record: Birch baseline View Channel permission missing.',
        detail: { fixture: true },
        createdAt: '2026-12-04T19:38:00Z (simulated)',
      },
    ],
  },
};
