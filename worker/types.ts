export interface Env {
  DB: D1Database;
  ASSETS?: Fetcher;
  DISCORD_CLIENT_ID?: string;
  DISCORD_CLIENT_SECRET?: string;
  DISCORD_PUBLIC_KEY?: string;
  DISCORD_BOT_TOKEN?: string;
  DISCORD_REDIRECT_URI?: string;
  APP_ORIGIN?: string;
  SESSION_SECRET?: string;
  TOKEN_ENCRYPTION_KEY?: string;
}

export interface DiscordUser {
  id: string;
  username: string;
  global_name?: string | null;
  avatar?: string | null;
}

export interface DiscordPartialGuild {
  id: string;
  name: string;
  icon: string | null;
  owner: boolean;
  permissions: string;
}

export interface DiscordGuild {
  id: string;
  name: string;
  icon: string | null;
  owner_id: string;
  roles: DiscordRole[];
}

export interface DiscordRole {
  id: string;
  name: string;
  permissions: string;
  position: number;
  managed?: boolean;
}

export interface DiscordMember {
  user?: DiscordUser;
  roles: string[];
  permissions?: string;
}

export interface SessionRow {
  id: string;
  user_id: string;
  username: string;
  global_name: string | null;
  avatar_hash: string | null;
  access_token_encrypted: string;
  refresh_token_encrypted: string | null;
  token_expires_at: number;
  csrf_token_hash: string;
  expires_at: number;
  revoked_at: number | null;
}
