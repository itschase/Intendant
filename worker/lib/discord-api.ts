import type {
  DiagnosticOverallStatus,
  InstallationStatus,
  PermissionDiagnosticItem,
  UserAuthorityReason,
} from '../../shared/types';
import type { DiscordGuild, DiscordMember, DiscordPartialGuild, DiscordUser, Env } from '../types';
import { isConfiguredValue } from './http';

const DISCORD_API_BASE = 'https://discord.com/api/v10';

export const DISCORD_PERMISSIONS = {
  ADMINISTRATOR: 1n << 3n,
  MANAGE_GUILD: 1n << 5n,
  VIEW_CHANNEL: 1n << 10n,
  SEND_MESSAGES: 1n << 11n,
  EMBED_LINKS: 1n << 14n,
  READ_MESSAGE_HISTORY: 1n << 16n,
} as const;

export type FetchLike = typeof fetch;

export class DiscordApiError extends Error {
  status: number;
  constructor(status: number, message: string) {
    super(message);
    this.status = status;
  }
}

function parsePermissionBits(raw: string | undefined): bigint {
  if (!raw || !/^\d+$/.test(raw)) return 0n;
  return BigInt(raw);
}

export function evaluateUserGuildAuthority(guild: DiscordPartialGuild): {
  authorized: boolean;
  reason: UserAuthorityReason;
} {
  if (guild.owner) {
    return { authorized: true, reason: 'owner' };
  }
  const bits = parsePermissionBits(guild.permissions);
  if ((bits & DISCORD_PERMISSIONS.ADMINISTRATOR) !== 0n) {
    return { authorized: true, reason: 'administrator' };
  }
  if ((bits & DISCORD_PERMISSIONS.MANAGE_GUILD) !== 0n) {
    return { authorized: true, reason: 'manage_guild' };
  }
  return { authorized: false, reason: 'revoked_or_missing' };
}

export function evaluatePermissionBitsForPhase0(
  effectiveBits: bigint,
): {
  hasAdministrator: boolean;
  diagnosticStatus: DiagnosticOverallStatus;
  permissions: PermissionDiagnosticItem[];
  summary: string;
} {
  const hasAdministrator = (effectiveBits & DISCORD_PERMISSIONS.ADMINISTRATOR) !== 0n;
  const hasViewChannel =
    hasAdministrator || (effectiveBits & DISCORD_PERMISSIONS.VIEW_CHANNEL) !== 0n;
  const hasReadHistory =
    hasAdministrator || (effectiveBits & DISCORD_PERMISSIONS.READ_MESSAGE_HISTORY) !== 0n;
  const hasSendMessages =
    hasAdministrator || (effectiveBits & DISCORD_PERMISSIONS.SEND_MESSAGES) !== 0n;
  const hasEmbedLinks =
    hasAdministrator || (effectiveBits & DISCORD_PERMISSIONS.EMBED_LINKS) !== 0n;

  const permissions: PermissionDiagnosticItem[] = [
    {
      key: 'application_commands',
      label: 'Slash command registration & responses',
      requiredForPhase0: true,
      status: 'granted',
      explanation:
        'Verified when Discord delivers signed interactions for /intendant check. Ephemeral replies do not require channel Send Messages.',
    },
    {
      key: 'view_channel',
      label: 'View Channel (guild baseline)',
      requiredForPhase0: false,
      status: hasViewChannel ? 'granted' : 'missing',
      explanation: hasViewChannel
        ? 'Granted at the guild role level. Channel-specific overwrites remain uninspected in Phase 0.'
        : 'Missing from guild-level roles. Future channel diagnostics will report unknown or inaccessible.',
    },
    {
      key: 'read_message_history',
      label: 'Read Message History (guild baseline)',
      requiredForPhase0: false,
      status: hasReadHistory ? 'granted' : 'missing',
      explanation: hasReadHistory
        ? 'Granted at the guild role level for future read checks.'
        : 'Not granted at the guild role level. Needed only if future features inspect message context.',
    },
    {
      key: 'send_messages',
      label: 'Send Messages (future modules)',
      requiredForPhase0: false,
      status: hasSendMessages ? 'granted' : 'missing',
      explanation: hasSendMessages
        ? 'Granted at the guild role level. Phase 0 /intendant check never posts to channels.'
        : 'Not granted. Phase 0 does not post to channels, so this is optional now.',
    },
    {
      key: 'embed_links',
      label: 'Embed Links (future modules)',
      requiredForPhase0: false,
      status: hasEmbedLinks ? 'granted' : 'missing',
      explanation: hasEmbedLinks
        ? 'Granted at the guild role level for future embed workflows.'
        : 'Not granted. Optional in Phase 0.',
    },
    {
      key: 'channel_overwrites',
      label: 'Per-channel overwrite check',
      requiredForPhase0: false,
      status: 'unknown',
      explanation:
        'Channel-specific overwrites and private thread visibility are not evaluated in Phase 0 and remain marked unknown.',
    },
  ];

  const missingRecommended = !hasViewChannel;
  const diagnosticStatus: DiagnosticOverallStatus = missingRecommended
    ? 'missing_permissions'
    : 'healthy';

  const summary = hasAdministrator
    ? 'Bot installed with broad Administrator permission. Intendant still checks human authority and channel scope separately.'
    : missingRecommended
      ? 'Bot installed, but baseline View Channel permission is missing at the guild role level.'
      : 'Bot installed with minimal Phase 0 permissions; guild-level baseline verified.';

  return {
    hasAdministrator,
    diagnosticStatus,
    permissions,
    summary,
  };
}

export async function exchangeDiscordCode(
  env: Env,
  code: string,
  codeVerifier: string,
  fetcher: FetchLike = fetch,
): Promise<{
  access_token: string;
  refresh_token?: string;
  expires_in: number;
  scope: string;
}> {
  if (!isConfiguredValue(env.DISCORD_CLIENT_ID) || !isConfiguredValue(env.DISCORD_CLIENT_SECRET) || !isConfiguredValue(env.DISCORD_REDIRECT_URI)) {
    throw new DiscordApiError(503, 'Discord OAuth is not configured');
  }
  const body = new URLSearchParams({
    client_id: env.DISCORD_CLIENT_ID,
    client_secret: env.DISCORD_CLIENT_SECRET,
    grant_type: 'authorization_code',
    code,
    redirect_uri: env.DISCORD_REDIRECT_URI,
    code_verifier: codeVerifier,
  });

  const resp = await fetcher(`${DISCORD_API_BASE}/oauth2/token`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: body.toString(),
    signal: AbortSignal.timeout(6000),
  });

  if (!resp.ok) {
    throw new DiscordApiError(resp.status, 'Failed to exchange Discord authorization code');
  }

  return (await resp.json()) as {
    access_token: string;
    refresh_token?: string;
    expires_in: number;
    scope: string;
  };
}

export async function fetchDiscordCurrentUser(
  accessToken: string,
  fetcher: FetchLike = fetch,
): Promise<DiscordUser> {
  const resp = await fetcher(`${DISCORD_API_BASE}/users/@me`, {
    headers: { Authorization: `Bearer ${accessToken}` },
    signal: AbortSignal.timeout(5000),
  });
  if (!resp.ok) {
    throw new DiscordApiError(resp.status, 'Failed to fetch Discord user identity');
  }
  return (await resp.json()) as DiscordUser;
}

export async function fetchUserGuildsLive(
  accessToken: string,
  fetcher: FetchLike = fetch,
): Promise<DiscordPartialGuild[]> {
  const resp = await fetcher(`${DISCORD_API_BASE}/users/@me/guilds?with_counts=false`, {
    headers: { Authorization: `Bearer ${accessToken}` },
    signal: AbortSignal.timeout(5000),
  });
  if (!resp.ok) {
    throw new DiscordApiError(resp.status, 'Failed to fetch current Discord guilds');
  }
  return (await resp.json()) as DiscordPartialGuild[];
}

export interface BotInspectionResult {
  installationStatus: InstallationStatus;
  diagnosticStatus: DiagnosticOverallStatus;
  hasAdministratorGrant: boolean | null;
  summary: string;
  permissions: PermissionDiagnosticItem[];
  guildNameFromBot: string | null;
  guildIconFromBot: string | null;
}

export async function inspectBotInstallation(
  env: Env,
  guildId: string,
  fetcher: FetchLike = fetch,
  timeoutMs = 3500,
): Promise<BotInspectionResult> {
  if (!isConfiguredValue(env.DISCORD_BOT_TOKEN)) {
    return {
      installationStatus: 'unknown',
      diagnosticStatus: 'unknown',
      hasAdministratorGrant: null,
      summary: 'Bot token is not configured in this Worker environment; installation state is unknown.',
      permissions: [],
      guildNameFromBot: null,
      guildIconFromBot: null,
    };
  }

  try {
    const guildResp = await fetcher(`${DISCORD_API_BASE}/guilds/${guildId}`, {
      headers: { Authorization: `Bot ${env.DISCORD_BOT_TOKEN}` },
      signal: AbortSignal.timeout(timeoutMs),
    });

    if (guildResp.status === 403 || guildResp.status === 404) {
      return {
        installationStatus: 'not_installed',
        diagnosticStatus: 'not_installed',
        hasAdministratorGrant: null,
        summary: 'Intendant bot is not installed on this Discord server (or access was removed).',
        permissions: [],
        guildNameFromBot: null,
        guildIconFromBot: null,
      };
    }

    if (!guildResp.ok) {
      return {
        installationStatus: 'unavailable',
        diagnosticStatus: 'unavailable',
        hasAdministratorGrant: null,
        summary: `Discord REST API returned HTTP ${guildResp.status}; failing closed until availability returns.`,
        permissions: [],
        guildNameFromBot: null,
        guildIconFromBot: null,
      };
    }

    const guild = (await guildResp.json()) as DiscordGuild;
    const memberResp = await fetcher(`${DISCORD_API_BASE}/guilds/${guildId}/members/@me`, {
      headers: { Authorization: `Bot ${env.DISCORD_BOT_TOKEN}` },
      signal: AbortSignal.timeout(timeoutMs),
    });

    if (!memberResp.ok) {
      return {
        installationStatus: 'unavailable',
        diagnosticStatus: 'unavailable',
        hasAdministratorGrant: null,
        summary: `Could not read bot member roles (HTTP ${memberResp.status}); permissions cannot be verified.`,
        permissions: [],
        guildNameFromBot: guild.name,
        guildIconFromBot: guild.icon,
      };
    }

    const member = (await memberResp.json()) as DiscordMember;
    let effectiveBits = 0n;
    const roleMap = new Map(guild.roles.map((r) => [r.id, r]));
    const everyoneRole = roleMap.get(guild.id);
    if (everyoneRole) {
      effectiveBits |= parsePermissionBits(everyoneRole.permissions);
    }
    for (const roleId of member.roles) {
      const role = roleMap.get(roleId);
      if (role) {
        effectiveBits |= parsePermissionBits(role.permissions);
      }
    }
    if (member.permissions) {
      effectiveBits |= parsePermissionBits(member.permissions);
    }

    const evaluated = evaluatePermissionBitsForPhase0(effectiveBits);
    return {
      installationStatus: 'installed',
      diagnosticStatus: evaluated.diagnosticStatus,
      hasAdministratorGrant: evaluated.hasAdministrator,
      summary: evaluated.summary,
      permissions: evaluated.permissions,
      guildNameFromBot: guild.name,
      guildIconFromBot: guild.icon,
    };
  } catch {
    return {
      installationStatus: 'unavailable',
      diagnosticStatus: 'unavailable',
      hasAdministratorGrant: null,
      summary: 'Timed out or failed reaching Discord REST API; installation status marked unavailable.',
      permissions: [],
      guildNameFromBot: null,
      guildIconFromBot: null,
    };
  }
}
