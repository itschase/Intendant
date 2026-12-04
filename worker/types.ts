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

export interface DiscordRoleTags {
  bot_id?: string;
  integration_id?: string;
  premium_subscriber?: null;
  subscription_listing_id?: string;
  available_for_purchase?: null;
  guild_connections?: null;
}

export interface DiscordRole {
  id: string;
  name: string;
  permissions: string;
  position: number;
  color?: number;
  hoist?: boolean;
  mentionable?: boolean;
  managed?: boolean;
  tags?: DiscordRoleTags;
}

export interface DiscordPermissionOverwrite {
  id: string;
  type: 0 | 1; // 0 = role, 1 = member
  allow: string;
  deny: string;
}

export interface DiscordChannel {
  id: string;
  name?: string;
  type: number;
  position?: number;
  parent_id?: string | null;
  permission_overwrites?: DiscordPermissionOverwrite[];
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
