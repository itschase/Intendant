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
  DiscordApiError,
  evaluateUserGuildAuthority,
  fetchUserGuildsLive,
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
import { resolveAuthenticatedSession } from './auth';

function buildAttentionNotices(params: {
  botAccess: BotInspectionResult;
  diagnosticsEnabled: boolean;
  checkedAt: string;
}): AttentionNotice[] {
  const notices: AttentionNotice[] = [];

  if (!params.diagnosticsEnabled) {
    notices.push({
      id: 'diagnostics-disabled',
      severity: 'warning',
      title: 'Diagnostics module is disabled for this server',
      affectedTarget: 'Module: Diagnostics',
      checkedAt: params.checkedAt,
      reason: 'Server managers turned off the Diagnostics module. /intendant check will report disabled without inspecting permissions.',
      nextStep: 'Re-enable Diagnostics in Setup if you want /intendant check to run live checks.',
    });
  }

  if (params.botAccess.installationStatus === 'not_installed') {
    notices.push({
      id: 'bot-not-installed',
      severity: 'error',
      title: 'Intendant bot is not installed on this server',
      affectedTarget: 'Discord guild installation',
      checkedAt: params.checkedAt,
      reason: 'Discord did not return the bot as a member of this server.',
      nextStep: 'Invite the Intendant staging app using the minimal permission install link.',
    });
  } else if (params.botAccess.installationStatus === 'unavailable') {
    notices.push({
      id: 'discord-unavailable',
      severity: 'unknown',
      title: 'Bot installation status could not be verified',
      affectedTarget: 'Discord REST API',
      checkedAt: params.checkedAt,
      reason: params.botAccess.summary,
      nextStep: 'Wait a moment and refresh diagnostics. Intendant fails closed when Discord is unreachable.',
    });
  } else if (params.botAccess.installationStatus === 'unknown') {
    notices.push({
      id: 'bot-token-unconfigured',
      severity: 'unknown',
      title: 'Bot installation check is unavailable in this environment',
      affectedTarget: 'Worker bot token',
      checkedAt: params.checkedAt,
      reason: params.botAccess.summary,
      nextStep: 'Configure DISCORD_BOT_TOKEN as a Worker secret in staging.',
    });
  } else if (params.botAccess.diagnosticStatus === 'missing_permissions') {
    notices.push({
      id: 'missing-permissions',
      severity: 'warning',
      title: 'Bot is missing baseline permissions',
      affectedTarget: 'Guild role permissions',
      checkedAt: params.checkedAt,
      reason: params.botAccess.summary,
      nextStep: 'Grant View Channel to the Intendant bot role or review channel overwrites.',
    });
  }

  if (params.botAccess.hasAdministratorGrant) {
    notices.push({
      id: 'admin-grant-advisory',
      severity: 'warning',
      title: 'Bot currently holds Discord Administrator',
      affectedTarget: 'Bot role grant',
      checkedAt: params.checkedAt,
      reason: 'Administrator grants broad access across channels, though it still respects Discord role hierarchy and does not authorize Intendant dashboard users.',
      nextStep: 'Prefer minimal explicit permissions unless your staging test specifically evaluates Administrator.',
    });
  }

  return notices;
}

async function authorizeGuildLive(
  accessToken: string,
  guildId: string,
  fetcher: FetchLike,
): Promise<
  | { ok: true; guild: DiscordPartialGuild; reason: UserAuthorityReason }
  | { ok: false; response: Response }
> {
  let userGuilds: DiscordPartialGuild[];
  try {
    userGuilds = await fetchUserGuildsLive(accessToken, fetcher);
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
    return {
      ok: false,
      response: errorResponse(
        503,
        'Unable to verify current Discord server authority; failing closed.',
        'DISCORD_AUTHORITY_UNAVAILABLE',
      ),
    };
  }

  const matched = userGuilds.find((g) => g.id === guildId);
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

  const authz = await authorizeGuildLive(auth.accessToken, guildId, fetcher);
  if (!authz.ok) {
    return authz.response;
  }

  const checkedAt = new Date().toISOString();
  const botAccess = await inspectBotInstallation(env, guildId, fetcher);

  await upsertGuildDiagnostic(env.DB, {
    guildId,
    name: botAccess.guildNameFromBot ?? authz.guild.name,
    iconHash: botAccess.guildIconFromBot ?? authz.guild.icon,
    installed: botAccess.installationStatus === 'installed',
    diagnosticStatus: botAccess.diagnosticStatus,
    summary: botAccess.summary,
    hasAdministrator: botAccess.hasAdministratorGrant === true,
    checkedAt,
  });

  const [stored, auditEvents] = await Promise.all([
    getAuthorizedGuildRecord(env.DB, guildId),
    listGuildAuditEvents(env.DB, guildId, 25),
  ]);

  const diagnosticsEnabled = stored?.diagnostics_enabled !== 0;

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
      summary: botAccess.summary,
      permissions: botAccess.permissions,
      channelScopeNote:
        'Phase 0 evaluates guild-level bot roles. Per-channel overwrites are not queried and are marked unknown.',
    },
    module: {
      id: 'diagnostics',
      name: 'Diagnostics',
      enabled: diagnosticsEnabled,
      description:
        'Read-only installation, authority, and permission diagnostics triggered by /intendant check or dashboard refresh.',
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

  const authz = await authorizeGuildLive(auth.accessToken, guildId, fetcher);
  if (!authz.ok) {
    return authz.response;
  }

  const checkedAt = new Date().toISOString();
  const diagnosticsEnabled = await isGuildDiagnosticsEnabled(env.DB, guildId);
  const botAccess = await inspectBotInstallation(env, guildId, fetcher);

  await upsertGuildDiagnostic(env.DB, {
    guildId,
    name: botAccess.guildNameFromBot ?? authz.guild.name,
    iconHash: botAccess.guildIconFromBot ?? authz.guild.icon,
    installed: botAccess.installationStatus === 'installed',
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

  return handleGetGuildDetail(request, env, guildId, fetcher);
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

  const authz = await authorizeGuildLive(auth.accessToken, guildId, fetcher);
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
