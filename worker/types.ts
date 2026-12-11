import type { AnnouncementGateway } from './lib/announcement-gateway';

export interface Env {
  GATEWAY_TOKEN?: string;
  REQUIRE_BOT_ADMINISTRATOR?: string;
  ANNOUNCEMENT_GATEWAY?: DurableObjectNamespace<AnnouncementGateway>;
  COMMUNITY_GATEWAY_SCOPE?: string;
  COMMUNITY_GATEWAY_GUILD_ID?: string;
  COMMUNITY_GATEWAY_GUILD_IDS?: string;
  DB: D1Database;
  COMMUNITY_INGEST_ROOT?: string;
  COMMUNITY_INGEST_PREVIOUS_ROOT?: string;
  COMMUNITY_ANNOUNCEMENTS_ENABLED?: string;
  STUDIO_SCHEDULE_DELIVERY_ENABLED?: string;
  COMMUNITY_AUTO_ROLES_ENABLED?: string;
  COMMUNITY_PERSISTENT_ROLES_ENABLED?: string;
  COMMUNITY_REACTION_ROLES_ENABLED?: string;
  COMMUNITY_STICKY_MESSAGES_ENABLED?: string;
  COMMUNITY_CHANNEL_AUTOMATION_CHANNELS?: string;
  COMMUNITY_COUNTER_REFRESH_ENABLED?: string;
  COMMUNITY_MAINTENANCE_ENABLED?: string;
  ASSETS?: Fetcher;
  IMAGES?: ImagesBinding;
  DISCORD_CLIENT_ID?: string;
  DISCORD_CLIENT_SECRET?: string;
  DISCORD_PUBLIC_KEY?: string;
  DISCORD_BOT_TOKEN?: string;
  DISCORD_REDIRECT_URI?: string;
  APP_ORIGIN?: string;
  SESSION_SECRET?: string;
  TOKEN_ENCRYPTION_KEY?: string;
  TWITCH_CLIENT_ID?: string;
  TWITCH_CLIENT_SECRET?: string;
  TWITCH_EVENTSUB_SECRET?: string;
  CREATOR_INSTAGRAM_GUILD_ID?: string;
  CREATOR_INSTAGRAM_USERNAME?: string;
  CREATOR_INSTAGRAM_ACCESS_TOKEN?: string;
  CREATOR_INSTAGRAM_GRAPH_VERSION?: string;
  YOUTUBE_PUBSUB_SECRET?: string;
  KICK_CLIENT_ID?: string;
  KICK_CLIENT_SECRET?: string;
  KICK_WEBHOOK_PUBLIC_KEY?: string;
  MASTER_ADMINISTRATOR?: string;
  TURNSTILE_SITE_KEY?: string;
  TURNSTILE_SECRET_KEY?: string;
  SITE_ACCESS_ENFORCEMENT?: string;
  SITE_RELEASE_PUBLISHER?: Fetcher;
  SITE_PRIMARY_ORIGIN?: string;
  SITE_FALLBACK_ORIGIN?: string;
  CF_PAGES_ACCOUNT_ID?: string;
  CF_PAGES_PROJECT_NAME?: string;
  CF_PAGES_DEPLOY_TOKEN?: string;
}

export interface DiscordUser {
  id: string;
  username: string;
  global_name?: string | null;
  avatar?: string | null;
  banner?: string | null;
  accent_color?: number | null;
  bot?: boolean;
  avatar_decoration_data?: {
    asset?: string;
    sku_id?: string;
  } | null;
}

export interface DiscordPartialGuild {
  id: string;
  name: string;
  icon: string | null;
  banner?: string | null;
  splash?: string | null;
  owner: boolean;
  permissions: string;
}

export interface DiscordGuild {
  id: string;
  name: string;
  icon: string | null;
  banner?: string | null;
  splash?: string | null;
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

export interface DiscordRoleColors {
  primary_color: number;
  secondary_color?: number | null;
  tertiary_color?: number | null;
}

export interface DiscordRole {
  id: string;
  name: string;
  permissions: string;
  position: number;
  color?: number;
  colors?: DiscordRoleColors | null;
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
  nick?: string | null;
  avatar?: string | null;
  banner?: string | null;
  bio?: string | null;
  roles: string[];
  joined_at?: string | null;
  pending?: boolean;
  communication_disabled_until?: string | null;
  permissions?: string;
}

export interface DiscordAuditLogEntry {
  id: string;
  action_type: number;
  user_id?: string | null;
  target_id?: string | null;
  reason?: string;
  changes?: unknown;
}

export interface DiscordAuditLogPayload {
  audit_log_entries?: DiscordAuditLogEntry[];
  users?: DiscordUser[];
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
