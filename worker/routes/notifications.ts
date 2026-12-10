import type {
  DeliveryStatus,
  IssueSeverity,
  NotificationCadence,
  NotificationPreferences,
  NotificationsWorkspaceResponse,
  StaffChannelOption,
} from '../../shared/types';
import { insertAuditEventIdempotent } from '../lib/db';
import {
  DISCORD_PERMISSIONS,
  fetchDiscordGuildLiveContext,
  inspectBotInstallation,
  postDiscordChannelMessage,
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
import { listGuildIssues } from '../lib/issues';
import {
  buildCompactDigestPreview,
  getNotificationPreferences,
  isWithinQuietHours,
  listManagerNotifications,
  listNotificationDeliveries,
  markAllManagerNotificationsRead,
  markManagerNotificationRead,
  saveNotificationPreferences,
} from '../lib/notifications';
import { canViewerSeeChannel, parseRawBits } from '../lib/roles';
import type { DiscordChannel, DiscordGuild, DiscordMember, Env } from '../types';
import { resolveAuthenticatedSession } from './auth';
import { authorizeGuildLive } from './guilds';

const VALID_SEVERITIES = new Set<IssueSeverity>(['error', 'warning', 'unknown']);
const VALID_CADENCES = new Set<NotificationCadence>(['realtime', 'daily', 'weekly', 'disabled']);
const VALID_TIME_RE = /^([01]\d|2[0-3]):[0-5]\d$/;

function canBotSendToChannel(params: {
  guild: DiscordGuild;
  botMember: DiscordMember | null;
  channel: DiscordChannel;
}): boolean {
  const { guild, botMember, channel } = params;
  if (channel.type !== 0 && channel.type !== 5) return false;
  if (!botMember) return false;

  const roleMap = new Map(guild.roles.map((r) => [r.id, r]));
  let base = 0n;
  const everyone = roleMap.get(guild.id);
  if (everyone) base |= parseRawBits(everyone.permissions);
  for (const rId of botMember.roles) {
    const r = roleMap.get(rId);
    if (r) base |= parseRawBits(r.permissions);
  }
  if (botMember.permissions) base |= parseRawBits(botMember.permissions);

  if ((base & DISCORD_PERMISSIONS.ADMINISTRATOR) !== 0n) return true;

  let perms = base;
  const overwrites = channel.permission_overwrites ?? [];
  const everyoneOw = overwrites.find((o) => o.type === 0 && o.id === guild.id);
  if (everyoneOw) {
    perms &= ~parseRawBits(everyoneOw.deny);
    perms |= parseRawBits(everyoneOw.allow);
  }
  let roleAllow = 0n;
  let roleDeny = 0n;
  const botRoleSet = new Set(botMember.roles);
  for (const ow of overwrites) {
    if (ow.type === 0 && ow.id !== guild.id && botRoleSet.has(ow.id)) {
      roleAllow |= parseRawBits(ow.allow);
      roleDeny |= parseRawBits(ow.deny);
    }
  }
  perms &= ~roleDeny;
  perms |= roleAllow;

  if (botMember.user?.id) {
    const memberOw = overwrites.find((o) => o.type === 1 && o.id === botMember.user!.id);
    if (memberOw) {
      perms &= ~parseRawBits(memberOw.deny);
      perms |= parseRawBits(memberOw.allow);
    }
  }

  return (
    (perms & DISCORD_PERMISSIONS.VIEW_CHANNEL) !== 0n &&
    (perms & DISCORD_PERMISSIONS.SEND_MESSAGES) !== 0n
  );
}

function getAppOrigin(request: Request, env: Env): string {
  if (isConfiguredValue(env.APP_ORIGIN)) {
    try {
      return new URL(env.APP_ORIGIN).origin;
    } catch {
      // Fallback below
    }
  }
  return new URL(request.url).origin;
}

export async function handleGetNotifications(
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

  const [{ inbox, unreadCount }, preferences, deliveries, issues, context] = await Promise.all([
    listManagerNotifications(env.DB, auth.session.user_id, guildId),
    getNotificationPreferences(env.DB, auth.session.user_id, guildId),
    listNotificationDeliveries(env.DB, guildId),
    listGuildIssues(env.DB, guildId),
    fetchDiscordGuildLiveContext(env, guildId, auth.session.user_id, authz.guild, fetcher),
  ]);

  const availableChannels: StaffChannelOption[] = [];
  let channelsStatus: NotificationsWorkspaceResponse['channelsStatus'] = 'unavailable';
  let channelsNote = context.statusMessage;

  if (context.status === 'not_installed') {
    channelsStatus = 'not_installed';
    channelsNote = 'Intendant is not installed on this server yet, so staff channels cannot be verified.';
  } else if (context.status === 'ok' && context.guild && context.channels) {
    const viewerPerms = parseRawBits(authz.guild.permissions);
    const canEval =
      authz.guild.owner ||
      context.guild.owner_id === auth.session.user_id ||
      (viewerPerms & DISCORD_PERMISSIONS.ADMINISTRATOR) !== 0n ||
      context.viewerMember !== null;

    if (canEval) {
      const categoriesById = new Map(
        context.channels
          .filter((ch) => ch.type === 4 && ch.name)
          .map((ch) => [ch.id, ch.name as string]),
      );
      for (const ch of context.channels) {
        if (ch.type !== 0 && ch.type !== 5) continue;
        const viewerVisible = canViewerSeeChannel({
          channel: ch,
          guild: context.guild,
          viewerUserId: auth.session.user_id,
          viewerMember: context.viewerMember,
          viewerIsOwnerFromOAuth: authz.guild.owner,
          viewerGuildPermsFromOAuth: viewerPerms,
        });
        if (!viewerVisible) continue;
        availableChannels.push({
          id: ch.id,
          name: ch.name ?? `channel-${ch.id}`,
          categoryName: ch.parent_id ? (categoriesById.get(ch.parent_id) ?? null) : null,
          botCanSend: canBotSendToChannel({
            guild: context.guild,
            botMember: context.botMember,
            channel: ch,
          }),
        });
      }
      channelsStatus = 'available';
      channelsNote =
        availableChannels.length > 0
          ? `Showing ${availableChannels.length} text channels your account can view in Discord.`
          : 'No visible text channels were returned for your account.';
    } else {
      channelsStatus = 'unavailable';
      channelsNote = 'Your server membership could not be verified, so channel choices are hidden.';
    }
  }

  const appOrigin = getAppOrigin(request, env);
  const digestPreview = buildCompactDigestPreview({
    guildId,
    guildName: authz.guild.name,
    issues,
    appOrigin,
  });

  const payload: NotificationsWorkspaceResponse = {
    guild: {
      id: guildId,
      name: context.guild?.name ?? authz.guild.name,
      iconHash: context.guild?.icon ?? authz.guild.icon,
      bannerHash: context.guild?.banner ?? authz.guild.banner ?? null,
      splashHash: context.guild?.splash ?? authz.guild.splash ?? null,
      authorityReason: authz.reason,
      installationStatus:
        context.status === 'ok'
          ? 'installed'
          : context.status === 'not_installed'
            ? 'not_installed'
            : 'unavailable',
      diagnosticStatus: 'unknown',
      diagnosticsEnabled: true,
      lastDiagnosticAt: null,
      lastSuccessfulCheckAt: null,
    },
    inbox,
    unreadCount,
    preferences,
    deliveries,
    availableChannels,
    channelsStatus,
    channelsNote,
    digestPreview,
    dmSupportNote:
      'Direct-message personal delivery shares the same subscription schema and requires confirmed DM channel capability from Discord before enabling live sends. Use in-app Inbox or verified staff-channel delivery in the meantime.',
  };

  return jsonResponse(payload);
}

export async function handleUpdateNotificationPreferences(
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

  let body: Record<string, unknown>;
  try {
    body = (await request.json()) as Record<string, unknown>;
  } catch {
    return errorResponse(400, 'Invalid JSON payload.', 'INVALID_JSON');
  }

  // Reject unsafe mention flags or @everyone role ID explicitly
  if (
    body.mentionEveryone === true ||
    body.allowEveryone === true ||
    body.allowUserMentions === true ||
    (Array.isArray(body.allowRoleMentions) && body.allowRoleMentions.includes(guildId))
  ) {
    return errorResponse(
      400,
      'Broad @everyone, @here, and arbitrary user mentions are disallowed by Intendant policy.',
      'UNSAFE_MENTIONS_BLOCKED',
    );
  }

  const existing = await getNotificationPreferences(env.DB, auth.session.user_id, guildId);

  const enabledSeverities: IssueSeverity[] = Array.isArray(body.enabledSeverities)
    ? body.enabledSeverities.filter((s): s is IssueSeverity => typeof s === 'string' && VALID_SEVERITIES.has(s as IssueSeverity))
    : existing.enabledSeverities;

  const mutedRules: string[] = Array.isArray(body.mutedRules)
    ? body.mutedRules
        .filter((r): r is string => typeof r === 'string' && /^[a-z0-9-]{2,64}$/.test(r))
        .slice(0, 20)
    : existing.mutedRules;

  const cadence =
    typeof body.cadence === 'string' && VALID_CADENCES.has(body.cadence as NotificationCadence)
      ? (body.cadence as NotificationCadence)
      : existing.cadence;

  const quietHoursStart =
    body.quietHoursStart === null
      ? null
      : typeof body.quietHoursStart === 'string' && VALID_TIME_RE.test(body.quietHoursStart)
        ? body.quietHoursStart
        : existing.quietHoursStart;

  const quietHoursEnd =
    body.quietHoursEnd === null
      ? null
      : typeof body.quietHoursEnd === 'string' && VALID_TIME_RE.test(body.quietHoursEnd)
        ? body.quietHoursEnd
        : existing.quietHoursEnd;

  const staffChannelId =
    body.staffChannelId === null
      ? null
      : typeof body.staffChannelId === 'string' && isValidSnowflake(body.staffChannelId)
        ? body.staffChannelId
        : existing.staffChannelId;

  const staffChannelName =
    body.staffChannelId === null
      ? null
      : typeof body.staffChannelName === 'string'
        ? body.staffChannelName.trim().slice(0, 64)
        : existing.staffChannelName;

  const staffChannelEnabled =
    typeof body.staffChannelEnabled === 'boolean'
      ? body.staffChannelEnabled
      : existing.staffChannelEnabled;

  const urgentAlertsEnabled =
    typeof body.urgentAlertsEnabled === 'boolean'
      ? body.urgentAlertsEnabled
      : existing.urgentAlertsEnabled;

  const dmOptIn =
    typeof body.dmOptIn === 'boolean'
      ? body.dmOptIn
      : existing.dmOptIn;

  const allowRoleMentions = Array.isArray(body.allowRoleMentions)
    ? body.allowRoleMentions
        .filter((r): r is string => typeof r === 'string' && isValidSnowflake(r) && r !== guildId)
        .slice(0, 5)
    : existing.allowRoleMentions;

  const nowIso = new Date().toISOString();
  const updated: NotificationPreferences = {
    guildId,
    enabledSeverities,
    mutedRules,
    cadence,
    quietHoursStart,
    quietHoursEnd,
    timezone: 'UTC',
    staffChannelId,
    staffChannelName,
    staffChannelEnabled,
    urgentAlertsEnabled,
    allowRoleMentions,
    dmOptIn,
    updatedAt: nowIso,
  };

  await saveNotificationPreferences(env.DB, auth.session.user_id, guildId, updated);

  const actorLabel = auth.session.global_name ?? auth.session.username;
  await insertAuditEventIdempotent(env.DB, {
    id: crypto.randomUUID(),
    guildId,
    interactionId: null,
    source: 'dashboard',
    action: 'notifications.preferences',
    actorUserId: auth.session.user_id,
    actorLabel,
    outcome: 'ok',
    summary: updated.staffChannelEnabled
      ? `Updated notification preferences (cadence: ${updated.cadence}, staff channel enabled).`
      : `Updated notification preferences (cadence: ${updated.cadence}, staff channel disabled).`,
    detail: {
      cadence: updated.cadence,
      staffChannelEnabled: updated.staffChannelEnabled,
      staffChannelId: updated.staffChannelId,
      urgentAlertsEnabled: updated.urgentAlertsEnabled,
    },
    createdAt: nowIso,
  });

  return jsonResponse({ preferences: updated });
}

export async function handleMarkNotificationRead(
  request: Request,
  env: Env,
  guildId: string,
  notificationId: string,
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

  const nowIso = new Date().toISOString();
  if (notificationId === 'all') {
    await markAllManagerNotificationsRead(env.DB, auth.session.user_id, guildId, nowIso);
  } else {
    const found = await markManagerNotificationRead(
      env.DB,
      auth.session.user_id,
      guildId,
      notificationId,
      nowIso,
    );
    if (!found) {
      return errorResponse(404, 'Notification not found for this server.', 'NOT_FOUND');
    }
  }

  const { unreadCount } = await listManagerNotifications(env.DB, auth.session.user_id, guildId, 1);
  return jsonResponse({ ok: true, unreadCount });
}

export async function handleSendStaffNotification(
  request: Request,
  env: Env,
  guildId: string,
  category: 'test' | 'digest',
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

  let body: {
    channelId?: unknown;
    transitionDedupeKey?: unknown;
    mentionEveryone?: unknown;
    reconcileAction?: unknown;
    reconcileDeliveryId?: unknown;
  } = {};
  try {
    const text = await request.text();
    if (text.trim()) {
      body = JSON.parse(text) as typeof body;
    }
  } catch {
    return errorResponse(400, 'Invalid JSON body.', 'INVALID_JSON');
  }

  if (body.mentionEveryone === true) {
    return errorResponse(
      400,
      'Unsafe @everyone/@here mentions are rejected by Intendant.',
      'UNSAFE_MENTIONS_BLOCKED',
    );
  }

  const prefs = await getNotificationPreferences(env.DB, auth.session.user_id, guildId);
  const nowIso = new Date().toISOString();
  const actorLabel = auth.session.global_name ?? auth.session.username;

  // Allow explicit reconciliation of a prior ambiguous delivery attempt
  if (typeof body.reconcileDeliveryId === 'string' && body.reconcileAction === 'mark_confirmed') {
    const res = await env.DB.prepare(
      `UPDATE notification_deliveries
       SET status = 'sent', error_message = NULL, updated_at = ?
       WHERE id = ? AND guild_id = ? AND status = 'ambiguous'`,
    )
      .bind(nowIso, body.reconcileDeliveryId, guildId)
      .run();
    if ((res.meta?.changes ?? 0) === 0) {
      return errorResponse(404, 'Ambiguous delivery record not found.', 'NOT_FOUND');
    }
    const deliveries = await listNotificationDeliveries(env.DB, guildId);
    return jsonResponse({ ok: true, reconciled: true, deliveries });
  }

  const targetChannelId =
    typeof body.channelId === 'string' && isValidSnowflake(body.channelId)
      ? body.channelId
      : prefs.staffChannelId;

  if (!targetChannelId) {
    return errorResponse(
      400,
      'Select a verified Discord staff channel before sending.',
      'STAFF_CHANNEL_NOT_SELECTED',
    );
  }

  if (!prefs.staffChannelEnabled || prefs.cadence === 'disabled') {
    const blockedId = `del_${crypto.randomUUID()}`;
    await env.DB.prepare(
      `INSERT INTO notification_deliveries (
         id, guild_id, initiated_by_user_id, destination_type, destination_id,
         destination_label, category, transition_dedupe_key, payload_summary,
         allowed_role_ids_json, status, provider_message_id, error_message,
         attempt_count, created_at, updated_at
       ) VALUES (?, ?, ?, 'staff_channel', ?, ?, ?, NULL, ?, ?, 'blocked_disabled', NULL, ?, 1, ?, ?)`,
    )
      .bind(
        blockedId,
        guildId,
        auth.session.user_id,
        targetChannelId,
        prefs.staffChannelName ?? `#${targetChannelId}`,
        category,
        'Blocked because staff-channel delivery or cadence is disabled.',
        JSON.stringify(prefs.allowRoleMentions),
        'Staff-channel delivery is disabled for this server.',
        nowIso,
        nowIso,
      )
      .run();

    return errorResponse(
      409,
      'Staff-channel delivery is disabled. Enable it in Delivery setup before sending.',
      'DELIVERY_DISABLED',
    );
  }

  if (category === 'digest' && isWithinQuietHours(prefs.quietHoursStart, prefs.quietHoursEnd)) {
    return errorResponse(
      409,
      'Quiet hours are currently active; digest delivery is deferred.',
      'QUIET_HOURS_ACTIVE',
    );
  }

  // Enforce Administrator requirement + live channel/visibility check before Discord write
  const [botAccess, context, issues] = await Promise.all([
    inspectBotInstallation(env, guildId, fetcher),
    fetchDiscordGuildLiveContext(env, guildId, auth.session.user_id, authz.guild, fetcher),
    listGuildIssues(env.DB, guildId),
  ]);

  if (botAccess.installationStatus !== 'installed' || botAccess.hasAdministratorGrant !== true) {
    return errorResponse(
      409,
      'Discord must verify Administrator before Intendant can post to a staff channel.',
      'BOT_ADMINISTRATOR_REQUIRED',
    );
  }

  if (context.status !== 'ok' || !context.guild || !context.channels) {
    return errorResponse(
      503,
      'Could not verify live Discord channel details right now.',
      'DISCORD_API_UNAVAILABLE',
    );
  }

  const targetChannel = context.channels.find((ch) => ch.id === targetChannelId);
  const viewerBits = parseRawBits(authz.guild.permissions);
  const viewerVisible = targetChannel
    ? canViewerSeeChannel({
        channel: targetChannel,
        guild: context.guild,
        viewerUserId: auth.session.user_id,
        viewerMember: context.viewerMember,
        viewerIsOwnerFromOAuth: authz.guild.owner,
        viewerGuildPermsFromOAuth: viewerBits,
      })
    : false;

  if (!targetChannel || !viewerVisible || !canBotSendToChannel({
    guild: context.guild,
    botMember: context.botMember,
    channel: targetChannel,
  })) {
    return errorResponse(
      403,
      'Selected channel could not be verified for your account and bot delivery.',
      'STAFF_CHANNEL_UNVERIFIED',
    );
  }

  const dedupeKey =
    typeof body.transitionDedupeKey === 'string' && body.transitionDedupeKey.trim().length > 0
      ? body.transitionDedupeKey.trim().slice(0, 120)
      : null;

  if (dedupeKey) {
    const existingDelivery = await env.DB.prepare(
      `SELECT id, status, error_message
       FROM notification_deliveries
       WHERE guild_id = ? AND destination_id = ? AND transition_dedupe_key = ?`,
    )
      .bind(guildId, targetChannel.id, dedupeKey)
      .first<{ id: string; status: DeliveryStatus; error_message: string | null }>();

    if (existingDelivery) {
      if (existingDelivery.status === 'sent') {
        const deliveries = await listNotificationDeliveries(env.DB, guildId);
        return jsonResponse({ ok: true, deduplicated: true, deliveryId: existingDelivery.id, deliveries });
      }
      if (existingDelivery.status === 'ambiguous' && body.reconcileAction !== 'retry_after_reconcile') {
        return errorResponse(
          409,
          'Previous delivery attempt had an ambiguous network outcome. Reconcile before retrying to avoid duplicate channel posts.',
          'DELIVERY_RECONCILIATION_REQUIRED',
        );
      }
    }
  }

  const appOrigin = getAppOrigin(request, env);
  const digest = buildCompactDigestPreview({
    guildId,
    guildName: context.guild.name,
    issues,
    appOrigin,
  });

  const allowedRoleMentions = prefs.allowRoleMentions.filter((rId) =>
    context.guild!.roles.some((role) => role.id === rId && role.id !== guildId),
  );
  const rolePrefix =
    allowedRoleMentions.length > 0
      ? `${allowedRoleMentions.map((id) => `<@&${id}>`).join(' ')}\n`
      : '';

  const messageContent =
    category === 'test'
      ? `${rolePrefix}**Intendant test notification — ${context.guild.name}**\nStaff channel delivery is verified for \`#${targetChannel.name ?? targetChannel.id}\`.\nDashboard: ${digest.linkUrl}`
      : `${rolePrefix}**${digest.headline}**\n${digest.bodyLines.join('\n')}`;

  const deliveryId = `del_${crypto.randomUUID()}`;
  const channelLabel = `#${targetChannel.name ?? targetChannel.id}`;
  const payloadSummary =
    category === 'test'
      ? `Test notification to ${channelLabel}`
      : `${digest.headline}`;

  await env.DB.prepare(
    `INSERT INTO notification_deliveries (
       id, guild_id, initiated_by_user_id, destination_type, destination_id,
       destination_label, category, transition_dedupe_key, payload_summary,
       allowed_role_ids_json, status, provider_message_id, error_message,
       attempt_count, created_at, updated_at
     ) VALUES (?, ?, ?, 'staff_channel', ?, ?, ?, ?, ?, ?, 'pending', NULL, NULL, 1, ?, ?)
     ON CONFLICT(guild_id, destination_id, transition_dedupe_key) WHERE transition_dedupe_key IS NOT NULL DO UPDATE SET
       status = 'pending',
       attempt_count = notification_deliveries.attempt_count + 1,
       updated_at = excluded.updated_at`,
  )
    .bind(
      deliveryId,
      guildId,
      auth.session.user_id,
      targetChannel.id,
      channelLabel,
      category,
      dedupeKey,
      payloadSummary,
      JSON.stringify(allowedRoleMentions),
      nowIso,
      nowIso,
    )
    .run();

  const sendResult = await postDiscordChannelMessage(
    env,
    {
      channelId: targetChannel.id,
      content: messageContent,
      allowedRoleIds: allowedRoleMentions,
    },
    fetcher,
  );

  const finalStatus: DeliveryStatus = sendResult.ok
    ? 'sent'
    : sendResult.kind === 'ambiguous'
      ? 'ambiguous'
      : sendResult.kind === 'rate_limited'
        ? 'rate_limited'
        : sendResult.kind === 'blocked_permissions'
          ? 'blocked_permissions'
          : 'failed';

  const updatedAt = new Date().toISOString();
  await env.DB.prepare(
    `UPDATE notification_deliveries
     SET status = ?,
         provider_message_id = ?,
         error_message = ?,
         updated_at = ?
     WHERE guild_id = ? AND destination_id = ? AND (id = ? OR transition_dedupe_key = ?)`,
  )
    .bind(
      finalStatus,
      sendResult.ok ? sendResult.messageId : null,
      sendResult.ok ? null : sendResult.error,
      updatedAt,
      guildId,
      targetChannel.id,
      deliveryId,
      dedupeKey ?? '__no_dedupe_key__',
    )
    .run();

  await insertAuditEventIdempotent(env.DB, {
    id: crypto.randomUUID(),
    guildId,
    interactionId: null,
    source: 'dashboard',
    action: category === 'test' ? 'notifications.test_send' : 'notifications.digest_send',
    actorUserId: auth.session.user_id,
    actorLabel,
    outcome: sendResult.ok ? 'ok' : sendResult.kind === 'blocked_permissions' ? 'missing_permissions' : 'unavailable',
    summary: sendResult.ok
      ? `Delivered ${category} notification to ${channelLabel}.`
      : `Staff-channel ${category} delivery ended as ${finalStatus}: ${sendResult.error}`,
    detail: {
      channelId: targetChannel.id,
      status: finalStatus,
      allowedRoleMentions,
    },
    createdAt: updatedAt,
  });

  const deliveries = await listNotificationDeliveries(env.DB, guildId);

  if (!sendResult.ok) {
    return jsonResponse(
      {
        ok: false,
        status: finalStatus,
        error: sendResult.error,
        deliveries,
      },
      { status: finalStatus === 'rate_limited' ? 429 : 502 },
    );
  }

  return jsonResponse({
    ok: true,
    status: finalStatus,
    messageId: sendResult.messageId,
    deliveries,
  });
}
