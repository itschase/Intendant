import type {
  AttentionNotice,
  GuildDetail,
  GuildIssue,
  GuildSummary,
  UserAuthorityReason,
} from '../../shared/types';
import {
  getAuditEventById,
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
  fetchBotGuildMembership,
  fetchDiscordGuildLiveContext,
  fetchDiscordNativeAuditLog,
  fetchGuildRolesInspection,
  fetchManageableGuildViaBot,
  fetchUserGuildsLive,
  inspectBotInstallation,
  postDiscordChannelMessage,
  type BotInspectionResult,
  type FetchLike,
} from '../lib/discord-api';
import {
  errorResponse,
  isConfiguredValue,
  isValidSnowflake,
  jsonResponse,
  verifyCsrfHeader,
  verifySameOrigin,
} from '../lib/http';
import {
  acknowledgeGuildIssue,
  getGuildIssueById,
  listGuildIssues,
  reopenGuildIssue,
  syncGuildIssuesFromCheck,
  type IssueTransition,
} from '../lib/issues';
import {
  getNotificationPreferences,
  isWithinQuietHours,
  listManagerNotifications,
  recordInAppTransitions,
} from '../lib/notifications';
import { canViewerSeeChannel, parseRawBits } from '../lib/roles';
import { loadNetworkPortfolio } from '../lib/network-console';
import { authorizeProtectedSiteRequest, readSiteAccessSettings } from '../lib/site-access';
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

function discordAuthorityUnavailable(error: unknown, fallback: string, code = 'DISCORD_AUTHORITY_UNAVAILABLE'): Response {
  const rateLimited = error instanceof DiscordApiError && error.status === 429;
  const after = rateLimited ? error.retryAfterSeconds : null;
  const message = rateLimited
    ? after ? 'Discord is rate limiting verification. Try again in about ' + after + ' seconds.'
      : 'Discord is rate limiting verification. Please try again in a moment.'
    : fallback;
  return jsonResponse({ error: message, code }, {
    status: 503,
    headers: after === null ? undefined : { 'Retry-After': String(after) },
  });
}

export async function authorizeGuildLive(
  auth: AuthenticatedContext,
  env: Env,
  guildId: string,
  fetcher: FetchLike,
  options?: { recoverWhenGuildListUnavailable?: boolean; includeLiveGuilds?: boolean },
): Promise<
  | { ok: true; guild: DiscordPartialGuild; reason: UserAuthorityReason; liveGuilds?: readonly DiscordPartialGuild[] }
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
    // For delivery history, a transient list failure can be recovered by checking
    // this user's current membership and roles in the exact server via Discord.
    // Do not use cached permissions or fall back on explicit denial or rate limits.
    if (options?.recoverWhenGuildListUnavailable && (!(err instanceof DiscordApiError) || err.status >= 500)) {
      const verified = await fetchManageableGuildViaBot(env, guildId, auth.session.user_id, fetcher).catch(() => null);
      if (verified) {
        const authority = evaluateUserGuildAuthority(verified);
        if (authority.authorized) return { ok: true, guild: verified, reason: authority.reason };
      }
    }
    return { ok: false, response: discordAuthorityUnavailable(err, 'Could not verify access with Discord. Try again in a moment.') };
  }

  let matched = userGuilds.find((g) => g.id === guildId);
  if (!matched) {
    try {
      matched = await fetchManageableGuildViaBot(env, guildId, auth.session.user_id, fetcher) ?? undefined;
    } catch (error) {
      return { ok: false, response: discordAuthorityUnavailable(error, 'Discord could not verify this server right now.') };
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

  return { ok: true, guild: matched, reason: authority.reason, ...(options?.includeLiveGuilds ? { liveGuilds: userGuilds } : {}) };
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

  const query = new URL(request.url).searchParams;
  const requestedId = query.get('serverId');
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
    return discordAuthorityUnavailable(err, 'Could not reach Discord to verify your servers.', 'DISCORD_API_UNAVAILABLE');
  }

  if (query.get('view') === 'network-portfolio') {
    const verified = liveGuilds.filter(guild => {
      const { reason } = evaluateUserGuildAuthority(guild);
      return isValidSnowflake(guild.id) && (reason === 'owner' || reason === 'administrator');
    });
    return jsonResponse(await loadNetworkPortfolio(env.DB, verified.map(guild => guild.id)), {
      headers: { 'Cache-Control': 'private, no-store' },
    });
  }

  let recoveredId: string | undefined;
  if (requestedId && !liveGuilds.some((guild) => guild.id === requestedId)) {
    try {
      const recovered = await fetchManageableGuildViaBot(env, requestedId, auth.session.user_id, fetcher);
      if (recovered) {
        liveGuilds = [...liveGuilds, recovered];
        recoveredId = recovered.id;
      }
    } catch (error) {
      return discordAuthorityUnavailable(error, 'Discord could not verify this server right now.', 'DISCORD_SERVER_LOOKUP_UNAVAILABLE');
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

  const authorizedIds = authorizedGuilds.map((item) => item.guild.id);
  const chunks: string[][] = [];
  for (let i = 0; i < authorizedIds.length; i += 80) chunks.push(authorizedIds.slice(i, i + 80));
  const [storedGroups, liveMembership] = await Promise.all([
    Promise.all(chunks.map((ids) => getGuildSummariesForAuthorizedIds(env.DB, ids))),
    authorizedIds.length ? fetchBotGuildMembership(env, fetcher) : null,
  ]);
  const storedMap = new Map(storedGroups.flatMap((map) => Array.from(map.entries())));

  const guilds: GuildSummary[] = authorizedGuilds.map(({ guild, reason }) => {
    const stored = storedMap.get(guild.id);
    const liveInstalled = recoveredId === guild.id || liveMembership?.ids.has(guild.id);
    const cachedDiagnostic = stored?.last_diagnostic_status ?? 'unknown';
    const diagnosticStatus = liveInstalled && cachedDiagnostic === 'not_installed' ? 'unknown'
      : !liveInstalled && liveMembership?.complete ? 'not_installed' : cachedDiagnostic;
    const installationStatus =
      liveInstalled || diagnosticStatus === 'healthy' || diagnosticStatus === 'missing_permissions'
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
      bannerHash: guild.banner ?? stored?.banner_hash ?? null,
      splashHash: guild.splash ?? stored?.splash_hash ?? null,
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
  const [botAccess, diagnosticsEnabled] = await Promise.all([
    inspectBotInstallation(env, guildId, fetcher),
    isGuildDiagnosticsEnabled(env.DB, guildId),
  ]);
  const isSuccessfulCheck =
    botAccess.installationStatus === 'installed' ||
    botAccess.installationStatus === 'not_installed';

  await upsertGuildDiagnostic(env.DB, {
    guildId,
    name: botAccess.guildNameFromBot ?? authz.guild.name,
    iconHash: botAccess.guildIconFromBot ?? authz.guild.icon,
    bannerHash: botAccess.guildBannerFromBot ?? authz.guild.banner ?? null,
    splashHash: botAccess.guildSplashFromBot ?? authz.guild.splash ?? null,
    installed: botAccess.installationStatus === 'installed',
    isSuccessfulCheck,
    diagnosticStatus: botAccess.diagnosticStatus,
    summary: botAccess.summary,
    hasAdministrator: botAccess.hasAdministratorGrant === true,
    checkedAt,
  });

  // Sync issue state cleanly without dispatching external notifications on GET
  const { issues } = await syncGuildIssuesFromCheck(env.DB, {
    guildId,
    botAccess,
    diagnosticsEnabled,
    checkedAt,
  });

  return guildDetailResponse(env, guildId, authz, botAccess, checkedAt, {
    userId: auth.session.user_id,
    issues,
  });
}

async function guildDetailResponse(
  env: Env,
  guildId: string,
  authz: { guild: DiscordPartialGuild; reason: UserAuthorityReason },
  botAccess: BotInspectionResult,
  checkedAt: string,
  options: { userId: string; issues?: GuildIssue[] },
): Promise<Response> {
  const [stored, auditEvents, issues, notifInfo] = await Promise.all([
    getAuthorizedGuildRecord(env.DB, guildId),
    listGuildAuditEvents(env.DB, guildId, 50),
    options.issues ? Promise.resolve(options.issues) : listGuildIssues(env.DB, guildId),
    listManagerNotifications(env.DB, options.userId, guildId, 1),
  ]);

  const diagnosticsEnabled = stored?.diagnostics_enabled !== 0;
  const lastSuccessfulCheckAt =
    stored?.last_successful_diagnostic_at ?? null;

  const detail: GuildDetail = {
    guild: {
      id: guildId,
      name: botAccess.guildNameFromBot ?? authz.guild.name,
      iconHash: botAccess.guildIconFromBot ?? authz.guild.icon,
      bannerHash: botAccess.guildBannerFromBot ?? stored?.banner_hash ?? authz.guild.banner ?? null,
      splashHash: botAccess.guildSplashFromBot ?? stored?.splash_hash ?? authz.guild.splash ?? null,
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
    issues,
    unreadNotificationCount: notifInfo.unreadCount,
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
    bannerHash: botAccess.guildBannerFromBot ?? authz.guild.banner ?? null,
    splashHash: botAccess.guildSplashFromBot ?? authz.guild.splash ?? null,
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
  const auditInsert = await insertAuditEventIdempotent(env.DB, {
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

  const { issues, transitions } = await syncGuildIssuesFromCheck(env.DB, {
    guildId,
    botAccess,
    diagnosticsEnabled,
    checkedAt,
    auditEventId: auditInsert.record.id,
  });

  if (transitions.length > 0) {
    await recordInAppTransitions(env.DB, {
      userId: auth.session.user_id,
      guildId,
      transitions,
      auditEventId: auditInsert.record.id,
      nowIso: checkedAt,
    });

    await maybeSendRealtimeUrgentAlert({
      request,
      env,
      auth,
      guild: authz.guild,
      guildId,
      botAccess,
      transitions,
      nowIso: checkedAt,
      fetcher,
    });
  }

  return guildDetailResponse(env, guildId, authz, botAccess, checkedAt, {
    userId: auth.session.user_id,
    issues,
  });
}

async function maybeSendRealtimeUrgentAlert(params: {
  request: Request;
  env: Env;
  auth: AuthenticatedContext;
  guild: DiscordPartialGuild;
  guildId: string;
  botAccess: BotInspectionResult;
  transitions: IssueTransition[];
  nowIso: string;
  fetcher: FetchLike;
}): Promise<void> {
  const { request, env, auth, guild, guildId, botAccess, transitions, nowIso, fetcher } = params;
  const urgentTransition = transitions.find(
    (t) =>
      (t.transition === 'opened' || t.transition === 'reopened') &&
      (t.issue.ruleKey === 'missing-administrator' ||
        t.issue.ruleKey === 'bot-not-installed' ||
        t.issue.ruleKey === 'bot-role-not-first'),
  );
  if (!urgentTransition) return;
  if (botAccess.installationStatus !== 'installed' || botAccess.hasAdministratorGrant !== true) return;

  const prefs = await getNotificationPreferences(env.DB, auth.session.user_id, guildId);
  if (
    !prefs.staffChannelEnabled ||
    !prefs.urgentAlertsEnabled ||
    prefs.cadence !== 'realtime' ||
    !prefs.staffChannelId ||
    isWithinQuietHours(prefs.quietHoursStart, prefs.quietHoursEnd) ||
    prefs.mutedRules.includes(urgentTransition.issue.ruleKey)
  ) {
    return;
  }

  const dedupeKey = `${urgentTransition.issue.issueKey}:${urgentTransition.transition}:${urgentTransition.issue.lastSeenAt}`;
  const existing = await env.DB.prepare(
    `SELECT id FROM notification_deliveries
     WHERE guild_id = ? AND destination_id = ? AND transition_dedupe_key = ?`,
  )
    .bind(guildId, prefs.staffChannelId, dedupeKey)
    .first<{ id: string }>();
  if (existing) return;

  const context = await fetchDiscordGuildLiveContext(env, guildId, auth.session.user_id, guild, fetcher);
  if (context.status !== 'ok' || !context.guild || !context.channels) return;

  const targetChannel = context.channels.find((ch) => ch.id === prefs.staffChannelId);
  if (!targetChannel) return;

  const viewerVisible = canViewerSeeChannel({
    channel: targetChannel,
    guild: context.guild,
    viewerUserId: auth.session.user_id,
    viewerMember: context.viewerMember,
    viewerIsOwnerFromOAuth: guild.owner,
    viewerGuildPermsFromOAuth: parseRawBits(guild.permissions),
  });
  if (!viewerVisible) return;

  const appOrigin = isConfiguredValue(env.APP_ORIGIN)
    ? new URL(env.APP_ORIGIN).origin
    : new URL(request.url).origin;
  const issueUrl = `${appOrigin}/app/servers/${guildId}/issues/${urgentTransition.issue.id}`;
  const allowedRoleIds = prefs.allowRoleMentions.filter((id) =>
    context.guild!.roles.some((r) => r.id === id && r.id !== guildId),
  );
  const rolePrefix = allowedRoleIds.length > 0 ? `${allowedRoleIds.map((id) => `<@&${id}>`).join(' ')}\n` : '';
  const content = `${rolePrefix}**Urgent Intendant alert — ${context.guild.name}**\n${urgentTransition.issue.title}\n${urgentTransition.issue.reason}\nReview issue: ${issueUrl}`;

  const deliveryId = `del_${crypto.randomUUID()}`;
  const channelLabel = `#${targetChannel.name ?? targetChannel.id}`;

  await env.DB.prepare(
    `INSERT OR IGNORE INTO notification_deliveries (
       id, guild_id, initiated_by_user_id, destination_type, destination_id,
       destination_label, category, transition_dedupe_key, payload_summary,
       allowed_role_ids_json, status, provider_message_id, error_message,
       attempt_count, created_at, updated_at
     ) VALUES (?, ?, ?, 'staff_channel', ?, ?, 'urgent_alert', ?, ?, ?, 'pending', NULL, NULL, 1, ?, ?)`,
  )
    .bind(
      deliveryId,
      guildId,
      auth.session.user_id,
      targetChannel.id,
      channelLabel,
      dedupeKey,
      urgentTransition.issue.title,
      JSON.stringify(allowedRoleIds),
      nowIso,
      nowIso,
    )
    .run();

  const sendResult = await postDiscordChannelMessage(
    env,
    {
      channelId: targetChannel.id,
      content,
      allowedRoleIds,
    },
    fetcher,
  );

  const finalStatus = sendResult.ok
    ? 'sent'
    : sendResult.kind === 'ambiguous'
      ? 'ambiguous'
      : sendResult.kind === 'rate_limited'
        ? 'rate_limited'
        : sendResult.kind === 'blocked_permissions'
          ? 'blocked_permissions'
          : 'failed';

  await env.DB.prepare(
    `UPDATE notification_deliveries
     SET status = ?, provider_message_id = ?, error_message = ?, updated_at = ?
     WHERE id = ? AND guild_id = ?`,
  )
    .bind(
      finalStatus,
      sendResult.ok ? sendResult.messageId : null,
      sendResult.ok ? null : sendResult.error,
      new Date().toISOString(),
      deliveryId,
      guildId,
    )
    .run();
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

  if (guildId !== null && !isValidSnowflake(guildId)) {
    return errorResponse(400, 'Invalid Discord server identifier.', 'INVALID_GUILD_ID');
  }

  let gateEnabled = env.SITE_ACCESS_ENFORCEMENT === 'enforced';
  if (!gateEnabled) {
    try {
      const settings = await readSiteAccessSettings(env.DB);
      gateEnabled = settings.gateEnabled;
    } catch {
      return errorResponse(503, 'Site access verification is temporarily unavailable.', 'SITE_ACCESS_UNAVAILABLE');
    }
  }

  if (gateEnabled || guildId !== null) {
    const siteAuth = await authorizeProtectedSiteRequest(request, env);
    if (!siteAuth.ok && (gateEnabled || siteAuth.response.status !== 401 || guildId !== null)) {
      return siteAuth.response;
    }
  }

  if (guildId !== null) {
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

export async function handleListGuildIssues(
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
  if (!authz.ok) return authz.response;

  const issues = await listGuildIssues(env.DB, guildId);
  return jsonResponse({ issues });
}

export async function handleAcknowledgeGuildIssue(
  request: Request,
  env: Env,
  guildId: string,
  issueId: string,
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
  if (!authz.ok) return authz.response;

  const existing = await getGuildIssueById(env.DB, guildId, issueId);
  if (!existing) {
    return errorResponse(404, 'Issue not found for this server.', 'ISSUE_NOT_FOUND');
  }

  const nowIso = new Date().toISOString();
  const actorLabel = auth.session.global_name ?? auth.session.username;
  const auditInsert = await insertAuditEventIdempotent(env.DB, {
    id: crypto.randomUUID(),
    guildId,
    interactionId: null,
    source: 'dashboard',
    action: 'issue.acknowledge',
    actorUserId: auth.session.user_id,
    actorLabel,
    outcome: 'ok',
    summary: `Acknowledged issue: ${existing.title}.`,
    detail: { issueId: existing.id, ruleKey: existing.ruleKey },
    createdAt: nowIso,
  });

  const updated = await acknowledgeGuildIssue(env.DB, {
    guildId,
    issueId,
    actorUserId: auth.session.user_id,
    auditEventId: auditInsert.record.id,
    nowIso,
  });

  const [issues, auditEvents] = await Promise.all([
    listGuildIssues(env.DB, guildId),
    listGuildAuditEvents(env.DB, guildId, 50),
  ]);

  return jsonResponse({ issue: updated ?? existing, issues, auditEvents });
}

export async function handleReopenGuildIssue(
  request: Request,
  env: Env,
  guildId: string,
  issueId: string,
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
  if (!authz.ok) return authz.response;

  const existing = await getGuildIssueById(env.DB, guildId, issueId);
  if (!existing) {
    return errorResponse(404, 'Issue not found for this server.', 'ISSUE_NOT_FOUND');
  }

  const nowIso = new Date().toISOString();
  const actorLabel = auth.session.global_name ?? auth.session.username;
  const auditInsert = await insertAuditEventIdempotent(env.DB, {
    id: crypto.randomUUID(),
    guildId,
    interactionId: null,
    source: 'dashboard',
    action: 'issue.reopen',
    actorUserId: auth.session.user_id,
    actorLabel,
    outcome: 'ok',
    summary: `Reopened issue for tracking: ${existing.title}.`,
    detail: { issueId: existing.id, ruleKey: existing.ruleKey },
    createdAt: nowIso,
  });

  const updated = await reopenGuildIssue(env.DB, {
    guildId,
    issueId,
    auditEventId: auditInsert.record.id,
    nowIso,
  });

  const [issues, auditEvents] = await Promise.all([
    listGuildIssues(env.DB, guildId),
    listGuildAuditEvents(env.DB, guildId, 50),
  ]);

  return jsonResponse({ issue: updated ?? existing, issues, auditEvents });
}

export async function handleGetDiscordNativeAuditLog(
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
  if (!authz.ok) return authz.response;

  const nativeAudit = await fetchDiscordNativeAuditLog(env, guildId, fetcher);
  return jsonResponse(nativeAudit);
}

export async function handleGetAuditEventDetail(
  request: Request,
  env: Env,
  guildId: string,
  auditId: string,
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
  if (!authz.ok) return authz.response;

  const event = await getAuditEventById(env.DB, guildId, auditId);
  if (!event) {
    return errorResponse(404, 'Audit event not found for this server.', 'AUDIT_NOT_FOUND');
  }
  return jsonResponse({ event });
}
