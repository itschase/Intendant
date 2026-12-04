import type {
  GuildDetail,
  GuildRolesResponse,
  GuildSummary,
  InstallUrlsResponse,
  SessionResponse,
} from '../../shared/types';

export type ApiErrorCode =
  | 'UNAUTHENTICATED'
  | 'BOT_ADMINISTRATOR_REQUIRED'
  | 'DISCORD_SESSION_REVOKED'
  | 'GUILD_ACCESS_DENIED'
  | 'DISCORD_API_UNAVAILABLE'
  | 'DISCORD_AUTHORITY_UNAVAILABLE'
  | 'OAUTH_NOT_CONFIGURED'
  | 'UNKNOWN';

export class AdapterError extends Error {
  status: number;
  code: ApiErrorCode;

  constructor(status: number, code: ApiErrorCode, message: string) {
    super(message);
    this.status = status;
    this.code = code;
  }
}

export interface IntendantAdapter {
  readonly mode: 'live' | 'fixture';
  readonly signInUrl: string | null;
  getSession(): Promise<SessionResponse>;
  getInstallUrls(guildId?: string): Promise<InstallUrlsResponse>;
  listGuilds(serverId?: string): Promise<GuildSummary[]>;
  getGuildDetail(guildId: string): Promise<GuildDetail>;
  getGuildRoles(guildId: string): Promise<GuildRolesResponse>;
  refreshDiagnostics(guildId: string): Promise<GuildDetail>;
  setDiagnosticsEnabled(guildId: string, enabled: boolean): Promise<GuildDetail>;
  signOut(): Promise<void>;
}
