import type {
  AttentionNotice,
  GuildDetail,
  GuildSummary,
  UserAuthorityReason,
} from '../../shared/types';
import {
  getAuthorizedGuildRecord,
  getGuildSummariesForAuthorizedIds,
  insertAuditEventIdempotent,
  isGuildDiagnosticsEnabled,
  listGuildAuditEvents,
  setGuildDiagnosticsEnabled,
  upsertGuildDiagnostic,
} from '../lib/db';
import {
  buildGuildInstallSupport,
  buildInstallUrlsResponse,
  DiscordApiError,
  evaluateUserGuildAuthority,
  fetchGuildRolesInspection,
  fetchUserGuildsLive,
  fetchManageableGuildViaBot,
  inspectBotInstallation,
  type BotInspectionResult,
  type FetchLike,
} from '../lib/discord-api';
import {
  errorResponse,
  isValidSnowflake,
  jsonResponse,
  verifyCsrfHeader,
  verifySameOrigin,
} from '../lib/http';
import type { DiscordPartialGuild, Env } from '../types';
import { resolveAuthenticatedSession, type AuthenticatedContext } from './auth';

function buildAttentionNotices(params: {
  botAccess: BotInspectionResult;
  diagnosticsEnabled: boolean;
  checkedAt: string;
}): AttentionNotice[] {
  const notices: AttentionNotice[] = [];

  if (params.botAccess.installationStatus === 'not_installed') {
    notices.push({
      id: 'bot-not-installed',
      severity: 'error',
      title: 'Intendant is not installed on this server',
      affectedTarget: 'Server installation',
      checkedAt: params.checkedAt,
      reason: 'Discord did not return Intendant as a member of this server.',
      nextStep: 'Invite the Intendant bot to this server with Administrator, then run a check.',
    });
  } else if (params.botAccess.installationStatus === 'unavailable') {
    notices.push({
      id: 'discord-unavailable',
      severity: 'unknown',
      title: 'Bot installation status could not be verified',
      affectedTarget: 'Discord API',
      checkedAt: params.checkedAt,
      reason: params.botAccess.summary,
      nextStep: 'Wait a moment and run a check again. Intendant withholds permission claims when Discord is unreachable.',
    });
  } else if (params.botAccess.installationStatus === 'unknown') {
    notices.push({
      id: 'bot-token-unconfigured',
      severity: 'unknown',
      title: 'Bot installation check is unavailable',
      affectedTarget: 'Bot configuration',
      checkedAt: params.checkedAt,
      reason: params.botAccess.summary,
      nextStep: 'Ensure the bot token is configured in the server environment.',
    });
  } else if (params.botAccess.diagnosticStatus === 'missing_permissions') {
    notices.push({
      id: 'missing-permissions',
      severity: 'warning',
      title: 'Administrator permission required',
      affectedTarget: 'Server role permissions',
      checkedAt: params.checkedAt,
      reason: params.botAccess.summary,
      nextStep: 'Restore Administrator for the Intendant role in Discord, then recheck.',
    });
  }

  const hierarchy = params.botAccess.roleHierarchy;
  if (params.botAccess.hasAdministratorGrant === true && hierarchy && hierarchy.rolesAboveBot > 0) {
    const count = hierarchy.rolesAboveBot;
    notices.push({
      id: 'bot-role-not-first',
      severity: 'warning',
      title: 'Move Intendant to the top of the role list',
      affectedTarget: 'Role hierarchy',
      checkedAt: params.checkedAt,
      reason: `${count} server ${count === 1 ? 'role ranks' : 'roles rank'} above ${hierarchy.highestBotRoleName}. Discord limits role and member management at or above Intendant’s highest role.`,
      nextStep: 'In Discord, open Server Settings → Roles, move Intendant above the other roles, and save.',
    });
  } else if (params.botAccess.hasAdministratorGrant === true && !hierarchy) {
    notices.push({
      id: 'bot-role-unverified',
      severity: 'unknown',
      title: 'Intendant’s role placement could not be verified',
      affectedTarget: 'Role hierarchy',
      checkedAt: params.checkedAt,
      reason: 'Discord returned incomplete role information for Intendant.',
      nextStep: 'Run a check again, or ask the server owner to confirm Intendant is at the top under Server Settings → Roles.',
    });
  }

  if (!params.diagnosticsEnabled) {
    notices.push({
      id: 'diagnostics-disabled',
      severity: 'warning',
      title: 'Diagnostics are turned off for this server',
      affectedTarget: 'Diagnostics',
      checkedAt: params.checkedAt,
      reason: 'Server managers disabled Diagnostics. Running /intendant check records disabled without inspecting permissions.',
      nextStep: 'Enable Diagnostics in Setup if you want /intendant check to inspect bot permissions.',
    });
  }

  return notices;
}

async function authorizeGuildLive(
  auth: AuthenticatedContext,
  env: Env,
  guildId: string,
  fetcher: FetchLike,
): Promise<
  | { ok: true; guild: DiscordPartialGuild; reason: UserAuthorityReason }
  | { ok: false; response: Response }
> {
  let userGuilds: DiscordPartialGuild[];
  try {
    userGuilds = await fetchUserGuildsLive(auth.accessToken, fetcher);
  } catch (err) {
    if (err instanceof DiscordApiError && err.status === 401) {
      return {
        ok: false,
        response: errorResponse(
          401,
          'Discord session expired or was revoked. Please sign in again.',
          'DISCORD_SESSION_REVOKED',
        ),
      };
    }
    if (err instanceof DiscordApiError && err.status === 429) {
      const waitMsg = err.retryAfterSeconds
        ? `Discord rate-limited authority verification (retry in ~${err.retryAfterSeconds}s). Failing closed until Discord responds.`
        : 'Discord rate-limited authority verification. Please wait a moment and try again.';
      return {
        ok: false,
        response: errorResponse(503, waitMsg, 'DISCORD_AUTHORITY_UNAVAILABLE'),
      };
    }
    return {
      ok: false,
      response: errorResponse(
        503,
        'Unable to verify current Discord server authority; failing closed.',
        'DISCORD_AUTHORITY_UNAVAILABLE',
      ),
    };
  }

  let matched = userGuilds.find((g) => g.id === guildId);
  if (!matched) {
    try {
      matched = await fetchManageableGuildViaBot(env, guildId, auth.session.user_id, fetcher) ?? undefined;
    } catch {
      return {
        ok: false,
        response: errorResponse(503, 'Discord could not verify this server right now.', 'DISCORD_AUTHORITY_UNAVAILABLE'),
      };
    }
  }
  if (!matched) {
    // Uniform 403 regardless of whether guildId exists for another tenant
    return {
      ok: false,
      response: errorResponse(
        403,
        'You do not have management authority on this server, or access was revoked.',
        'GUILD_ACCESS_DENIED',
      ),
    };
  }

  const authority = evaluateUserGuildAuthority(matched);
  if (!authority.authorized) {
    return {
      ok: false,
      response: errorResponse(
        403,
        'Manage Server or Administrator authority is required to access this server.',
        'GUILD_ACCESS_DENIED',
      ),
    };
  }

  return { ok: true, guild: matched, reason: authority.reason };
}

export async function handleListGuilds(
  request: Request,
  env: Env,
  fetcher: FetchLike = fetch,
): Promise<Response> {
  const auth = await resolveAuthenticatedSession(request, env);
  if (!auth) {
    return errorResponse(401, 'Authentication required.', 'UNAUTHENTICATED');
  }

  const requestedId = new URL(request.url).searchParams.get('serverId');
  if (requestedId !== null && !isValidSnowflake(requestedId)) {
    return errorResponse(400, 'Enter a valid Discord server ID.', 'INVALID_GUILD_ID');
  }

  let liveGuilds: DiscordPartialGuild[];
  try {
    liveGuilds = await fetchUserGuildsLive(auth.accessToken, fetcher);
  } catch (err) {
    if (err instanceof DiscordApiError && err.status === 401) {
      return errorResponse(
        401,
        'Discord authorization expired or revoked. Sign in again.',
        'DISCORD_SESSION_REVOKED',
      );
    }
    return errorResponse(
      503,
      'Could not reach Discord to verify your servers; failing closed.',
      'DISCORD_API_UNAVAILABLE',
    );
  }

  if (requestedId && !liveGuilds.some((guild) => guild.id === requestedId)) {
    try {
      const recovered = await fetchManageableGuildViaBot(env, requestedId, auth.session.user_id, fetcher);
      if (recovered) liveGuilds = [...liveGuilds, recovered];
    } catch {
      return errorResponse(503, 'Discord could not verify this server right now.', 'DISCORD_AUTHORITY_UNAVAILABLE');
    }
  }

  const authorizedGuilds: Array<{
    guild: DiscordPartialGuild;
    reason: UserAuthorityReason;
  }> = [];
  for (const guild of liveGuilds) {
    const authority = evaluateUserGuildAuthority(guild);
    if (authority.authorized) {
      authorizedGuilds.push({ guild, reason: authority.reason });
    }
  }

  const storedMap = await getGuildSummariesForAuthorizedIds(
    env.DB,
    authorizedGuilds.map((item) => item.guild.id),
  );

  const guilds: GuildSummary[] = authorizedGuilds.map(({ guild, reason }) => {
    const stored = storedMap.get(guild.id);
    const diagnosticStatus = stored?.last_diagnostic_status ?? 'unknown';
    const installationStatus =
      diagnosticStatus === 'healthy' || diagnosticStatus === 'missing_permissions'
        ? 'installed'
        : diagnosticStatus === 'not_installed'
          ? 'not_installed'
          : diagnosticStatus === 'unavailable'
            ? 'unavailable'
            : 'unknown';

    return {
      id: guild.id,
      name: guild.name,
      iconHash: guild.icon,
      authorityReason: reason,
      installationStatus,
      diagnosticStatus,
      diagnosticsEnabled: stored?.diagnostics_enabled !== 0,
      lastDiagnosticAt: stored?.last_diagnostic_at ?? null,
      lastSuccessfulCheckAt: stored?.last_successful_diagnostic_at ?? null,
    };
  });

  return jsonResponse({ guilds });
}

export async function handleGetGuildDetail(
  request: Request,
  env: Env,
  guildId: string,
  fetcher: FetchLike = fetch,
): Promise<Response> {
  if (!isValidSnowflake(guildId)) {
    return errorResponse(400, 'Invalid Discord server identifier.', 'INVALID_GUILD_ID');
  }

  const auth = await resolveAuthenticatedSession(request, env);
  if (!auth) {
    return errorResponse(401, 'Authentication required.', 'UNAUTHENTICATED');
  }

  const authz = await authorizeGuildLive(auth, env, guildId, fetcher);
  if (!authz.ok) {
    return authz.response;
  }

  const checkedAt = new Date().toISOString();
  const botAccess = await inspectBotInstallation(env, guildId, fetcher);
  const isSuccessfulCheck =
    botAccess.installationStatus === 'installed' ||
    botAccess.installationStatus === 'not_installed';

  await upsertGuildDiagnostic(env.DB, {
    guildId,
    name: botAccess.guildNameFromBot ?? authz.guild.name,
    iconHash: botAccess.guildIconFromBot ?? authz.guild.icon,
    installed: botAccess.installationStatus === 'installed',
    isSuccessfulCheck,
    diagnosticStatus: botAccess.diagnosticStatus,
    summary: botAccess.summary,
    hasAdministrator: botAccess.hasAdministratorGrant === true,
    checkedAt,
  });

  return guildDetailResponse(env, guildId, authz, botAccess, checkedAt);
}

async function guildDetailResponse(
  env: Env,
  guildId: string,
  authz: { guild: DiscordPartialGuild; reason: UserAuthorityReason },
  botAccess: BotInspectionResult,
  checkedAt: string,
): Promise<Response> {
  const [stored, auditEvents] = await Promise.all([
    getAuthorizedGuildRecord(env.DB, guildId),
    listGuildAuditEvents(env.DB, guildId, 25),
  ]);

  const diagnosticsEnabled = stored?.diagnostics_enabled !== 0;
  const lastSuccessfulCheckAt =
    stored?.last_successful_diagnostic_at ?? null;

  const detail: GuildDetail = {
    guild: {
      id: guildId,
      name: botAccess.guildNameFromBot ?? authz.guild.name,
      iconHash: botAccess.guildIconFromBot ?? authz.guild.icon,
      authorityReason: authz.reason,
      installationStatus: botAccess.installationStatus,
      diagnosticStatus: botAccess.diagnosticStatus,
      diagnosticsEnabled,
      lastDiagnosticAt: checkedAt,
      lastSuccessfulCheckAt,
    },
    userAuthority: {
      authorized: true,
      reason: authz.reason,
      checkedAt,
    },
    botAccess: {
      installationStatus: botAccess.installationStatus,
      hasAdministratorGrant: botAccess.hasAdministratorGrant,
      checkedAt,
      lastSuccessfulCheckAt,
      summary: botAccess.summary,
      permissions: botAccess.permissions,
      roleHierarchy: botAccess.roleHierarchy,
      channelScopeNote:
        'Server-level bot roles are verified below. Per-channel overwrites are inspected on Roles & Permissions only for channels you can access.',
    },
    installSupport: buildGuildInstallSupport(env, guildId),
    module: {
      id: 'diagnostics',
      name: 'Diagnostics',
      enabled: diagnosticsEnabled,
      description:
        'Read-only installation, access, and permission checks run from Discord (/intendant check) or the dashboard.',
    },
    attention: buildAttentionNotices({
      botAccess,
      diagnosticsEnabled,
      checkedAt,
    }),
    auditEvents,
  };

  return jsonResponse(detail);
}

export async function handleRefreshDiagnostics(
  request: Request,
  env: Env,
  guildId: string,
  fetcher: FetchLike = fetch,
): Promise<Response> {
  if (!isValidSnowflake(guildId)) {
    return errorResponse(400, 'Invalid Discord server identifier.', 'INVALID_GUILD_ID');
  }

  const auth = await resolveAuthenticatedSession(request, env);
  if (!auth) {
    return errorResponse(401, 'Authentication required.', 'UNAUTHENTICATED');
  }

  if (!verifySameOrigin(request, env)) {
    return errorResponse(403, 'Cross-origin mutation rejected.', 'ORIGIN_MISMATCH');
  }

  if (!(await verifyCsrfHeader(request, auth.session.csrf_token_hash))) {
    return errorResponse(403, 'Invalid or missing CSRF token.', 'CSRF_INVALID');
  }

  const authz = await authorizeGuildLive(auth, env, guildId, fetcher);
  if (!authz.ok) {
    return authz.response;
  }

  const checkedAt = new Date().toISOString();
  const diagnosticsEnabled = await isGuildDiagnosticsEnabled(env.DB, guildId);
  const botAccess = await inspectBotInstallation(env, guildId, fetcher);
  const isSuccessfulCheck =
    botAccess.installationStatus === 'installed' ||
    botAccess.installationStatus === 'not_installed';

  await upsertGuildDiagnostic(env.DB, {
    guildId,
    name: botAccess.guildNameFromBot ?? authz.guild.name,
    iconHash: botAccess.guildIconFromBot ?? authz.guild.icon,
    installed: botAccess.installationStatus === 'installed',
    isSuccessfulCheck,
    diagnosticStatus: botAccess.diagnosticStatus,
    summary: botAccess.summary,
    hasAdministrator: botAccess.hasAdministratorGrant === true,
    checkedAt,
  });

  const outcome =
    !diagnosticsEnabled
      ? 'disabled'
      : botAccess.diagnosticStatus === 'healthy'
        ? 'ok'
        : botAccess.diagnosticStatus === 'missing_permissions'
          ? 'missing_permissions'
          : botAccess.diagnosticStatus === 'not_installed'
            ? 'not_installed'
            : botAccess.diagnosticStatus === 'unavailable'
              ? 'unavailable'
              : 'unknown';

  const actorLabel = auth.session.global_name ?? auth.session.username;
  await insertAuditEventIdempotent(env.DB, {
    id: crypto.randomUUID(),
    guildId,
    interactionId: null,
    source: 'dashboard',
    action: 'diagnostics.refresh',
    actorUserId: auth.session.user_id,
    actorLabel,
    outcome,
    summary: diagnosticsEnabled
      ? botAccess.summary
      : 'Diagnostic refresh requested while Diagnostics module is disabled.',
    detail: {
      installationStatus: botAccess.installationStatus,
      hasAdministratorGrant: botAccess.hasAdministratorGrant,
    },
    createdAt: checkedAt,
  });

  return guildDetailResponse(env, guildId, authz, botAccess, checkedAt);
}

export async function handleUpdateGuildSettings(
  request: Request,
  env: Env,
  guildId: string,
  fetcher: FetchLike = fetch,
): Promise<Response> {
  if (!isValidSnowflake(guildId)) {
    return errorResponse(400, 'Invalid Discord server identifier.', 'INVALID_GUILD_ID');
  }

  const auth = await resolveAuthenticatedSession(request, env);
  if (!auth) {
    return errorResponse(401, 'Authentication required.', 'UNAUTHENTICATED');
  }

  if (!verifySameOrigin(request, env)) {
    return errorResponse(403, 'Cross-origin mutation rejected.', 'ORIGIN_MISMATCH');
  }

  if (!(await verifyCsrfHeader(request, auth.session.csrf_token_hash))) {
    return errorResponse(403, 'Invalid or missing CSRF token.', 'CSRF_INVALID');
  }

  const authz = await authorizeGuildLive(auth, env, guildId, fetcher);
  if (!authz.ok) {
    return authz.response;
  }

  let body: { diagnosticsEnabled?: unknown };
  try {
    body = (await request.json()) as { diagnosticsEnabled?: unknown };
  } catch {
    return errorResponse(400, 'Invalid JSON body.', 'INVALID_JSON');
  }

  if (typeof body.diagnosticsEnabled !== 'boolean') {
    return errorResponse(
      400,
      'diagnosticsEnabled boolean is required.',
      'INVALID_SETTINGS_PAYLOAD',
    );
  }

  if (body.diagnosticsEnabled && (await inspectBotInstallation(env, guildId, fetcher)).hasAdministratorGrant !== true) {
    return errorResponse(
      409,
      'Discord must verify Administrator before Diagnostics can be enabled.',
      'BOT_ADMINISTRATOR_REQUIRED',
    );
  }

  const nowIso = new Date().toISOString();
  await setGuildDiagnosticsEnabled(env.DB, {
    guildId,
    guildName: authz.guild.name,
    iconHash: authz.guild.icon,
    enabled: body.diagnosticsEnabled,
    actorUserId: auth.session.user_id,
    nowIso,
  });

  const actorLabel = auth.session.global_name ?? auth.session.username;
  await insertAuditEventIdempotent(env.DB, {
    id: crypto.randomUUID(),
    guildId,
    interactionId: null,
    source: 'dashboard',
    action: 'module.toggle',
    actorUserId: auth.session.user_id,
    actorLabel,
    outcome: body.diagnosticsEnabled ? 'ok' : 'disabled',
    summary: body.diagnosticsEnabled
      ? 'Enabled Diagnostics module for this server.'
      : 'Disabled Diagnostics module for this server.',
    detail: { diagnosticsEnabled: body.diagnosticsEnabled },
    createdAt: nowIso,
  });

  return handleGetGuildDetail(request, env, guildId, fetcher);
}

export async function handleGetGuildRoles(
  request: Request,
  env: Env,
  guildId: string,
  fetcher: FetchLike = fetch,
): Promise<Response> {
  if (!isValidSnowflake(guildId)) {
    return errorResponse(400, 'Invalid Discord server identifier.', 'INVALID_GUILD_ID');
  }

  const auth = await resolveAuthenticatedSession(request, env);
  if (!auth) {
    return errorResponse(401, 'Authentication required.', 'UNAUTHENTICATED');
  }

  const authz = await authorizeGuildLive(auth, env, guildId, fetcher);
  if (!authz.ok) {
    return authz.response;
  }

  const stored = await getAuthorizedGuildRecord(env.DB, guildId);
  const lastSuccessfulCheckAt = stored?.last_successful_diagnostic_at ?? null;

  const inspection = await fetchGuildRolesInspection(
    env,
    {
      guild: authz.guild,
      viewerUserId: auth.session.user_id,
      viewerAuthorityReason: authz.reason,
      lastSuccessfulCheckAt,
    },
    fetcher,
  );

  return jsonResponse(inspection);
}

export async function handleGetInstallUrl(
  request: Request,
  env: Env,
  fetcher: FetchLike = fetch,
): Promise<Response> {
  const url = new URL(request.url);
  const rawGuildId = url.searchParams.get('guildId');
  const guildId = rawGuildId && rawGuildId.trim() !== '' ? rawGuildId.trim() : null;
  const rawMode = url.searchParams.get('mode');
  if (rawMode && rawMode !== 'admin') {
    return errorResponse(400, 'Intendant requires Administrator.', 'INVALID_INSTALL_MODE');
  }

  if (guildId !== null) {
    if (!isValidSnowflake(guildId)) {
      return errorResponse(400, 'Invalid Discord server identifier.', 'INVALID_GUILD_ID');
    }

    const auth = await resolveAuthenticatedSession(request, env);
    if (!auth) {
      return errorResponse(401, 'Authentication required to invite to a specific server.', 'UNAUTHENTICATED');
    }

    const authz = await authorizeGuildLive(auth, env, guildId, fetcher);
    if (!authz.ok) {
      return authz.response;
    }
  }

  const payload = buildInstallUrlsResponse(env, guildId);
  if (rawMode === 'admin') {
    return jsonResponse({
      ...payload,
      mode: 'admin',
      url: payload.adminUrl,
    });
  }
  return jsonResponse(payload);
}
