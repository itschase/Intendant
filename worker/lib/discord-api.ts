import type {
  DiagnosticOverallStatus,
  DiscordNativeAuditEntry,
  DiscordNativeAuditResponse,
  GuildDetail,
  GuildInstallSupport,
  GuildRolesResponse,
  InstallationStatus,
  InstallUrlsResponse,
  PermissionDiagnosticItem,
  UserAuthorityReason,
} from '../../shared/types';
import type {
  DiscordAuditLogPayload,
  DiscordChannel,
  DiscordGuild,
  DiscordMember,
  DiscordPartialGuild,
  DiscordRole,
  DiscordUser,
  Env,
} from '../types';
import { isConfiguredValue, isValidSnowflake } from './http';
import { buildGuildRolesInspection, compareRolesHighestFirst, parseRawBits, readRolePermissionDelta } from './roles';

const DISCORD_API_BASE = 'https://discord.com/api/v10';
const DISCORD_EPOCH_MS = 1420070400000n;

/** Retry only the explicitly selected Discord GETs, within one small time budget. */
export async function fetchDiscordReadWithRetry(
  url: string,
  headers: HeadersInit,
  fetcher: FetchLike,
  budgetMs = 4100,
): Promise<Response> {
  const deadline = Date.now() + budgetMs;
  for (let attempt = 0; ; attempt++) {
    let response: Response | undefined;
    try {
      response = await fetcher(url, { headers, signal: AbortSignal.timeout(Math.max(1, Math.min(2500, deadline - Date.now()))) });
    } catch (error) {
      if (attempt >= 2 || deadline - Date.now() < 350) throw error;
    }
    if (response && ![429, 500, 502, 503, 504].includes(response.status)) return response;
    if (attempt >= 2 && response) return response;

    let delay = attempt === 0 ? 140 : 330;
    if (response?.status === 429) {
      const retryAfter = await discordRetryDelay(response);
      // If Discord does not give a safe retry window, let the caller display a recoverable state.
      if (retryAfter === null) return response;
      delay = Math.max(retryAfter, 100);
    }
    if (deadline - Date.now() < delay + 300) {
      if (response) return response;
      throw new DiscordApiError(503, 'Discord timed out during verification');
    }
    if (response?.body) void response.body.cancel().catch(() => {});
    await new Promise<void>((resolve) => setTimeout(resolve, delay));
  }
}

async function discordRetryDelay(response: Response): Promise<number | null> {
  const header = response.headers.get('retry-after');
  if (header?.trim()) {
    const seconds = Number(header);
    if (Number.isFinite(seconds) && seconds >= 0) return Math.ceil(seconds * 1000);
  }
  try {
    const body = await response.clone().json() as { retry_after?: number };
    return typeof body.retry_after === 'number' && Number.isFinite(body.retry_after) && body.retry_after >= 0
      ? Math.ceil(body.retry_after * 1000) : null;
  } catch {
    return null;
  }
}

export async function discordRetryAfterSeconds(response: Response): Promise<number | null> {
  const delay = await discordRetryDelay(response);
  return delay === null ? null : Math.ceil(delay / 1000);
}

export const DISCORD_PERMISSIONS = {
  ADMINISTRATOR: 1n << 3n,
  MANAGE_GUILD: 1n << 5n,
  VIEW_AUDIT_LOG: 1n << 7n,
  VIEW_CHANNEL: 1n << 10n,
  SEND_MESSAGES: 1n << 11n,
  EMBED_LINKS: 1n << 14n,
  ATTACH_FILES: 1n << 15n,
  READ_MESSAGE_HISTORY: 1n << 16n,
  MANAGE_WEBHOOKS: 1n << 29n,
  SEND_MESSAGES_IN_THREADS: 1n << 38n,
} as const;

export const DISCORD_INVITE_ADMIN_PERMISSIONS = '8'; // ADMINISTRATOR
export const DISCORD_INSTALL_SCOPES = ['bot', 'applications.commands'] as const;

export function buildDiscordInstallUrl(
  clientId: string,
  options: { guildId?: string | null },
): string {
  const invite = new URL('https://discord.com/oauth2/authorize');
  invite.searchParams.set('client_id', clientId);
  invite.searchParams.set('integration_type', '0');
  invite.searchParams.set('scope', DISCORD_INSTALL_SCOPES.join(' '));
  invite.searchParams.set('permissions', DISCORD_INVITE_ADMIN_PERMISSIONS);
  if (options.guildId) {
    invite.searchParams.set('guild_id', options.guildId);
    invite.searchParams.set('disable_guild_select', 'true');
  }
  return invite.toString();
}

export function buildInstallUrlsResponse(
  env: Env,
  guildId: string | null = null,
): InstallUrlsResponse {
  if (!isConfiguredValue(env.DISCORD_CLIENT_ID)) {
    return {
      configured: false,
      canGenerateInvite: false,
      guildId,
      integrationType: 0,
      scopes: [...DISCORD_INSTALL_SCOPES],
      adminUrl: null,
      adminPermissionsBitfield: DISCORD_INVITE_ADMIN_PERMISSIONS,
      note: 'Install links require DISCORD_CLIENT_ID to be configured on this Worker.',
    };
  }

  return {
    configured: true,
    canGenerateInvite: true,
    guildId,
    integrationType: 0,
    scopes: [...DISCORD_INSTALL_SCOPES],
    adminUrl: buildDiscordInstallUrl(env.DISCORD_CLIENT_ID, {
      guildId,
    }),
    adminPermissionsBitfield: DISCORD_INVITE_ADMIN_PERMISSIONS,
    note: guildId
      ? 'Targets this verified server directly. Administrator is required; Discord role hierarchy still applies. Opening the consent screen does not mark the bot installed until Discord confirms it.'
      : 'Opens Discord’s server picker so you can choose a server to add Intendant to. Opening the consent screen does not mark the bot installed until Discord confirms it.',
  };
}

export function buildGuildInstallSupport(
  env: Env,
  guildId: string,
): GuildInstallSupport {
  const urls = buildInstallUrlsResponse(env, guildId);
  return {
    canGenerateInvite: urls.canGenerateInvite,
    inviteUrl: urls.adminUrl,
    adminInviteUrl: urls.adminUrl,
    integrationType: 0,
    scopes: urls.scopes,
    requestedPermissionsBitfield: DISCORD_INVITE_ADMIN_PERMISSIONS,
    requestedPermissionLabels: ['Administrator'],
    note: urls.note,
  };
}

export function isValidCdnHash(hash: string | null | undefined): hash is string {
  return typeof hash === 'string' && /^(?:a_)?[a-f0-9]{16,64}$/i.test(hash);
}

export function buildGuildBannerCdnUrl(guildId: string, bannerHash: string | null | undefined): string | null {
  if (!isValidSnowflake(guildId) || !isValidCdnHash(bannerHash)) return null;
  const ext = bannerHash.startsWith('a_') ? 'gif' : 'webp';
  return `https://cdn.discordapp.com/banners/${guildId}/${bannerHash}.${ext}?size=600`;
}

export function buildGuildSplashCdnUrl(guildId: string, splashHash: string | null | undefined): string | null {
  if (!isValidSnowflake(guildId) || !isValidCdnHash(splashHash)) return null;
  return `https://cdn.discordapp.com/splashes/${guildId}/${splashHash}.webp?size=600`;
}

export function buildGuildIconCdnUrl(guildId: string, iconHash: string | null | undefined): string | null {
  if (!isValidSnowflake(guildId) || !isValidCdnHash(iconHash)) return null;
  const ext = iconHash.startsWith('a_') ? 'gif' : 'webp';
  return `https://cdn.discordapp.com/icons/${guildId}/${iconHash}.${ext}?size=128`;
}

export function snowflakeToIsoString(snowflake: string): string {
  if (!isValidSnowflake(snowflake)) return new Date(0).toISOString();
  const id = BigInt(snowflake);
  const timestampMs = Number((id >> 22n) + DISCORD_EPOCH_MS);
  return new Date(timestampMs).toISOString();
}

export function parseRetryAfterSeconds(headers: Headers): number | null {
  const raw = headers.get('retry-after');
  if (!raw) return null;
  const parsed = Number.parseFloat(raw);
  if (!Number.isFinite(parsed) || parsed < 0) return null;
  return Math.ceil(parsed);
}

export type FetchLike = typeof fetch;

export class DiscordApiError extends Error {
  status: number;
  retryAfterSeconds: number | null;
  constructor(status: number, message: string, retryAfterSeconds: number | null = null) {
    super(message);
    this.status = status;
    this.retryAfterSeconds = retryAfterSeconds;
  }
}

function parsePermissionBits(raw: string | undefined): bigint {
  if (!raw || !/^\d+$/.test(raw)) return 0n;
  return BigInt(raw);
}

/** Predict a new member's visibility before any extra roles or member overrides apply. */
export function defaultMemberCanViewChannel(guild:DiscordGuild,channel:DiscordChannel):boolean|undefined {
  const raw=guild.roles?.find(role=>role.id===guild.id)?.permissions;
  if (!raw || !/^\d+$/.test(raw) || !Array.isArray(channel.permission_overwrites)) return;
  let permissions=parsePermissionBits(raw);
  if (permissions & DISCORD_PERMISSIONS.ADMINISTRATOR) return true;
  const everyone=channel.permission_overwrites.find(overwrite=>overwrite.type===0&&overwrite.id===guild.id);
  if(everyone) permissions=(permissions & ~parsePermissionBits(everyone.deny)) | parsePermissionBits(everyone.allow);
  return Boolean(permissions & DISCORD_PERMISSIONS.VIEW_CHANNEL);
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
      key: 'administrator',
      label: 'Administrator',
      requiredForPhase0: true,
      status: hasAdministrator ? 'granted' : 'missing',
      explanation: 'Intendant requires Administrator to manage the server. Discord role hierarchy still applies.',
    },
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
      status: hasViewChannel ? 'granted' : 'missing',
      explanation: hasViewChannel
        ? 'Granted at the server role level. Visible channel overwrites are checked on Roles & Permissions.'
        : 'Missing from server-level roles. Channel visibility checks will report unavailable until granted.',
    },
    {
      key: 'read_message_history',
      label: 'Read Message History (server baseline)',
      requiredForPhase0: false,
      status: hasReadHistory ? 'granted' : 'missing',
      explanation: hasReadHistory
        ? 'Granted at the server role level.'
        : 'Not granted at the server role level. Only needed if later features inspect channel history.',
    },
    {
      key: 'send_messages',
      label: 'Send Messages (optional)',
      requiredForPhase0: false,
      status: hasSendMessages ? 'granted' : 'missing',
      explanation: hasSendMessages
        ? 'Granted at the server role level. Diagnostic checks never post messages to channels.'
        : 'Not granted. Diagnostic checks reply privately and never post to channels.',
    },
    {
      key: 'embed_links',
      label: 'Embed Links (optional)',
      requiredForPhase0: false,
      status: hasEmbedLinks ? 'granted' : 'missing',
      explanation: hasEmbedLinks
        ? 'Granted at the server role level.'
        : 'Not granted. Optional for read-only diagnostics.',
    },
    {
      key: 'channel_overwrites',
      label: 'Per-channel overwrites',
      requiredForPhase0: false,
      status: 'unknown',
      explanation:
        'Visible channel overwrites are inspected on Roles & Permissions; private threads remain marked unknown.',
    },
  ];

  const missingRecommended = !hasAdministrator;
  const diagnosticStatus: DiagnosticOverallStatus = missingRecommended
    ? 'missing_permissions'
    : 'healthy';

  const summary = hasAdministrator
    ? 'Discord verified Administrator for Intendant. Dashboard access and role hierarchy are checked separately.'
    : 'Intendant is installed, but Administrator is required. Restore it in Discord, then recheck.';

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
  timeoutMs = 5000,
): Promise<DiscordUser> {
  const resp = await fetcher(`${DISCORD_API_BASE}/users/@me`, {
    headers: { Authorization: `Bearer ${accessToken}` },
    signal: AbortSignal.timeout(timeoutMs),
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
  const resp = await fetchDiscordReadWithRetry(DISCORD_API_BASE + '/users/@me/guilds?with_counts=false',
    { Authorization: 'Bearer ' + accessToken }, fetcher);
  if (!resp.ok) {
    throw new DiscordApiError(
      resp.status,
      resp.status === 429
        ? 'Discord rate-limited server authorization checks'
        : 'Failed to fetch current Discord guilds',
      resp.status === 429 ? await discordRetryAfterSeconds(resp) : null,
    );
  }
  const guilds: unknown = await resp.json();
  if (!Array.isArray(guilds) || !guilds.every((guild) =>
    guild && typeof guild.id === 'string' && typeof guild.name === 'string' &&
    typeof guild.owner === 'boolean' && (guild.owner || typeof guild.permissions === 'string')
  )) {
    throw new DiscordApiError(502, 'Discord returned an invalid server list');
  }
  return guilds as DiscordPartialGuild[];
}

/** Membership for the installed-server home. Never use this list to authorize a viewer. */
export async function fetchBotGuildMembership(
  env: Env,
  fetcher: FetchLike,
): Promise<{ ids: Set<string>; complete: boolean }> {
  const ids = new Set<string>();
  if (!isConfiguredValue(env.DISCORD_BOT_TOKEN)) return { ids, complete: false };

  let after: string | undefined;
  const deadline = Date.now() + 3200;
  try {
    for (let page = 0; page < 3 && deadline - Date.now() >= 350; page++) {
      const query = new URLSearchParams({ with_counts: 'false', limit: '200' });
      if (after) query.set('after', after);
      const response = await fetchDiscordReadWithRetry(DISCORD_API_BASE + '/users/@me/guilds?' + query,
        { Authorization: 'Bot ' + env.DISCORD_BOT_TOKEN }, fetcher, deadline - Date.now());
      if (!response.ok) return { ids, complete: false };
      const result = await response.json() as unknown;
      if (!Array.isArray(result) || result.length > 200) return { ids, complete: false };
      const next = new Set<string>();
      for (const raw of result as Array<{ id?: unknown } | null>) {
        if (!raw || typeof raw.id !== 'string' || !isValidSnowflake(raw.id) || ids.has(raw.id) || next.has(raw.id) ||
            (after && BigInt(raw.id) <= BigInt(after))) return { ids, complete: false };
        next.add(raw.id);
      }
      for (const id of next) ids.add(id);
      if (next.size < 200) return { ids, complete: true };
      after = Array.from(next).reduce((highest, id) => BigInt(id) > BigInt(highest) ? id : highest, '0');
    }
  } catch {
    // A failed membership read neither grants authority nor marks unseen servers as absent.
  }
  return { ids, complete: false };
}

export async function fetchManageableGuildViaBot(
  env: Env,
  guildId: string,
  userId: string,
  fetcher: FetchLike,
): Promise<DiscordPartialGuild | null> {
  if (!isConfiguredValue(env.DISCORD_BOT_TOKEN)) return null;
  const headers = { Authorization: 'Bot ' + env.DISCORD_BOT_TOKEN };
  const [guildResponse, memberResponse] = await Promise.all([
    fetchDiscordReadWithRetry(DISCORD_API_BASE + '/guilds/' + guildId, headers, fetcher),
    fetchDiscordReadWithRetry(DISCORD_API_BASE + '/guilds/' + guildId + '/members/' + userId, headers, fetcher),
  ]);
  for (const response of [guildResponse, memberResponse]) {
    if (!response.ok && ![403, 404].includes(response.status)) {
      throw new DiscordApiError(response.status, 'Discord could not verify this server',
        response.status === 429 ? await discordRetryAfterSeconds(response) : null);
    }
  }
  if (!guildResponse.ok || !memberResponse.ok) return null;
  const guild = (await guildResponse.json()) as DiscordGuild;
  const member = (await memberResponse.json()) as DiscordMember;
  if (guild.id !== guildId || member.user?.id !== userId || !Array.isArray(member.roles) ||
      !Array.isArray(guild.roles) || typeof guild.name !== 'string') {
    throw new DiscordApiError(502, 'Discord returned incomplete server membership');
  }
  const roleIds = new Set([guildId, ...member.roles]);
  let permissions = 0n;
  for (const role of guild.roles) {
    if (roleIds.has(role.id)) permissions |= parsePermissionBits(role.permissions);
  }
  const partial: DiscordPartialGuild = {
    id: guild.id,
    name: guild.name,
    icon: guild.icon,
    banner: guild.banner ?? null,
    splash: guild.splash ?? null,
    owner: guild.owner_id === userId,
    permissions: permissions.toString(),
  };
  return evaluateUserGuildAuthority(partial).authorized ? partial : null;
}

export interface BotInspectionResult {
  installationStatus: InstallationStatus;
  diagnosticStatus: DiagnosticOverallStatus;
  hasAdministratorGrant: boolean | null;
  summary: string;
  permissions: PermissionDiagnosticItem[];
  roleHierarchy?: GuildDetail['botAccess']['roleHierarchy'];
  observedBotProfile?: Pick<DiscordMember, 'nick' | 'bio' | 'avatar' | 'banner'>;
  guildNameFromBot: string | null;
  guildIconFromBot: string | null;
  guildBannerFromBot: string | null;
  guildSplashFromBot: string | null;
}

export async function inspectBotInstallation(
  env: Env,
  guildId: string,
  fetcher: FetchLike = fetch,
  timeoutMs = 3500,
  includeBotProfile = false,
): Promise<BotInspectionResult> {
  if (!isConfiguredValue(env.DISCORD_BOT_TOKEN) || !isConfiguredValue(env.DISCORD_CLIENT_ID)) {
    return {
      installationStatus: 'unknown',
      diagnosticStatus: 'unknown',
      hasAdministratorGrant: null,
      summary: 'Bot token is not configured in this Worker environment; installation state is unknown.',
      permissions: [],
      guildNameFromBot: null,
      guildIconFromBot: null,
      guildBannerFromBot: null,
      guildSplashFromBot: null,
    };
  }

  try {
    const headers = { Authorization: 'Bot ' + env.DISCORD_BOT_TOKEN };
    const guildResp = await fetchDiscordReadWithRetry(DISCORD_API_BASE + '/guilds/' + guildId, headers, fetcher, timeoutMs);

    if (guildResp.status === 403 || guildResp.status === 404) {
      return {
        installationStatus: 'not_installed',
        diagnosticStatus: 'not_installed',
        hasAdministratorGrant: null,
        summary: 'Intendant bot is not installed on this Discord server (or access was removed).',
        permissions: [],
        guildNameFromBot: null,
        guildIconFromBot: null,
        guildBannerFromBot: null,
        guildSplashFromBot: null,
      };
    }

    if (guildResp.status === 429) {
      const retryAfter = await discordRetryAfterSeconds(guildResp);
      return {
        installationStatus: 'unavailable',
        diagnosticStatus: 'unavailable',
        hasAdministratorGrant: null,
        summary: retryAfter
          ? `Discord rate-limited bot inspection (retry in ~${retryAfter}s); previous checks may be stale.`
          : 'Discord rate-limited bot inspection; failing closed until rate limit clears.',
        permissions: [],
        guildNameFromBot: null,
        guildIconFromBot: null,
        guildBannerFromBot: null,
        guildSplashFromBot: null,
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
        guildBannerFromBot: null,
        guildSplashFromBot: null,
      };
    }

    const guild = (await guildResp.json()) as DiscordGuild;
    const memberResp = await fetchDiscordReadWithRetry(
      DISCORD_API_BASE + '/guilds/' + guildId + '/members/' + env.DISCORD_CLIENT_ID, headers, fetcher, timeoutMs,
    );

    if (!memberResp.ok) {
      const retryAfter = memberResp.status === 429 ? await discordRetryAfterSeconds(memberResp) : null;
      return {
        installationStatus: 'unavailable',
        diagnosticStatus: 'unavailable',
        hasAdministratorGrant: null,
        summary:
          memberResp.status === 429 && retryAfter
            ? `Discord rate-limited bot member lookup (retry in ~${retryAfter}s); permissions cannot be verified.`
            : `Could not read bot member roles (HTTP ${memberResp.status}); permissions cannot be verified.`,
        permissions: [],
        guildNameFromBot: guild.name,
        guildIconFromBot: guild.icon,
        guildBannerFromBot: guild.banner ?? null,
        guildSplashFromBot: guild.splash ?? null,
      };
    }

    const member = (await memberResp.json()) as DiscordMember;
    if (env.REQUIRE_BOT_ADMINISTRATOR === 'true' &&
        (guild.id !== guildId || (member.user?.id && member.user.id !== env.DISCORD_CLIENT_ID) || !Array.isArray(member.roles))) {
      throw new Error('Discord returned mismatched bot membership.');
    }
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
    const rankedRoles = guild.roles
      .filter((role) => role.id !== guild.id)
      .sort(compareRolesHighestFirst);
    const botRoleIds = new Set(member.roles);
    const highestBotRoleIndex = rankedRoles.findIndex((role) => botRoleIds.has(role.id));
    const highestBotRole = rankedRoles[highestBotRoleIndex] ?? everyoneRole;
    const highestServerRole = rankedRoles[0] ?? everyoneRole;
    const hasCompleteRoleList = member.roles.every((id) => roleMap.has(id));
    const verificationIncomplete = env.REQUIRE_BOT_ADMINISTRATOR === 'true' && (!hasCompleteRoleList || !everyoneRole) && !evaluated.hasAdministrator;
    const roleHierarchy = hasCompleteRoleList && highestBotRole && highestServerRole
      ? {
          highestBotRoleName: highestBotRole.name,
          highestServerRoleName: highestServerRole.name,
          rolesAboveBot: highestBotRoleIndex < 0 ? rankedRoles.length : highestBotRoleIndex,
        }
      : undefined;
    return {
      installationStatus: 'installed',
      diagnosticStatus: verificationIncomplete ? 'unknown' : evaluated.diagnosticStatus,
      hasAdministratorGrant: verificationIncomplete ? null : evaluated.hasAdministrator,
      summary: verificationIncomplete ? 'Discord returned an incomplete role list. Recheck permissions.' : evaluated.summary,
      permissions: evaluated.permissions,
      roleHierarchy,
      ...(includeBotProfile ? { observedBotProfile: { nick: member.nick, bio: member.bio, avatar: member.avatar, banner: member.banner } } : {}),
      guildNameFromBot: guild.name,
      guildIconFromBot: guild.icon,
      guildBannerFromBot: guild.banner ?? null,
      guildSplashFromBot: guild.splash ?? null,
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
      guildBannerFromBot: null,
      guildSplashFromBot: null,
    };
  }
}

export async function fetchGuildRolesInspection(
  env: Env,
  params: {
    guild: DiscordPartialGuild;
    viewerUserId: string;
    viewerAuthorityReason: UserAuthorityReason;
    lastSuccessfulCheckAt: string | null;
  },
  fetcher: FetchLike = fetch,
  timeoutMs = 4000,
): Promise<GuildRolesResponse> {
  const checkedAt = new Date().toISOString();
  const { guild: partialGuild, viewerUserId, viewerAuthorityReason, lastSuccessfulCheckAt } = params;

  const emptyUnavailable = (opts: {
    installationStatus: InstallationStatus;
    rateLimited: boolean;
    retryAfterSeconds: number | null;
    statusMessage: string;
    coverageMessage: string;
  }): GuildRolesResponse => ({
    guild: {
      id: partialGuild.id,
      name: partialGuild.name,
      iconHash: partialGuild.icon,
    },
    checkedAt,
    lastSuccessfulCheckAt,
    userAuthority: {
      authorized: true,
      reason: viewerAuthorityReason,
      checkedAt,
    },
    installationStatus: opts.installationStatus,
    rateLimited: opts.rateLimited,
    retryAfterSeconds: opts.retryAfterSeconds,
    statusMessage: opts.statusMessage,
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
      status: opts.installationStatus === 'not_installed' ? 'unavailable' : 'unknown',
      checkedVisibleChannels: 0,
      summary: opts.coverageMessage,
      unverifiedScopes: [opts.coverageMessage],
    },
    roles: [],
  });

  if (!isConfiguredValue(env.DISCORD_BOT_TOKEN) || !isConfiguredValue(env.DISCORD_CLIENT_ID)) {
    return emptyUnavailable({
      installationStatus: 'unknown',
      rateLimited: false,
      retryAfterSeconds: null,
      statusMessage:
        'Bot token is not configured in this Worker environment; server roles cannot be fetched.',
      coverageMessage: 'Bot token unconfigured; channel coverage unknown.',
    });
  }

  try {
    const guildResp = await fetcher(`${DISCORD_API_BASE}/guilds/${partialGuild.id}`, {
      headers: { Authorization: `Bot ${env.DISCORD_BOT_TOKEN}` },
      signal: AbortSignal.timeout(timeoutMs),
    });

    if (guildResp.status === 403 || guildResp.status === 404) {
      return emptyUnavailable({
        installationStatus: 'not_installed',
        rateLimited: false,
        retryAfterSeconds: null,
        statusMessage:
          'Intendant is not installed on this server yet, so Discord roles cannot be inspected.',
        coverageMessage:
          'Bot is not installed; server roles and channel access cannot be checked.',
      });
    }

    if (guildResp.status === 429) {
      const retryAfter = parseRetryAfterSeconds(guildResp.headers);
      return emptyUnavailable({
        installationStatus: 'unavailable',
        rateLimited: true,
        retryAfterSeconds: retryAfter,
        statusMessage: retryAfter
          ? `Discord rate-limited role lookup (retry in ~${retryAfter}s). Failing safely without treating this as a valid check.`
          : 'Discord rate-limited role lookup. Please wait a moment and retry.',
        coverageMessage: 'Channel and role data unavailable due to Discord rate limit.',
      });
    }

    if (!guildResp.ok) {
      return emptyUnavailable({
        installationStatus: 'unavailable',
        rateLimited: false,
        retryAfterSeconds: null,
        statusMessage: `Discord returned HTTP ${guildResp.status} while reading guild roles.`,
        coverageMessage: 'Channel and role coverage unavailable due to Discord API error.',
      });
    }

    const discordGuild = (await guildResp.json()) as DiscordGuild;

    const memberResp = await fetcher(
      `${DISCORD_API_BASE}/guilds/${partialGuild.id}/members/${env.DISCORD_CLIENT_ID}`,
      {
        headers: { Authorization: `Bot ${env.DISCORD_BOT_TOKEN}` },
        signal: AbortSignal.timeout(timeoutMs),
      },
    );

    if (memberResp.status === 429) {
      const retryAfter = parseRetryAfterSeconds(memberResp.headers);
      return emptyUnavailable({
        installationStatus: 'unavailable',
        rateLimited: true,
        retryAfterSeconds: retryAfter,
        statusMessage: retryAfter
          ? `Discord rate-limited bot membership lookup (retry in ~${retryAfter}s).`
          : 'Discord rate-limited bot membership lookup.',
        coverageMessage: 'Bot role ceiling could not be verified during rate limit.',
      });
    }

    if (!memberResp.ok) {
      return emptyUnavailable({
        installationStatus: 'unavailable',
        rateLimited: false,
        retryAfterSeconds: null,
        statusMessage: `Could not read bot membership (HTTP ${memberResp.status}) to determine Intendant’s role ceiling.`,
        coverageMessage: 'Channel and role hierarchy could not be verified.',
      });
    }

    const botMember = (await memberResp.json()) as DiscordMember;

    const viewerPermsFromOAuth = parseRawBits(partialGuild.permissions);
    const needsViewerMemberLookup =
      !partialGuild.owner &&
      discordGuild.owner_id !== viewerUserId &&
      (viewerPermsFromOAuth & DISCORD_PERMISSIONS.ADMINISTRATOR) === 0n;

    const [channelsAttempt, viewerMemberAttempt] = await Promise.all([
      fetcher(`${DISCORD_API_BASE}/guilds/${partialGuild.id}/channels`, {
        headers: { Authorization: `Bot ${env.DISCORD_BOT_TOKEN}` },
        signal: AbortSignal.timeout(timeoutMs),
      }).catch(() => null),
      needsViewerMemberLookup
        ? fetcher(
            `${DISCORD_API_BASE}/guilds/${partialGuild.id}/members/${viewerUserId}`,
            {
              headers: { Authorization: `Bot ${env.DISCORD_BOT_TOKEN}` },
              signal: AbortSignal.timeout(timeoutMs),
            },
          ).catch(() => null)
        : Promise.resolve(null),
    ]);

    let channels: DiscordChannel[] | null = null;
    let channelsErrorReason: string | null = null;

    if (!channelsAttempt) {
      channelsErrorReason =
        'Timed out fetching Discord channels; channel overwrites are marked Unknown.';
    } else if (channelsAttempt.status === 429) {
      channelsErrorReason =
        'Discord rate-limited channel lookup; channel overwrites are marked Unknown.';
    } else if (!channelsAttempt.ok) {
      channelsErrorReason = `Bot could not read server channels (HTTP ${channelsAttempt.status}); channel overwrites are marked Unknown.`;
    } else {
      channels = (await channelsAttempt.json()) as DiscordChannel[];
    }

    let viewerMember: DiscordMember | null = null;
    if (needsViewerMemberLookup) {
      if (viewerMemberAttempt && viewerMemberAttempt.ok) {
        viewerMember = (await viewerMemberAttempt.json()) as DiscordMember;
      } else if (channels !== null) {
        channelsErrorReason =
          'Your server member roles could not be verified against channels, so channel overwrites are hidden and marked Unknown.';
      }
    }

    return buildGuildRolesInspection({
      guild: discordGuild,
      botMember,
      channels,
      channelsErrorReason,
      viewerUserId,
      viewerAuthorityReason,
      viewerMember,
      viewerIsOwnerFromOAuth: partialGuild.owner,
      viewerGuildPermsFromOAuth: viewerPermsFromOAuth,
      checkedAt,
      lastSuccessfulCheckAt: checkedAt,
      inspectDeliveryChannel: botMember.user?.id === env.DISCORD_CLIENT_ID
        ? (channel, guildBits, assignedRoles) => computeBotChannelCapabilities({
          guild: discordGuild,
          botMember,
          channel,
          observedGuildPermissions: { guildBits, assignedRoles },
        })
        : undefined,
    });
  } catch {
    return emptyUnavailable({
      installationStatus: 'unavailable',
      rateLimited: false,
      retryAfterSeconds: null,
      statusMessage:
        'Timed out or failed reaching Discord while reading server roles.',
      coverageMessage: 'Discord request failed; channel coverage unknown.',
    });
  }
}

const DISCORD_AUDIT_ACTION_LABELS: Record<number, string> = {
  1: 'Server settings updated',
  10: 'Channel created',
  11: 'Channel updated',
  12: 'Channel deleted',
  13: 'Channel overwrite added',
  14: 'Channel overwrite updated',
  15: 'Channel overwrite removed',
  20: 'Member kicked',
  22: 'Member banned',
  23: 'Member unbanned',
  24: 'Member updated',
  25: 'Member roles updated',
  28: 'Bot added to server',
  30: 'Role created',
  31: 'Role updated',
  32: 'Role deleted',
  50: 'Webhook created',
};

export async function fetchDiscordNativeAuditLog(
  env: Env,
  guildId: string,
  fetcher: FetchLike = fetch,
): Promise<DiscordNativeAuditResponse> {
  const retentionNote =
    'Discord retains native server audit logs for up to 45 days and requires View Audit Log or Administrator.';

  if (!isConfiguredValue(env.DISCORD_BOT_TOKEN)) {
    return {
      guildId,
      status: 'unavailable',
      retentionNote,
      message: 'Bot token is unconfigured; Discord native audit log cannot be requested.',
      entries: [],
    };
  }

  try {
    const resp = await fetcher(`${DISCORD_API_BASE}/guilds/${guildId}/audit-logs?limit=25`, {
      headers: { Authorization: `Bot ${env.DISCORD_BOT_TOKEN}` },
      signal: AbortSignal.timeout(4000),
    });

    if (resp.status === 404) {
      return {
        guildId,
        status: 'not_installed',
        retentionNote,
        message: 'Intendant is not installed on this server.',
        entries: [],
      };
    }

    if (resp.status === 403) {
      return {
        guildId,
        status: 'missing_permissions',
        retentionNote,
        message: 'Discord denied native audit-log access. Restore Administrator (or View Audit Log) on the bot role.',
        entries: [],
      };
    }

    if (!resp.ok) {
      return {
        guildId,
        status: 'unavailable',
        retentionNote,
        message: `Discord returned HTTP ${resp.status} while loading native audit log.`,
        entries: [],
      };
    }

    const payload = (await resp.json()) as DiscordAuditLogPayload;
    const usersById = new Map<string, DiscordUser>();
    for (const u of payload.users ?? []) {
      usersById.set(u.id, u);
    }

    const entries: DiscordNativeAuditEntry[] = (payload.audit_log_entries ?? []).map((e) => {
      const actor = e.user_id ? usersById.get(e.user_id) : undefined;
      const actorLabel = actor
        ? actor.global_name ?? actor.username
        : e.user_id
          ? `User ${e.user_id}`
          : 'Discord System';
      return {
        id: e.id,
        source: 'discord_native',
        actionType: e.action_type,
        actionLabel: DISCORD_AUDIT_ACTION_LABELS[e.action_type] ?? `Discord action #${e.action_type}`,
        actorUserId: e.user_id ?? null,
        actorLabel,
        targetId: e.target_id ?? null,
        reason: e.reason ?? null,
        createdAt: snowflakeToIsoString(e.id),
        rolePermissionDelta: readRolePermissionDelta(e.action_type, e.changes),
      };
    });

    return {
      guildId,
      status: 'available',
      retentionNote,
      message: `Loaded ${entries.length} native Discord audit log ${entries.length === 1 ? 'entry' : 'entries'}.`,
      entries,
    };
  } catch {
    return {
      guildId,
      status: 'unavailable',
      retentionNote,
      message: 'Discord native audit log request timed out or failed.',
      entries: [],
    };
  }
}

export async function fetchDiscordGuildLiveContext(
  env: Env,
  guildId: string,
  viewerUserId: string | null,
  viewerGuild: DiscordPartialGuild | null,
  fetcher: FetchLike = fetch,
): Promise<{
  status: 'ok' | 'not_installed' | 'unavailable';
  guild: DiscordGuild | null;
  botMember: DiscordMember | null;
  channels: DiscordChannel[] | null;
  viewerMember: DiscordMember | null;
  statusMessage: string;
}> {
  if (!isConfiguredValue(env.DISCORD_BOT_TOKEN) || !isConfiguredValue(env.DISCORD_CLIENT_ID)) {
    return {
      status: 'unavailable',
      guild: null,
      botMember: null,
      channels: null,
      viewerMember: null,
      statusMessage: 'Bot token is not configured in this Worker environment.',
    };
  }

  try {
    const guildResp = await fetcher(`${DISCORD_API_BASE}/guilds/${guildId}`, {
      headers: { Authorization: `Bot ${env.DISCORD_BOT_TOKEN}` },
      signal: AbortSignal.timeout(4000),
    });
    if (guildResp.status === 403 || guildResp.status === 404) {
      return {
        status: 'not_installed',
        guild: null,
        botMember: null,
        channels: null,
        viewerMember: null,
        statusMessage: 'Intendant is not installed on this server.',
      };
    }
    if (!guildResp.ok) {
      return {
        status: 'unavailable',
        guild: null,
        botMember: null,
        channels: null,
        viewerMember: null,
        statusMessage: `Discord returned HTTP ${guildResp.status}.`,
      };
    }

    const discordGuild = (await guildResp.json()) as DiscordGuild;
    const viewerBits = parseRawBits(viewerGuild?.permissions);
    const needsViewerLookup =
      viewerUserId !== null && viewerGuild !== null &&
      !viewerGuild.owner &&
      discordGuild.owner_id !== viewerUserId &&
      (viewerBits & DISCORD_PERMISSIONS.ADMINISTRATOR) === 0n;

    const [botResp, channelsResp, viewerResp] = await Promise.all([
      fetcher(`${DISCORD_API_BASE}/guilds/${guildId}/members/${env.DISCORD_CLIENT_ID}`, {
        headers: { Authorization: `Bot ${env.DISCORD_BOT_TOKEN}` },
        signal: AbortSignal.timeout(4000),
      }).catch(() => null),
      fetcher(`${DISCORD_API_BASE}/guilds/${guildId}/channels`, {
        headers: { Authorization: `Bot ${env.DISCORD_BOT_TOKEN}` },
        signal: AbortSignal.timeout(4000),
      }).catch(() => null),
      needsViewerLookup
        ? fetcher(`${DISCORD_API_BASE}/guilds/${guildId}/members/${viewerUserId}`, {
            headers: { Authorization: `Bot ${env.DISCORD_BOT_TOKEN}` },
            signal: AbortSignal.timeout(4000),
          }).catch(() => null)
        : Promise.resolve(null),
    ]);

    const botMember = botResp && botResp.ok ? ((await botResp.json()) as DiscordMember) : null;
    const channels = channelsResp && channelsResp.ok ? ((await channelsResp.json()) as DiscordChannel[]) : null;
    const viewerMember = viewerResp && viewerResp.ok ? ((await viewerResp.json()) as DiscordMember) : null;

    return {
      status: 'ok',
      guild: discordGuild,
      botMember,
      channels,
      viewerMember,
      statusMessage: 'Loaded live Discord guild context.',
    };
  } catch {
    return {
      status: 'unavailable',
      guild: null,
      botMember: null,
      channels: null,
      viewerMember: null,
      statusMessage: 'Timed out contacting Discord REST API.',
    };
  }
}

export async function postDiscordChannelMessage(
  env: Env,
  params: {
    channelId: string;
    content: string;
    allowedRoleIds: string[];
  },
  fetcher: FetchLike = fetch,
): Promise<
  | { ok: true; messageId: string }
  | { ok: false; kind: 'ambiguous' | 'rate_limited' | 'blocked_permissions' | 'failed'; error: string }
> {
  if (!isConfiguredValue(env.DISCORD_BOT_TOKEN)) {
    return {
      ok: false,
      kind: 'blocked_permissions',
      error: 'Bot token is unconfigured.',
    };
  }

  // Strictly prohibit @everyone, @here, or user pings by keeping parse empty
  // and allowing only explicitly configured role IDs.
  const body = {
    content: params.content,
    allowed_mentions: {
      parse: [] as string[],
      roles: params.allowedRoleIds.filter(isValidSnowflake).slice(0, 5),
    },
  };

  try {
    const resp = await fetcher(`${DISCORD_API_BASE}/channels/${params.channelId}/messages`, {
      method: 'POST',
      headers: {
        Authorization: `Bot ${env.DISCORD_BOT_TOKEN}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(4500),
    });

    if (resp.status === 429) {
      const retry = parseRetryAfterSeconds(resp.headers);
      return {
        ok: false,
        kind: 'rate_limited',
        error: retry
          ? `Discord rate-limited message delivery (retry in ~${retry}s).`
          : 'Discord rate-limited message delivery.',
      };
    }

    if (resp.status === 403 || resp.status === 404) {
      return {
        ok: false,
        kind: 'blocked_permissions',
        error: `Discord refused delivery to channel ${params.channelId} (HTTP ${resp.status}). Verify channel existence and bot permissions.`,
      };
    }

    if (resp.status >= 500) {
      return {
        ok: false,
        kind: 'ambiguous',
        error: `Discord returned HTTP ${resp.status} while posting staff notification. Outcome is ambiguous; reconcile before retrying.`,
      };
    }

    if (!resp.ok) {
      return {
        ok: false,
        kind: 'failed',
        error: `Discord returned HTTP ${resp.status} while posting staff notification.`,
      };
    }

    const msg = (await resp.json()) as { id?: string };
    return {
      ok: true,
      messageId: msg.id ?? `msg_${Date.now()}`,
    };
  } catch {
    return {
      ok: false,
      kind: 'ambiguous',
      error: 'Network timeout or transport error before Discord confirmed message receipt. Reconcile before retrying.',
    };
  }
}

export async function fetchDiscordGuildMembersPage(
  env: Env,
  guildId: string,
  options: { limit?: number; after?: string | null },
  fetcher: FetchLike = fetch,
): Promise<
  | { ok: true; members: DiscordMember[] }
  | { ok: false; kind: 'not_installed' | 'missing_intent_or_permissions' | 'unavailable'; message: string }
> {
  if (!isConfiguredValue(env.DISCORD_BOT_TOKEN)) {
    return {
      ok: false,
      kind: 'unavailable',
      message: 'Bot token is unconfigured.',
    };
  }

  const limit = Math.min(Math.max(options.limit ?? 50, 1), 100);
  const url = new URL(`${DISCORD_API_BASE}/guilds/${guildId}/members`);
  url.searchParams.set('limit', String(limit));
  if (options.after && isValidSnowflake(options.after)) {
    url.searchParams.set('after', options.after);
  }

  try {
    const resp = await fetcher(url.toString(), {
      headers: { Authorization: `Bot ${env.DISCORD_BOT_TOKEN}` },
      signal: AbortSignal.timeout(4500),
    });

    if (resp.status === 404) {
      return {
        ok: false,
        kind: 'not_installed',
        message: 'Intendant is not installed on this server.',
      };
    }

    if (resp.status === 403) {
      return {
        ok: false,
        kind: 'missing_intent_or_permissions',
        message:
          'Discord refused guild member listing (HTTP 403). Enable the privileged Server Members Intent (GUILD_MEMBERS) in Discord Developer Portal -> Bot -> Privileged Gateway Intents.',
      };
    }

    if (!resp.ok) {
      return {
        ok: false,
        kind: 'unavailable',
        message: `Discord returned HTTP ${resp.status} while reading guild members.`,
      };
    }

    const data = (await resp.json()) as DiscordMember[];
    return { ok: true, members: Array.isArray(data) ? data : [] };
  } catch {
    return {
      ok: false,
      kind: 'unavailable',
      message: 'Discord guild member listing timed out or failed.',
    };
  }
}

export async function fetchDiscordGuildMemberById(
  env: Env,
  guildId: string,
  memberId: string,
  fetcher: FetchLike = fetch,
): Promise<DiscordMember | null> {
  if (!isConfiguredValue(env.DISCORD_BOT_TOKEN) || !isValidSnowflake(memberId)) {
    return null;
  }
  try {
    const resp = await fetcher(`${DISCORD_API_BASE}/guilds/${guildId}/members/${memberId}`, {
      headers: { Authorization: `Bot ${env.DISCORD_BOT_TOKEN}` },
      signal: AbortSignal.timeout(3500),
    });
    if (!resp.ok) return null;
    return (await resp.json()) as DiscordMember;
  } catch {
    return null;
  }
}

export async function patchBotMemberNickname(
  env: Env,
  guildId: string,
  nick: string | null,
  fetcher: FetchLike = fetch,
): Promise<{ ok: true; nick: string | null } | { ok: false; status: number; message: string }> {
  if (!isConfiguredValue(env.DISCORD_BOT_TOKEN)) {
    return { ok: false, status: 503, message: 'Bot token is unconfigured.' };
  }

  try {
    const resp = await fetcher(`${DISCORD_API_BASE}/guilds/${guildId}/members/@me`, {
      method: 'PATCH',
      headers: {
        Authorization: `Bot ${env.DISCORD_BOT_TOKEN}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ nick }),
      signal: AbortSignal.timeout(4000),
    });
    if (!resp.ok) {
      return {
        ok: false,
        status: resp.status,
        message: `Discord returned HTTP ${resp.status} while updating bot nickname.`,
      };
    }
    const updated = (await resp.json()) as DiscordMember;
    return { ok: true, nick: updated.nick ?? null };
  } catch {
    return { ok: false, status: 503, message: 'Timed out updating Discord bot nickname.' };
  }
}

export function buildGuildMemberAvatarCdnUrl(
  guildId: string,
  userId: string,
  avatarHash: string | null | undefined,
): string | null {
  if (!isValidSnowflake(guildId) || !isValidSnowflake(userId) || !isValidCdnHash(avatarHash)) {
    return null;
  }
  const ext = avatarHash.startsWith('a_') ? 'gif' : 'webp';
  return `https://cdn.discordapp.com/guilds/${guildId}/users/${userId}/avatars/${avatarHash}.${ext}?size=256`;
}

export function buildGuildMemberBannerCdnUrl(
  guildId: string,
  userId: string,
  bannerHash: string | null | undefined,
): string | null {
  if (!isValidSnowflake(guildId) || !isValidSnowflake(userId) || !isValidCdnHash(bannerHash)) {
    return null;
  }
  const ext = bannerHash.startsWith('a_') ? 'gif' : 'webp';
  return `https://cdn.discordapp.com/guilds/${guildId}/users/${userId}/banners/${bannerHash}.${ext}?size=600`;
}

export function buildDiscordWebhookAvatarCdnUrl(
  webhookId: string,
  avatarHash: string | null | undefined,
): string | null {
  if (!isValidSnowflake(webhookId) || !isValidCdnHash(avatarHash)) return null;
  return `https://cdn.discordapp.com/avatars/${webhookId}/${avatarHash}.png?size=256`;
}

export function computeBotChannelCapabilities(params: {
  guild: DiscordGuild;
  botMember: DiscordMember | null;
  channel: DiscordChannel;
  parentChannel?: DiscordChannel | null;
  /** Reuse the same guild and bot's already computed permissions across checked channels. */
  observedGuildPermissions?: { guildBits: bigint; assignedRoles: ReadonlySet<string> };
}): {
  canSend: boolean;
  canEmbed: boolean;
  canAttach: boolean;
  canManageWebhooks: boolean;
} {
  const { guild, botMember, channel, parentChannel } = params;
  const isThread = channel.type === 10 || channel.type === 11 || channel.type === 12;
  const isTextLike = channel.type === 0 || channel.type === 5 || isThread;
  if (!isTextLike || !botMember) {
    return { canSend: false, canEmbed: false, canAttach: false, canManageWebhooks: false };
  }

  let base = params.observedGuildPermissions?.guildBits ?? 0n;
  if (!params.observedGuildPermissions) {
    const roleMap = new Map(guild.roles.map((r) => [r.id, r]));
    const everyone = roleMap.get(guild.id);
    if (everyone) base |= parsePermissionBits(everyone.permissions);
    for (const rId of botMember.roles) {
      const r = roleMap.get(rId);
      if (r) base |= parsePermissionBits(r.permissions);
    }
    if (botMember.permissions) base |= parsePermissionBits(botMember.permissions);
  }

  if ((base & DISCORD_PERMISSIONS.ADMINISTRATOR) !== 0n) {
    return { canSend: true, canEmbed: true, canAttach: true, canManageWebhooks: !isThread };
  }

  const targetOverwrites = (isThread && parentChannel
    ? parentChannel.permission_overwrites
    : channel.permission_overwrites) ?? [];

  let perms = base;
  const everyoneOw = targetOverwrites.find((o) => o.type === 0 && o.id === guild.id);
  if (everyoneOw) {
    perms &= ~parsePermissionBits(everyoneOw.deny);
    perms |= parsePermissionBits(everyoneOw.allow);
  }
  let roleAllow = 0n;
  let roleDeny = 0n;
  const botRoleSet = params.observedGuildPermissions?.assignedRoles ?? new Set(botMember.roles);
  for (const ow of targetOverwrites) {
    if (ow.type === 0 && ow.id !== guild.id && botRoleSet.has(ow.id)) {
      roleAllow |= parsePermissionBits(ow.allow);
      roleDeny |= parsePermissionBits(ow.deny);
    }
  }
  perms &= ~roleDeny;
  perms |= roleAllow;

  if (botMember.user?.id) {
    const memberOw = targetOverwrites.find((o) => o.type === 1 && o.id === botMember.user!.id);
    if (memberOw) {
      perms &= ~parsePermissionBits(memberOw.deny);
      perms |= parsePermissionBits(memberOw.allow);
    }
  }

  const canView = (perms & DISCORD_PERMISSIONS.VIEW_CHANNEL) !== 0n;
  const canSend =
    canView &&
    ((isThread
      ? (perms & DISCORD_PERMISSIONS.SEND_MESSAGES_IN_THREADS) !== 0n
      : (perms & DISCORD_PERMISSIONS.SEND_MESSAGES) !== 0n));
  const canEmbed = canSend && (perms & DISCORD_PERMISSIONS.EMBED_LINKS) !== 0n;
  const canAttach = canSend && (perms & DISCORD_PERMISSIONS.ATTACH_FILES) !== 0n;
  const canManageWebhooks = !isThread && canView && (perms & DISCORD_PERMISSIONS.MANAGE_WEBHOOKS) !== 0n;

  return { canSend, canEmbed, canAttach, canManageWebhooks };
}

export async function fetchGuildActiveThreads(
  env: Env,
  guildId: string,
  fetcher: FetchLike = fetch,
): Promise<DiscordChannel[]> {
  if (!isConfiguredValue(env.DISCORD_BOT_TOKEN)) return [];
  try {
    const resp = await fetcher(`${DISCORD_API_BASE}/guilds/${guildId}/threads/active`, {
      headers: { Authorization: `Bot ${env.DISCORD_BOT_TOKEN}` },
      signal: AbortSignal.timeout(3500),
    });
    if (!resp.ok) return [];
    const data = (await resp.json()) as { threads?: DiscordChannel[] };
    return Array.isArray(data.threads) ? data.threads : [];
  } catch {
    return [];
  }
}

export async function patchBotGuildProfile(
  env: Env,
  guildId: string,
  patch: {
    nick?: string | null;
    bio?: string | null;
    avatarDataUri?: string | null;
    bannerDataUri?: string | null;
  },
  fetcher: FetchLike = fetch,
): Promise<{
  ok: boolean;
  status: number;
  message: string;
  member: DiscordMember | null;
  verifiedAt: string;
  fieldOutcomes: Record<
    string,
    { status: 'updated' | 'unchanged' | 'unsupported_or_restricted' | 'failed'; message: string }
  >;
}> {
  const verifiedAt = new Date().toISOString();
  if (!isConfiguredValue(env.DISCORD_BOT_TOKEN) || !isConfiguredValue(env.DISCORD_CLIENT_ID)) {
    return {
      ok: false,
      status: 503,
      message: 'Bot token or client ID is unconfigured.',
      member: null,
      verifiedAt,
      fieldOutcomes: {},
    };
  }

  const body: Record<string, unknown> = {};
  if (patch.nick !== undefined) body.nick = patch.nick;
  if (patch.bio !== undefined) body.bio = patch.bio;
  if (patch.avatarDataUri !== undefined) body.avatar = patch.avatarDataUri;
  if (patch.bannerDataUri !== undefined) body.banner = patch.bannerDataUri;

  const fieldOutcomes: Record<
    string,
    { status: 'updated' | 'unchanged' | 'unsupported_or_restricted' | 'failed'; message: string }
  > = {};

  try {
    const resp = await fetcher(`${DISCORD_API_BASE}/guilds/${guildId}/members/@me`, {
      method: 'PATCH',
      headers: {
        Authorization: `Bot ${env.DISCORD_BOT_TOKEN}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(5000),
    });

    if (!resp.ok) {
      let errMsg = `Discord returned HTTP ${resp.status}.`;
      try {
        const errJson = (await resp.json()) as { message?: string; code?: number };
        if (errJson.message) errMsg = `Discord refused profile update (${resp.status}): ${errJson.message}`;
      } catch {
        // Ignore parse failure
      }

      const restricted = resp.status === 400 || resp.status === 403;
      for (const key of Object.keys(body)) {
        fieldOutcomes[key] = {
          status: restricted && key !== 'nick' ? 'unsupported_or_restricted' : 'failed',
          message:
            restricted && key !== 'nick'
              ? `${errMsg} Note: Discord restricts per-server bot avatars, banners, or bios on some bots/tiers.`
              : errMsg,
        };
      }

      return {
        ok: false,
        status: resp.status,
        message: errMsg,
        member: null,
        verifiedAt,
        fieldOutcomes,
      };
    }

    // Read back from Discord GET /guilds/{id}/members/{botId} before reporting live change complete
    const readBackResp = await fetcher(
      `${DISCORD_API_BASE}/guilds/${guildId}/members/${env.DISCORD_CLIENT_ID}`,
      {
        headers: { Authorization: `Bot ${env.DISCORD_BOT_TOKEN}` },
        signal: AbortSignal.timeout(4000),
      },
    );

    const patchedMember = (await resp.json()) as DiscordMember;
    const verifiedMember = readBackResp.ok
      ? ((await readBackResp.json()) as DiscordMember)
      : patchedMember;
    const readAt = new Date().toISOString();

    if (patch.nick !== undefined) {
      const matched = (verifiedMember.nick ?? null) === (patch.nick ?? null);
      fieldOutcomes.nick = matched
        ? { status: 'updated', message: patch.nick ? `Verified in Discord as "${verifiedMember.nick}".` : 'Verified nickname override cleared.' }
        : { status: 'failed', message: 'Discord accepted the request, but read-back returned a different nickname.' };
    }
    if (patch.bio !== undefined) {
      const matched = (verifiedMember.bio ?? null) === (patch.bio ?? null);
      fieldOutcomes.bio = matched
        ? { status: 'updated', message: 'Server bio verified in Discord read-back.' }
        : { status: 'unsupported_or_restricted', message: 'Discord accepted the PATCH, but read-back did not reflect a guild bot bio change (Discord may restrict bot server bio on this app/tier).' };
    }
    if (patch.avatarDataUri !== undefined) {
      const hasHash = Boolean(verifiedMember.avatar) || patch.avatarDataUri === null;
      fieldOutcomes.avatar = hasHash
        ? { status: 'updated', message: patch.avatarDataUri === null ? 'Cleared guild avatar override.' : 'Server bot avatar verified in Discord read-back.' }
        : { status: 'unsupported_or_restricted', message: 'Discord did not return a guild avatar hash on read-back.' };
    }
    if (patch.bannerDataUri !== undefined) {
      const hasBanner = Boolean(verifiedMember.banner) || patch.bannerDataUri === null;
      fieldOutcomes.banner = hasBanner
        ? { status: 'updated', message: patch.bannerDataUri === null ? 'Cleared guild banner override.' : 'Server bot banner verified in Discord read-back.' }
        : { status: 'unsupported_or_restricted', message: 'Discord did not return a guild banner hash on read-back (guild bot banners may require Discord entitlement).' };
    }

    return {
      ok: true,
      status: 200,
      message: 'Saved and read back bot guild profile from Discord.',
      member: verifiedMember,
      verifiedAt: readAt,
      fieldOutcomes,
    };
  } catch {
    return {
      ok: false,
      status: 503,
      message: 'Timed out contacting Discord while updating bot server profile.',
      member: null,
      verifiedAt,
      fieldOutcomes: {},
    };
  }
}

export interface BinaryUploadAttachment {
  filename: string;
  contentType: string;
  bytes: Uint8Array;
}

function buildDiscordMessageFetchInit(params: {
  method: 'POST' | 'PATCH';
  headers: Record<string, string>;
  payload: Record<string, unknown>;
  allowedRoleIds: string[];
  attachments?: BinaryUploadAttachment[];
}): { headers: Record<string, string>; body: BodyInit } {
  const fullPayload = {
    ...params.payload,
    allowed_mentions: {
      parse: [] as string[],
      roles: params.allowedRoleIds.filter(isValidSnowflake).slice(0, 10),
    },
  };

  if (params.attachments && params.attachments.length > 0 && (params.method === 'POST' || params.method === 'PATCH')) {
    const form = new FormData();
    const attachMeta = params.attachments.map((att, idx) => ({
      id: idx,
      filename: att.filename,
    }));
    form.append(
      'payload_json',
      JSON.stringify({ ...fullPayload, attachments: attachMeta }),
    );
    params.attachments.forEach((att, idx) => {
      const copy = new Uint8Array(att.bytes.byteLength);
      copy.set(att.bytes);
      const blob = new Blob([copy], { type: att.contentType });
      form.append(`files[${idx}]`, blob, att.filename);
    });
    return { headers: params.headers, body: form };
  }

  return {
    headers: {
      ...params.headers,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify(fullPayload),
  };
}

export type DiscordSendResult =
  | { ok: true; messageId: string; channelId?: string }
  | {
      ok: false;
      kind: 'ambiguous' | 'rate_limited' | 'blocked_permissions' | 'failed';
      statusCode: number;
      errorCode: string;
      error: string;
      hint: string;
      retryAfterSeconds?: number;
    };

async function interpretDiscordMessageResponse(
  resp: Response,
  targetLabel: string,
): Promise<DiscordSendResult> {
  if (resp.status === 429) {
    const retry = await discordRetryAfterSeconds(resp);
    return {
      ok: false,
      kind: 'rate_limited',
      statusCode: 429,
      errorCode: 'DISCORD_RATE_LIMITED',
      retryAfterSeconds: retry ?? undefined,
      error: retry
        ? `Discord rate-limited delivery to ${targetLabel} (retry in ~${retry}s).`
        : `Discord rate-limited delivery to ${targetLabel}.`,
      hint: retry
        ? `Wait ${retry} seconds before retrying.`
        : 'Wait briefly for Discord rate limits to clear before retrying.',
    };
  }

  if (resp.status === 403 || resp.status === 404) {
    return {
      ok: false,
      kind: 'blocked_permissions',
      statusCode: resp.status,
      errorCode: resp.status === 404 ? 'TARGET_NOT_FOUND' : 'DISCORD_FORBIDDEN',
      error: `Discord refused delivery to ${targetLabel} (HTTP ${resp.status}).`,
      hint:
        resp.status === 404
          ? 'Verify that the channel, thread, or webhook still exists in Discord.'
          : 'Check bot channel permissions (View Channel, Send Messages, Embed Links, Attach Files) or webhook status.',
    };
  }

  if (resp.status >= 500) {
    return {
      ok: false,
      kind: 'ambiguous',
      statusCode: resp.status,
      errorCode: 'DISCORD_UPSTREAM_5XX',
      error: `Discord returned HTTP ${resp.status} for ${targetLabel}. Outcome is uncertain.`,
      hint: 'Check the Discord channel before retrying or reconcile the delivery record to avoid duplicate posts.',
    };
  }

  if (!resp.ok) {
    let detail = '';
    try {
      const errBody = (await resp.json()) as { message?: string; code?: number };
      if (errBody.message) detail = `: ${errBody.message}`;
    } catch {
      // Ignore parse failure
    }
    return {
      ok: false,
      kind: 'failed',
      statusCode: resp.status,
      errorCode: 'DISCORD_REJECTED_PAYLOAD',
      error: `Discord rejected the message for ${targetLabel} (HTTP ${resp.status})${detail}.`,
      hint: 'Review embed lengths, URLs, Components V2 compatibility, or attachment types and try again.',
    };
  }

  const msg = (await resp.json().catch(() => null)) as { id?: string; channel_id?: string } | null;
  if (!msg?.id) {
    return {
      ok: false,
      kind: 'ambiguous',
      statusCode: 502,
      errorCode: 'MISSING_MESSAGE_ID',
      error: 'Discord returned HTTP 200 without a message ID.',
      hint: 'Check the Discord channel and reconcile this attempt before retrying.',
    };
  }
  return { ok: true, messageId: msg.id, channelId: msg.channel_id };
}

export async function createDiscordBotMessage(
  env: Env,
  params: {
    targetChannelOrThreadId: string;
    payload: Record<string, unknown>;
    allowedRoleIds: string[];
    attachments?: BinaryUploadAttachment[];
  },
  fetcher: FetchLike = fetch,
): Promise<DiscordSendResult> {
  if (!isConfiguredValue(env.DISCORD_BOT_TOKEN)) {
    return {
      ok: false,
      kind: 'blocked_permissions',
      statusCode: 503,
      errorCode: 'BOT_UNCONFIGURED',
      error: 'Bot token is unconfigured.',
      hint: 'Configure DISCORD_BOT_TOKEN on the Worker.',
    };
  }

  const reqInit = buildDiscordMessageFetchInit({
    method: 'POST',
    headers: { Authorization: `Bot ${env.DISCORD_BOT_TOKEN}` },
    payload: params.payload,
    allowedRoleIds: params.allowedRoleIds,
    attachments: params.attachments,
  });

  try {
    const resp = await fetcher(
      `${DISCORD_API_BASE}/channels/${params.targetChannelOrThreadId}/messages`,
      {
        method: 'POST',
        headers: reqInit.headers,
        body: reqInit.body,
        signal: AbortSignal.timeout(5000),
      },
    );
    return await interpretDiscordMessageResponse(resp, `#${params.targetChannelOrThreadId}`);
  } catch {
    return {
      ok: false,
      kind: 'ambiguous',
      statusCode: 504,
      errorCode: 'NETWORK_TIMEOUT',
      error: 'Network timeout before Discord confirmed message creation.',
      hint: 'Inspect the target Discord channel and reconcile before retrying to avoid duplicate posts.',
    };
  }
}

export type DmChannelResult =
  | { ok: true; channelId: string }
  | { ok: false; kind: 'rate_limited'; retryAfterSeconds: number; errorCode: 'DISCORD_RATE_LIMITED' }
  | { ok: false; kind: 'closed_dm'; errorCode: 'ANNOUNCEMENT_DM_CLOSED' }
  | { ok: false; kind: 'unavailable'; errorCode: 'DISCORD_UNAVAILABLE' };

export async function createDiscordDmChannel(
  env: Env,
  userId: string,
  fetcher: FetchLike = fetch,
): Promise<DmChannelResult> {
  if (!isConfiguredValue(env.DISCORD_BOT_TOKEN)) {
    return { ok: false, kind: 'unavailable', errorCode: 'DISCORD_UNAVAILABLE' };
  }
  try {
    const resp = await fetcher(`${DISCORD_API_BASE}/users/@me/channels`, {
      method: 'POST',
      headers: {
        Authorization: `Bot ${env.DISCORD_BOT_TOKEN}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ recipient_id: userId }),
      signal: AbortSignal.timeout(4000),
    });
    if (resp.status === 429) {
      const retryAfterSeconds = parseRetryAfterSeconds(resp.headers);
      await resp.body?.cancel().catch(() => {});
      return { ok: false, kind: 'rate_limited', retryAfterSeconds: retryAfterSeconds ?? 60, errorCode: 'DISCORD_RATE_LIMITED' };
    }
    if (resp.status === 400 || resp.status === 403 || resp.status === 404) {
      await resp.body?.cancel().catch(() => {});
      return { ok: false, kind: 'closed_dm', errorCode: 'ANNOUNCEMENT_DM_CLOSED' };
    }
    if (!resp.ok) {
      await resp.body?.cancel().catch(() => {});
      return { ok: false, kind: 'unavailable', errorCode: 'DISCORD_UNAVAILABLE' };
    }
    const data = (await resp.json().catch(() => null)) as { id?: unknown } | null;
    if (typeof data?.id === 'string' && /^\d{17,20}$/.test(data.id)) {
      return { ok: true, channelId: data.id };
    }
    return { ok: false, kind: 'unavailable', errorCode: 'DISCORD_UNAVAILABLE' };
  } catch {
    return { ok: false, kind: 'unavailable', errorCode: 'DISCORD_UNAVAILABLE' };
  }
}

export async function editDiscordBotMessage(
  env: Env,
  params: {
    targetChannelOrThreadId: string;
    messageId: string;
    payload: Record<string, unknown>;
    allowedRoleIds: string[];
    attachments?: BinaryUploadAttachment[];
  },
  fetcher: FetchLike = fetch,
): Promise<DiscordSendResult> {
  if (!isConfiguredValue(env.DISCORD_BOT_TOKEN)) {
    return {
      ok: false,
      kind: 'blocked_permissions',
      statusCode: 503,
      errorCode: 'BOT_UNCONFIGURED',
      error: 'Bot token is unconfigured.',
      hint: 'Configure DISCORD_BOT_TOKEN on the Worker.',
    };
  }

  const reqInit = buildDiscordMessageFetchInit({
    method: 'PATCH',
    headers: { Authorization: `Bot ${env.DISCORD_BOT_TOKEN}` },
    payload: params.payload,
    allowedRoleIds: params.allowedRoleIds,
    attachments: params.attachments,
  });

  try {
    const resp = await fetcher(
      `${DISCORD_API_BASE}/channels/${params.targetChannelOrThreadId}/messages/${params.messageId}`,
      {
        method: 'PATCH',
        headers: reqInit.headers,
        body: reqInit.body,
        signal: AbortSignal.timeout(5000),
      },
    );
    return interpretDiscordMessageResponse(resp, `message ${params.messageId}`);
  } catch {
    return {
      ok: false,
      kind: 'ambiguous',
      statusCode: 504,
      errorCode: 'NETWORK_TIMEOUT',
      error: 'Network timeout while editing Discord message.',
      hint: 'Check the message in Discord before retrying.',
    };
  }
}

export async function createDiscordGuildRole(
  env: Env,
  params: {
    guildId: string;
    name: string;
    colorInt: number;
    auditReason: string;
  },
  fetcher: FetchLike = fetch,
): Promise<
  | { ok: true; role: DiscordRole }
  | {
      ok: false;
      kind: 'rate_limited' | 'blocked_permissions' | 'ambiguous' | 'failed';
      statusCode: number;
      error: string;
      retryAfterSeconds?: number;
    }
> {
  if (!isConfiguredValue(env.DISCORD_BOT_TOKEN)) {
    return { ok: false, kind: 'blocked_permissions', statusCode: 503, error: 'Bot token is unconfigured.' };
  }
  try {
    const resp = await fetcher(`${DISCORD_API_BASE}/guilds/${params.guildId}/roles`, {
      method: 'POST',
      headers: {
        Authorization: `Bot ${env.DISCORD_BOT_TOKEN}`,
        'Content-Type': 'application/json',
        'X-Audit-Log-Reason': encodeURIComponent(params.auditReason),
      },
      body: JSON.stringify({
        name: params.name,
        permissions: '0',
        color: params.colorInt,
        hoist: false,
        mentionable: false,
      }),
      redirect: 'manual',
      signal: AbortSignal.timeout(5000),
    });
    if (resp.status === 429) {
      const retry = await discordRetryAfterSeconds(resp);
      return {
        ok: false,
        kind: 'rate_limited',
        statusCode: 429,
        retryAfterSeconds: retry ?? undefined,
        error: retry
          ? `Discord rate-limited role creation (retry in ~${retry}s).`
          : 'Discord rate-limited role creation.',
      };
    }
    if (resp.status === 403 || resp.status === 404) {
      await resp.body?.cancel().catch(() => {});
      return {
        ok: false,
        kind: 'blocked_permissions',
        statusCode: resp.status,
        error: `Discord refused role creation (HTTP ${resp.status}). Verify Manage Roles.`,
      };
    }
    if (resp.status >= 500) {
      await resp.body?.cancel().catch(() => {});
      return {
        ok: false,
        kind: 'ambiguous',
        statusCode: resp.status,
        error: `Discord returned HTTP ${resp.status}; refresh roles before retrying to avoid duplicates.`,
      };
    }
    if (!resp.ok) {
      const detail = (await resp.json().catch(() => null)) as { message?: string } | null;
      return {
        ok: false,
        kind: 'failed',
        statusCode: resp.status,
        error: detail?.message ? `Discord rejected role "${params.name}": ${detail.message}` : `Discord rejected role creation (HTTP ${resp.status}).`,
      };
    }
    const role = (await resp.json().catch(() => null)) as DiscordRole | null;
    if (!role?.id || !isValidSnowflake(role.id)) {
      return {
        ok: false,
        kind: 'ambiguous',
        statusCode: 502,
        error: 'Discord did not return the created role ID.',
      };
    }
    return { ok: true, role };
  } catch {
    return {
      ok: false,
      kind: 'ambiguous',
      statusCode: 504,
      error: 'Timed out before Discord confirmed role creation.',
    };
  }
}

export async function putDiscordBotReaction(
  env: Env,
  params: { channelId: string; messageId: string; emojiSegment: string },
  fetcher: FetchLike = fetch,
): Promise<{ ok: true } | { ok: false; status: number; retryAfterSeconds?: number }> {
  if (!isConfiguredValue(env.DISCORD_BOT_TOKEN)) return { ok: false, status: 503 };
  try {
    const resp = await fetcher(
      `${DISCORD_API_BASE}/channels/${params.channelId}/messages/${params.messageId}/reactions/${params.emojiSegment}/@me`,
      {
        method: 'PUT',
        headers: { Authorization: `Bot ${env.DISCORD_BOT_TOKEN}` },
        redirect: 'manual',
        signal: AbortSignal.timeout(4000),
      },
    );
    if (resp.ok || resp.status === 204) return { ok: true };
    const retry = resp.status === 429 ? await discordRetryAfterSeconds(resp) : null;
    await resp.body?.cancel().catch(() => {});
    return { ok: false, status: resp.status, ...(retry ? { retryAfterSeconds: retry } : {}) };
  } catch {
    return { ok: false, status: 504 };
  }
}

export async function deleteDiscordBotReactions(
  env: Env,
  params: { channelId: string; messageId: string },
  fetcher: FetchLike = fetch,
): Promise<boolean> {
  if (!isConfiguredValue(env.DISCORD_BOT_TOKEN)) return false;
  try {
    const resp = await fetcher(
      `${DISCORD_API_BASE}/channels/${params.channelId}/messages/${params.messageId}/reactions`,
      {
        method: 'DELETE',
        headers: { Authorization: `Bot ${env.DISCORD_BOT_TOKEN}` },
        redirect: 'manual',
        signal: AbortSignal.timeout(4000),
      },
    );
    await resp.body?.cancel().catch(() => {});
    return resp.ok || resp.status === 204;
  } catch {
    return false;
  }
}

export async function deleteDiscordBotMessage(
  env: Env,
  params: { targetChannelOrThreadId: string; messageId: string },
  fetcher: FetchLike = fetch,
): Promise<{ ok: true; alreadyMissing?: true } | { ok: false; status: number; error: string }> {
  if (!isConfiguredValue(env.DISCORD_BOT_TOKEN)) {
    return { ok: false, status: 503, error: 'Bot token is unconfigured.' };
  }
  try {
    const resp = await fetcher(
      `${DISCORD_API_BASE}/channels/${params.targetChannelOrThreadId}/messages/${params.messageId}`,
      {
        method: 'DELETE',
        headers: { Authorization: `Bot ${env.DISCORD_BOT_TOKEN}` },
        signal: AbortSignal.timeout(4000),
      },
    );
    if (resp.status === 204 || resp.status === 200) return { ok: true };
    // Discord can also return 404 for a lost channel or webhook. Only Unknown
    // Message proves the target is already gone.
    if (resp.status === 404) {
      const detail = await resp.json<{ code?: number }>().catch(() => null);
      if (detail?.code === 10008) return { ok: true, alreadyMissing: true };
    }
    return {
      ok: false,
      status: resp.status,
      error: `Discord refused message deletion (HTTP ${resp.status}).`,
    };
  } catch {
    return { ok: false, status: 503, error: 'Timed out deleting Discord message.' };
  }
}

export function parseDiscordWebhookUrl(
  rawUrl: string,
): { webhookId: string; token: string } | null {
  const trimmed = rawUrl.trim();
  const match = trimmed.match(
    /^https:\/\/(?:canary\.|ptb\.)?discord(?:app)?\.com\/api(?:\/v\d+)?\/webhooks\/(\d{17,20})\/([A-Za-z0-9._-]{16,160})\/?$/,
  );
  if (!match) return null;
  return { webhookId: match[1], token: match[2] };
}

export interface VerifiedDiscordWebhookInfo {
  id: string;
  guildId: string | null;
  channelId: string;
  name: string;
  avatarHash: string | null;
  applicationId: string | null;
}

export async function verifyDiscordWebhookToken(
  webhookId: string,
  token: string,
  fetcher: FetchLike = fetch,
): Promise<
  | { ok: true; webhook: VerifiedDiscordWebhookInfo }
  | { ok: false; status: number; error: string }
> {
  try {
    const resp = await fetcher(`${DISCORD_API_BASE}/webhooks/${webhookId}/${token}`, {
      signal: AbortSignal.timeout(4000),
    });
    if (resp.status === 404 || resp.status === 401 || resp.status === 403) {
      return {
        ok: false,
        status: 400,
        error: 'Discord rejected the webhook URL or token (not found or revoked).',
      };
    }
    if (!resp.ok) {
      return {
        ok: false,
        status: 502,
        error: `Discord returned HTTP ${resp.status} while verifying the webhook.`,
      };
    }
    const data = (await resp.json()) as {
      id?: string;
      guild_id?: string | null;
      channel_id?: string;
      name?: string | null;
      avatar?: string | null;
      application_id?: string | null;
    };
    if (!data.id || !data.channel_id) {
      return {
        ok: false,
        status: 502,
        error: 'Discord returned incomplete webhook metadata.',
      };
    }
    return {
      ok: true,
      webhook: {
        id: data.id,
        guildId: data.guild_id ?? null,
        channelId: data.channel_id,
        name: data.name ?? 'Discord Webhook',
        avatarHash: data.avatar ?? null,
        applicationId: data.application_id ?? null,
      },
    };
  } catch {
    return { ok: false, status: 503, error: 'Timed out verifying Discord webhook.' };
  }
}

export async function createDiscordManagedWebhook(
  env: Env,
  params: { channelId: string; name: string; avatarDataUri?: string | null },
  fetcher: FetchLike = fetch,
): Promise<
  | { ok: true; webhook: VerifiedDiscordWebhookInfo; token: string }
  | { ok: false; status: number; error: string }
> {
  if (!isConfiguredValue(env.DISCORD_BOT_TOKEN)) {
    return { ok: false, status: 503, error: 'Bot token is unconfigured.' };
  }
  const body: Record<string, unknown> = {
    name: params.name.trim().slice(0, 80) || 'Intendant',
  };
  if (params.avatarDataUri) {
    body.avatar = params.avatarDataUri;
  }

  try {
    const resp = await fetcher(`${DISCORD_API_BASE}/channels/${params.channelId}/webhooks`, {
      method: 'POST',
      headers: {
        Authorization: `Bot ${env.DISCORD_BOT_TOKEN}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(4500),
    });
    if (!resp.ok) {
      let msg = `Discord returned HTTP ${resp.status} creating webhook.`;
      try {
        const err = (await resp.json()) as { message?: string };
        if (err.message) msg = `Discord refused webhook creation (${resp.status}): ${err.message}`;
      } catch {
        // ignore
      }
      return { ok: false, status: resp.status, error: msg };
    }
    const created = (await resp.json()) as {
      id: string;
      guild_id?: string;
      channel_id: string;
      name?: string | null;
      avatar?: string | null;
      application_id?: string | null;
      token?: string;
    };
    if (!created.id || !created.token) {
      return { ok: false, status: 502, error: 'Discord created webhook without returning token.' };
    }
    return {
      ok: true,
      webhook: {
        id: created.id,
        guildId: created.guild_id ?? null,
        channelId: created.channel_id,
        name: created.name ?? body.name as string,
        avatarHash: created.avatar ?? null,
        applicationId: created.application_id ?? null,
      },
      token: created.token,
    };
  } catch {
    return { ok: false, status: 503, error: 'Timed out creating Discord webhook.' };
  }
}

export async function patchDiscordWebhookConfig(
  env: Env,
  params: {
    discordWebhookId: string;
    managedByIntendant: boolean;
    decryptedToken: string;
    name?: string;
    avatarDataUri?: string | null;
  },
  fetcher: FetchLike = fetch,
): Promise<
  | { ok: true; name: string; avatarHash: string | null }
  | { ok: false; status: number; error: string }
> {
  const endpoint = params.managedByIntendant && isConfiguredValue(env.DISCORD_BOT_TOKEN)
    ? `${DISCORD_API_BASE}/webhooks/${params.discordWebhookId}`
    : `${DISCORD_API_BASE}/webhooks/${params.discordWebhookId}/${params.decryptedToken}`;

  const headers: Record<string, string> = { 'Content-Type': 'application/json' };
  if (params.managedByIntendant && isConfiguredValue(env.DISCORD_BOT_TOKEN)) {
    headers.Authorization = `Bot ${env.DISCORD_BOT_TOKEN}`;
  }

  const body: Record<string, unknown> = {};
  if (params.name !== undefined) body.name = params.name.trim().slice(0, 80);
  if (params.avatarDataUri !== undefined) body.avatar = params.avatarDataUri;

  try {
    const resp = await fetcher(endpoint, {
      method: 'PATCH',
      headers,
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(4500),
    });
    if (!resp.ok) {
      return { ok: false, status: resp.status, error: `Discord returned HTTP ${resp.status} updating webhook.` };
    }
    const data = (await resp.json()) as { name?: string | null; avatar?: string | null };
    return {
      ok: true,
      name: data.name ?? (params.name ?? 'Webhook'),
      avatarHash: data.avatar ?? null,
    };
  } catch {
    return { ok: false, status: 503, error: 'Timed out updating Discord webhook.' };
  }
}

export async function deleteDiscordWebhookEndpoint(
  env: Env,
  params: { discordWebhookId: string; managedByIntendant: boolean; decryptedToken: string },
  fetcher: FetchLike = fetch,
): Promise<{ ok: true } | { ok: false; status: number; error: string }> {
  const endpoint = params.managedByIntendant && isConfiguredValue(env.DISCORD_BOT_TOKEN)
    ? `${DISCORD_API_BASE}/webhooks/${params.discordWebhookId}`
    : `${DISCORD_API_BASE}/webhooks/${params.discordWebhookId}/${params.decryptedToken}`;
  const headers: Record<string, string> = {};
  if (params.managedByIntendant && isConfiguredValue(env.DISCORD_BOT_TOKEN)) {
    headers.Authorization = `Bot ${env.DISCORD_BOT_TOKEN}`;
  }
  try {
    const resp = await fetcher(endpoint, {
      method: 'DELETE',
      headers,
      signal: AbortSignal.timeout(4000),
    });
    if (resp.status === 204 || resp.status === 200 || resp.status === 404) {
      return { ok: true };
    }
    return { ok: false, status: resp.status, error: `Discord refused webhook deletion (HTTP ${resp.status}).` };
  } catch {
    return { ok: false, status: 503, error: 'Timed out deleting Discord webhook.' };
  }
}

export async function executeDiscordWebhook(
  params: {
    discordWebhookId: string;
    decryptedToken: string;
    threadId?: string | null;
    payload: Record<string, unknown>;
    username?: string | null;
    avatarUrl?: string | null;
    allowedRoleIds: string[];
    attachments?: BinaryUploadAttachment[];
  },
  fetcher: FetchLike = fetch,
): Promise<DiscordSendResult> {
  const payloadWithIdentity: Record<string, unknown> = { ...params.payload };
  if (params.username && params.username.trim()) {
    payloadWithIdentity.username = params.username.trim().slice(0, 80);
  }
  if (params.avatarUrl && params.avatarUrl.trim()) {
    payloadWithIdentity.avatar_url = params.avatarUrl.trim();
  }

  const reqInit = buildDiscordMessageFetchInit({
    method: 'POST',
    headers: {},
    payload: payloadWithIdentity,
    allowedRoleIds: params.allowedRoleIds,
    attachments: params.attachments,
  });

  const url = new URL(
    `${DISCORD_API_BASE}/webhooks/${params.discordWebhookId}/${params.decryptedToken}`,
  );
  url.searchParams.set('wait', 'true');
  if (params.threadId && isValidSnowflake(params.threadId)) {
    url.searchParams.set('thread_id', params.threadId);
  }

  try {
    const resp = await fetcher(url.toString(), {
      method: 'POST',
      headers: reqInit.headers,
      body: reqInit.body,
      signal: AbortSignal.timeout(5000),
    });
    return interpretDiscordMessageResponse(resp, `webhook ${params.discordWebhookId}`);
  } catch {
    return {
      ok: false,
      kind: 'ambiguous',
      statusCode: 504,
      errorCode: 'NETWORK_TIMEOUT',
      error: 'Network timeout before Discord webhook confirmed delivery.',
      hint: 'Check the destination channel and reconcile this attempt before retrying.',
    };
  }
}

export async function editDiscordWebhookMessage(
  params: {
    discordWebhookId: string;
    decryptedToken: string;
    threadId?: string | null;
    messageId: string;
    payload: Record<string, unknown>;
    allowedRoleIds: string[];
  },
  fetcher: FetchLike = fetch,
): Promise<DiscordSendResult> {
  const reqInit = buildDiscordMessageFetchInit({
    method: 'PATCH',
    headers: {},
    payload: params.payload,
    allowedRoleIds: params.allowedRoleIds,
  });

  const url = new URL(
    `${DISCORD_API_BASE}/webhooks/${params.discordWebhookId}/${params.decryptedToken}/messages/${params.messageId}`,
  );
  if (params.threadId && isValidSnowflake(params.threadId)) {
    url.searchParams.set('thread_id', params.threadId);
  }

  if (Array.isArray(params.payload.components)) url.searchParams.set('with_components', 'true');
  try {
    const resp = await fetcher(url.toString(), {
      method: 'PATCH',
      headers: reqInit.headers,
      body: reqInit.body,
      signal: AbortSignal.timeout(5000),
    });
    return interpretDiscordMessageResponse(resp, `webhook message ${params.messageId}`);
  } catch {
    return {
      ok: false,
      kind: 'ambiguous',
      statusCode: 504,
      errorCode: 'NETWORK_TIMEOUT',
      error: 'Network timeout while editing webhook message.',
      hint: 'Verify the message state in Discord before retrying.',
    };
  }
}

export async function deleteDiscordWebhookMessage(
  params: {
    discordWebhookId: string;
    decryptedToken: string;
    threadId?: string | null;
    messageId: string;
  },
  fetcher: FetchLike = fetch,
): Promise<{ ok: true; alreadyMissing?: true } | { ok: false; status: number; error: string }> {
  const url = new URL(
    `${DISCORD_API_BASE}/webhooks/${params.discordWebhookId}/${params.decryptedToken}/messages/${params.messageId}`,
  );
  if (params.threadId && isValidSnowflake(params.threadId)) {
    url.searchParams.set('thread_id', params.threadId);
  }
  try {
    const resp = await fetcher(url.toString(), {
      method: 'DELETE',
      signal: AbortSignal.timeout(4000),
    });
    if (resp.status === 204 || resp.status === 200) return { ok: true };
    // Discord can also return 404 for a lost channel or webhook. Only Unknown
    // Message proves the target is already gone.
    if (resp.status === 404) {
      const detail = await resp.json<{ code?: number }>().catch(() => null);
      if (detail?.code === 10008) return { ok: true, alreadyMissing: true };
    }
    return { ok: false, status: resp.status, error: `Discord refused deleting webhook message (HTTP ${resp.status}).` };
  } catch {
    return { ok: false, status: 503, error: 'Timed out deleting webhook message.' };
  }
}

export type DiscordModerationResult =
  | { ok: true }
  | { ok: false; status: number; code: 'BOT_UNCONFIGURED' | 'INVALID_TARGET' | 'MISSING_PERMISSIONS' | 'MEMBER_NOT_FOUND' | 'DISCORD_RATE_LIMITED' | 'DISCORD_UNAVAILABLE'; error: string; retryAfterSeconds?: number };

async function executeDiscordModerationRequest(
  env: Env,
  params: {
    guildId: string;
    userId: string;
    path: string;
    method: 'PATCH' | 'PUT' | 'DELETE';
    reason: string;
    body?: Record<string, unknown>;
    notFoundMessage: string;
  },
  fetcher: FetchLike = fetch,
): Promise<DiscordModerationResult> {
  if (!isConfiguredValue(env.DISCORD_BOT_TOKEN)) {
    return {
      ok: false,
      status: 503,
      code: 'BOT_UNCONFIGURED',
      error: 'Bot token is not configured on the Worker.',
    };
  }
  if (!isValidSnowflake(params.guildId) || !isValidSnowflake(params.userId)) {
    return {
      ok: false,
      status: 400,
      code: 'INVALID_TARGET',
      error: 'Invalid Discord server or member ID.',
    };
  }

  const headers: Record<string, string> = {
    Authorization: `Bot ${env.DISCORD_BOT_TOKEN}`,
    'X-Audit-Log-Reason': encodeURIComponent(params.reason.slice(0, 480)),
  };
  if (params.body !== undefined) {
    headers['Content-Type'] = 'application/json';
  }

  try {
    const resp = await fetcher(`${DISCORD_API_BASE}${params.path}`, {
      method: params.method,
      headers,
      body: params.body !== undefined ? JSON.stringify(params.body) : undefined,
      signal: AbortSignal.timeout(5000),
    });
    if (resp.status === 200 || resp.status === 204) {
      await resp.body?.cancel().catch(() => {});
      return { ok: true };
    }
    if (resp.status === 429) {
      const retryAfterSeconds = parseRetryAfterSeconds(resp.headers) ?? 60;
      await resp.body?.cancel().catch(() => {});
      return {
        ok: false,
        status: 429,
        code: 'DISCORD_RATE_LIMITED',
        error: `Discord rate limit reached. Try again in ${retryAfterSeconds}s.`,
        retryAfterSeconds,
      };
    }
    if (resp.status === 403) {
      await resp.body?.cancel().catch(() => {});
      return {
        ok: false,
        status: 403,
        code: 'MISSING_PERMISSIONS',
        error: 'Discord refused this action because the bot role lacks permission or ranks below this member.',
      };
    }
    if (resp.status === 404) {
      await resp.body?.cancel().catch(() => {});
      return {
        ok: false,
        status: 404,
        code: 'MEMBER_NOT_FOUND',
        error: params.notFoundMessage,
      };
    }
    await resp.body?.cancel().catch(() => {});
    return {
      ok: false,
      status: 503,
      code: 'DISCORD_UNAVAILABLE',
      error: `Discord returned HTTP ${resp.status} while running this moderation action.`,
    };
  } catch {
    return {
      ok: false,
      status: 503,
      code: 'DISCORD_UNAVAILABLE',
      error: 'Timed out waiting for Discord to confirm this moderation action.',
    };
  }
}

export async function patchDiscordGuildMemberTimeout(
  env: Env,
  params: {
    guildId: string;
    userId: string;
    communicationDisabledUntil: string | null;
    reason: string;
  },
  fetcher: FetchLike = fetch,
): Promise<DiscordModerationResult> {
  return executeDiscordModerationRequest(
    env,
    {
      guildId: params.guildId,
      userId: params.userId,
      path: `/guilds/${params.guildId}/members/${params.userId}`,
      method: 'PATCH',
      reason: params.reason,
      body: { communication_disabled_until: params.communicationDisabledUntil },
      notFoundMessage: 'That member is no longer in this Discord server.',
    },
    fetcher,
  );
}

export async function kickDiscordGuildMember(
  env: Env,
  params: { guildId: string; userId: string; reason: string },
  fetcher: FetchLike = fetch,
): Promise<DiscordModerationResult> {
  return executeDiscordModerationRequest(
    env,
    {
      guildId: params.guildId,
      userId: params.userId,
      path: `/guilds/${params.guildId}/members/${params.userId}`,
      method: 'DELETE',
      reason: params.reason,
      notFoundMessage: 'That member is no longer in this Discord server.',
    },
    fetcher,
  );
}

export async function banDiscordGuildMember(
  env: Env,
  params: { guildId: string; userId: string; deleteMessageSeconds?: number; reason: string },
  fetcher: FetchLike = fetch,
): Promise<DiscordModerationResult> {
  const secs =
    typeof params.deleteMessageSeconds === 'number' && Number.isFinite(params.deleteMessageSeconds)
      ? Math.min(Math.max(Math.round(params.deleteMessageSeconds), 0), 604_800)
      : 0;
  return executeDiscordModerationRequest(
    env,
    {
      guildId: params.guildId,
      userId: params.userId,
      path: `/guilds/${params.guildId}/bans/${params.userId}`,
      method: 'PUT',
      reason: params.reason,
      body: secs > 0 ? { delete_message_seconds: secs } : {},
      notFoundMessage: 'Discord could not find this user to ban.',
    },
    fetcher,
  );
}

export async function unbanDiscordGuildMember(
  env: Env,
  params: { guildId: string; userId: string; reason: string },
  fetcher: FetchLike = fetch,
): Promise<DiscordModerationResult> {
  return executeDiscordModerationRequest(
    env,
    {
      guildId: params.guildId,
      userId: params.userId,
      path: `/guilds/${params.guildId}/bans/${params.userId}`,
      method: 'DELETE',
      reason: params.reason,
      notFoundMessage: 'This user does not have an active Discord ban on this server.',
    },
    fetcher,
  );
}


