import type { GuildDetail, GuildSummary, SessionResponse } from '../../shared/types';
import { AdapterError, type IntendantAdapter } from '@/lib/data-adapter';
import {
  FIXTURE_GUILDS,
  FIXTURE_GUILD_DETAILS,
  FIXTURE_PERSONAS,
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

  async listGuilds(): Promise<GuildSummary[]> {
    if (this.reviewState === 'loading') {
      await new Promise(() => {});
    }
    if (this.reviewState === 'empty') {
      return [];
    }
    const persona = FIXTURE_PERSONAS[this.personaId];
    return FIXTURE_GUILDS.filter((g) => persona.allowedGuildIds.includes(g.id));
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
        'Simulated Discord REST outage: Intendant cannot verify current server authority and fails closed.',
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
    return detail;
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
