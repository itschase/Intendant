import type {
  GuildDetail,
  GuildRolesResponse,
  GuildSummary,
  InstallUrlsResponse,
  SessionResponse,
} from '../../shared/types';
import { AdapterError, type IntendantAdapter } from '@/lib/data-adapter';
import {
  FIXTURE_GUILDS,
  FIXTURE_GUILD_DETAILS,
  FIXTURE_GUILD_ROLES,
  FIXTURE_PERSONAS,
  generateLargeFixtureRoles,
  type FixturePersonaId,
  type FixtureReviewState,
} from './fixture-data';

export class FixturePreviewAdapter implements IntendantAdapter {
  readonly mode = 'fixture' as const;
  readonly signInUrl = null;
  private personaId: FixturePersonaId;
  private reviewState: FixtureReviewState;

  constructor(
    personaId: FixturePersonaId = 'dual_operator',
    reviewState: FixtureReviewState = 'normal',
  ) {
    this.personaId = personaId;
    this.reviewState = reviewState;
  }

  async getSession(): Promise<SessionResponse> {
    if (this.reviewState === 'loading') {
      await new Promise(() => {});
    }
    const persona = FIXTURE_PERSONAS[this.personaId];
    return {
      authenticated: true,
      configured: false,
      user: persona.user,
      csrfToken: null,
    };
  }

  async getInstallUrls(guildId?: string): Promise<InstallUrlsResponse> {
    if (this.reviewState === 'loading') {
      await new Promise(() => {});
    }
    if (guildId) {
      if (this.reviewState === 'denied') {
        throw new AdapterError(
          403,
          'GUILD_ACCESS_DENIED',
          'Simulated revoked authority: cannot generate a server-specific install link.',
        );
      }
      const persona = FIXTURE_PERSONAS[this.personaId];
      if (!persona.allowedGuildIds.includes(guildId)) {
        throw new AdapterError(
          403,
          'GUILD_ACCESS_DENIED',
          'This persona does not have authority on the requested fixture server.',
        );
      }
    }
    return {
      configured: false,
      canGenerateInvite: false,
      guildId: guildId ?? null,
      integrationType: 0,
      scopes: ['bot', 'applications.commands'],
      adminUrl: null,
      limitedUrl: null,
      adminPermissionsBitfield: '8',
      limitedPermissionsBitfield: '1024',
      note: 'Live Discord invite links require DISCORD_CLIENT_ID on the Worker and are disabled in fixture preview.',
    };
  }

  async listGuilds(): Promise<GuildSummary[]> {
    if (this.reviewState === 'loading') {
      await new Promise(() => {});
    }
    if (this.reviewState === 'empty') {
      return [];
    }
    const persona = FIXTURE_PERSONAS[this.personaId];
    return FIXTURE_GUILDS.filter((g) => persona.allowedGuildIds.includes(g.id)).map(
      (g) =>
        this.reviewState === 'not_installed'
          ? {
              ...g,
              installationStatus: 'not_installed',
              diagnosticStatus: 'not_installed',
            }
          : g,
    );
  }

  async getGuildDetail(guildId: string): Promise<GuildDetail> {
    if (this.reviewState === 'loading') {
      await new Promise(() => {});
    }
    if (this.reviewState === 'denied') {
      throw new AdapterError(
        403,
        'GUILD_ACCESS_DENIED',
        'Simulated revoked authority: server-side verification denied access for this guild. Private settings and audit records are hidden.',
      );
    }
    if (this.reviewState === 'unavailable') {
      throw new AdapterError(
        503,
        'DISCORD_API_UNAVAILABLE',
        'Simulated Discord REST outage or rate limit: Intendant cannot verify current server authority and fails closed.',
      );
    }

    const persona = FIXTURE_PERSONAS[this.personaId];
    if (!persona.allowedGuildIds.includes(guildId)) {
      throw new AdapterError(
        403,
        'GUILD_ACCESS_DENIED',
        'This persona does not have authority on the requested fixture server.',
      );
    }

    const detail = FIXTURE_GUILD_DETAILS[guildId];
    if (!detail) {
      throw new AdapterError(403, 'GUILD_ACCESS_DENIED', 'Unknown fixture server.');
    }

    if (this.reviewState === 'not_installed') {
      return {
        ...detail,
        guild: {
          ...detail.guild,
          installationStatus: 'not_installed',
          diagnosticStatus: 'not_installed',
        },
        botAccess: {
          installationStatus: 'not_installed',
          hasAdministratorGrant: null,
          checkedAt: detail.botAccess.checkedAt,
          lastSuccessfulCheckAt: detail.botAccess.lastSuccessfulCheckAt,
          summary:
            'Simulated state: Intendant is not installed on this server yet.',
          permissions: [],
          channelScopeNote:
            'Bot is not present in this server, so permissions and roles cannot be inspected.',
        },
        installSupport: {
          canGenerateInvite: false,
          inviteUrl: null,
          adminInviteUrl: null,
          limitedInviteUrl: null,
          integrationType: 0,
          scopes: ['bot', 'applications.commands'],
          requestedPermissionsBitfield: '1024',
          requestedPermissionLabels: ['View Channel'],
          note: 'In production, Setup generates server-specific Discord invites here (Administrator or View Channel + slash commands). Opening an invite does not confirm installation until rechecked.',
        },
        attention: [
          {
            id: 'fixture-bot-not-installed',
            severity: 'error',
            title: 'Intendant is not installed on this server',
            affectedTarget: 'Server installation (simulated)',
            checkedAt: detail.botAccess.checkedAt,
            reason: 'Simulated check returned bot absent from this server.',
            nextStep: 'Open Setup to invite Intendant with minimal permissions, then recheck installation.',
          },
        ],
      };
    }

    return detail;
  }

  async getGuildRoles(guildId: string): Promise<GuildRolesResponse> {
    if (this.reviewState === 'loading') {
      await new Promise(() => {});
    }
    if (this.reviewState === 'denied') {
      throw new AdapterError(
        403,
        'GUILD_ACCESS_DENIED',
        'Simulated revoked authority: role inventory withheld.',
      );
    }
    if (this.reviewState === 'unavailable') {
      const detail = FIXTURE_GUILD_DETAILS[guildId] ?? FIXTURE_GUILD_DETAILS['100000000000000001'];
      return {
        guild: {
          id: detail.guild.id,
          name: detail.guild.name,
          iconHash: null,
        },
        checkedAt: '2026-12-04T19:45:00Z (simulated)',
        lastSuccessfulCheckAt: detail.botAccess.lastSuccessfulCheckAt,
        userAuthority: detail.userAuthority,
        installationStatus: 'unavailable',
        rateLimited: true,
        retryAfterSeconds: 12,
        statusMessage:
          'Simulated Discord rate limit (429, retry in ~12s). Previous successful check timestamp preserved.',
        botRoleContext: {
          botHasAdministrator: null,
          botHasManageRoles: null,
          botHasViewChannel: null,
          botHighestRoleId: null,
          botHighestRoleName: null,
          botHighestRolePosition: null,
          botRoleIds: [],
        },
        channelCoverage: {
          status: 'unknown',
          checkedVisibleChannels: 0,
          summary: 'Channel overwrites could not be checked during simulated rate limit.',
          unverifiedScopes: ['Rate limit prevented reading Discord channels.'],
        },
        roles: [],
      };
    }

    const persona = FIXTURE_PERSONAS[this.personaId];
    if (!persona.allowedGuildIds.includes(guildId)) {
      throw new AdapterError(
        403,
        'GUILD_ACCESS_DENIED',
        'This persona does not have authority on the requested fixture server.',
      );
    }

    const detail = FIXTURE_GUILD_DETAILS[guildId];
    if (!detail) {
      throw new AdapterError(403, 'GUILD_ACCESS_DENIED', 'Unknown fixture server.');
    }

    if (this.reviewState === 'not_installed') {
      return {
        guild: {
          id: detail.guild.id,
          name: detail.guild.name,
          iconHash: null,
        },
        checkedAt: detail.botAccess.checkedAt,
        lastSuccessfulCheckAt: detail.botAccess.lastSuccessfulCheckAt,
        userAuthority: detail.userAuthority,
        installationStatus: 'not_installed',
        rateLimited: false,
        retryAfterSeconds: null,
        statusMessage:
          'Intendant is not installed on this server yet, so Discord roles cannot be read.',
        botRoleContext: {
          botHasAdministrator: null,
          botHasManageRoles: null,
          botHasViewChannel: null,
          botHighestRoleId: null,
          botHighestRoleName: null,
          botHighestRolePosition: null,
          botRoleIds: [],
        },
        channelCoverage: {
          status: 'unavailable',
          checkedVisibleChannels: 0,
          summary: 'Bot is not installed; server roles and channel access cannot be checked.',
          unverifiedScopes: ['Bot not installed on this server.'],
        },
        roles: [],
      };
    }

    if (this.reviewState === 'large_roles') {
      return generateLargeFixtureRoles(detail.guild.id, detail.guild.name);
    }

    const roles = FIXTURE_GUILD_ROLES[guildId];
    if (!roles) {
      throw new AdapterError(403, 'GUILD_ACCESS_DENIED', 'Unknown fixture server.');
    }
    return roles;
  }

  async refreshDiagnostics(guildId: string): Promise<GuildDetail> {
    return this.getGuildDetail(guildId);
  }

  async setDiagnosticsEnabled(guildId: string): Promise<GuildDetail> {
    return this.getGuildDetail(guildId);
  }

  async signOut(): Promise<void> {
    // Non-operational in fixture preview
  }
}
