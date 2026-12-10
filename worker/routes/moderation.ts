import {
  buildModerationDmNotice,
  formatModerationDuration,
  isModerationAction,
  isValidTimeoutMinutes,
  isValidWarnThreshold,
  moderationActionLabel,
  normalizeModerationReason,
  type ModerationAction,
  type ModerationChannelOption,
  type ModerationDmStatus,
  type ModerationMemberOption,
  type ModerationWorkspaceResponse,
} from '../../shared/moderation';
import { insertAuditEventIdempotent } from '../lib/db';
import {
  banDiscordGuildMember,
  createDiscordBotMessage,
  createDiscordDmChannel,
  DISCORD_PERMISSIONS,
  fetchDiscordGuildLiveContext,
  fetchDiscordGuildMemberById,
  fetchDiscordGuildMembersPage,
  kickDiscordGuildMember,
  patchDiscordGuildMemberTimeout,
  postDiscordChannelMessage,
  unbanDiscordGuildMember,
  type FetchLike,
} from '../lib/discord-api';
import { ensureGuildParentRow } from '../lib/embeds-store';
import {
  errorResponse,
  isValidSnowflake,
  jsonResponse,
  verifyCsrfHeader,
  verifySameOrigin,
} from '../lib/http';
import {
  countActiveWarningsForUser,
  evaluateModerationSafety,
  getModerationSettings,
  insertModerationCase,
  listActiveWarningCounts,
  listModerationCases,
} from '../lib/moderation';
import { canViewerSeeChannel, compareRolesHighestFirst, parseRawBits } from '../lib/roles';
import type { DiscordChannel, DiscordGuild, DiscordMember, Env } from '../types';
import { resolveAuthenticatedSession } from './auth';
import { authorizeGuildLive } from './guilds';

function canBotSendToModChannel(
  guild: DiscordGuild,
  botMember: DiscordMember | null,
  channel: DiscordChannel,
): boolean {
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
  return (
    (base & DISCORD_PERMISSIONS.VIEW_CHANNEL) !== 0n &&
    (base & DISCORD_PERMISSIONS.SEND_MESSAGES) !== 0n
  );
}

async function tryDeliverModerationDm(
  env: Env,
  params: {
    userId: string;
    guildName: string;
    action: ModerationAction;
    reason: string;
    caseNumber: number;
    durationMinutes?: number | null;
  },
  fetcher: FetchLike,
): Promise<ModerationDmStatus> {
  const dm = await createDiscordDmChannel(env, params.userId, fetcher);
  if (!dm.ok) {
    return dm.kind === 'closed_dm' ? 'dm_closed' : 'failed';
  }
  const send = await createDiscordBotMessage(
    env,
    {
      targetChannelOrThreadId: dm.channelId,
      payload: {
        content: buildModerationDmNotice(params),
      },
      allowedRoleIds: [],
    },
    fetcher,
  );
  if (!send.ok) {
    return send.errorCode === 'DISCORD_FORBIDDEN' ? 'dm_closed' : 'failed';
  }
  return 'sent';
}

async function tryPostModerationLog(
  env: Env,
  params: {
    logChannelId: string | null;
    caseNumber: number;
    action: ModerationAction;
    targetUserId: string;
    targetUsername: string;
    actorLabel: string;
    reason: string;
    durationMinutes?: number | null;
  },
  fetcher: FetchLike,
): Promise<string | null> {
  if (!params.logChannelId) return null;
  const durationLine =
    params.action === 'timeout' && params.durationMinutes
      ? `\nDuration: ${formatModerationDuration(params.durationMinutes)}`
      : '';
  const result = await postDiscordChannelMessage(
    env,
    {
      channelId: params.logChannelId,
      content:
        `Case #${params.caseNumber} · **${moderationActionLabel(params.action)}**\n` +
        `Member: ${params.targetUsername} (\`${params.targetUserId}\`)\n` +
        `Moderator: ${params.actorLabel}${durationLine}\n` +
        `Reason: ${params.reason}`,
      allowedRoleIds: [],
    },
    fetcher,
  );
  return result.ok ? result.messageId : null;
}

export async function handleModeration(
  request: Request,
  env: Env,
  guildId: string,
  caseId: string | null,
  subRoute: 'settings' | 'cases' | 'revoke' | null,
  fetcher: FetchLike = fetch,
  now = Date.now(),
): Promise<Response> {
  if (!isValidSnowflake(guildId)) {
    return errorResponse(400, 'Invalid Discord server identifier.', 'INVALID_GUILD_ID');
  }

  const auth = await resolveAuthenticatedSession(request, env);
  if (!auth) {
    return errorResponse(401, 'Authentication required.', 'UNAUTHENTICATED');
  }

  const isMutation = request.method !== 'GET';
  if (isMutation) {
    if (!verifySameOrigin(request, env)) {
      return errorResponse(403, 'Cross-origin mutation rejected.', 'ORIGIN_MISMATCH');
    }
    if (!(await verifyCsrfHeader(request, auth.session.csrf_token_hash))) {
      return errorResponse(403, 'Invalid or missing CSRF token.', 'CSRF_INVALID');
    }
  }

  const authz = await authorizeGuildLive(auth, env, guildId, fetcher);
  if (!authz.ok) return authz.response;

  const nowIso = new Date(now).toISOString();
  const actorUserId = auth.session.user_id;
  const actorLabel = auth.session.global_name ?? auth.session.username;

  if (request.method === 'GET' && subRoute === null) {
    const url = new URL(request.url);
    const rawAction = url.searchParams.get('action');
    const actionFilter = rawAction && isModerationAction(rawAction) ? rawAction : null;
    const rawTarget = url.searchParams.get('target');
    const targetFilter = rawTarget && isValidSnowflake(rawTarget) ? rawTarget : null;
    const searchQuery = url.searchParams.get('q')?.trim().slice(0, 64) ?? null;

    const [context, membersRes, settings, cases, activeWarningsByUser] = await Promise.all([
      fetchDiscordGuildLiveContext(env, guildId, actorUserId, authz.guild, fetcher),
      fetchDiscordGuildMembersPage(env, guildId, { limit: 50 }, fetcher),
      getModerationSettings(env.DB, guildId),
      listModerationCases(env.DB, guildId, {
        action: actionFilter,
        targetUserId: targetFilter,
        query: searchQuery,
      }),
      listActiveWarningCounts(env.DB, guildId),
    ]);

    const viewerBits = parseRawBits(authz.guild.permissions);
    const availableChannels: ModerationChannelOption[] = [];
    if (context.status === 'ok' && context.guild && context.channels) {
      const categoriesById = new Map(
        context.channels
          .filter((ch) => ch.type === 4 && ch.name)
          .map((ch) => [ch.id, ch.name as string]),
      );
      for (const ch of context.channels) {
        if (
          canBotSendToModChannel(context.guild, context.botMember, ch) &&
          canViewerSeeChannel({
            channel: ch,
            guild: context.guild,
            viewerMember: context.viewerMember,
            viewerUserId: actorUserId,
            viewerIsOwnerFromOAuth: authz.guild.owner,
            viewerGuildPermsFromOAuth: viewerBits,
          })
        ) {
          availableChannels.push({
            id: ch.id,
            name: ch.name ?? ch.id,
            type: ch.type,
            categoryName: ch.parent_id ? (categoriesById.get(ch.parent_id) ?? null) : null,
          });
        }
      }
      availableChannels.sort((a, b) => a.name.localeCompare(b.name));
    }

    const members: ModerationMemberOption[] = [];
    if (membersRes.ok && context.guild) {
      const roleMap = new Map(context.guild.roles.map((r) => [r.id, r]));
      for (const m of membersRes.members) {
        if (!m.user?.id) continue;
        const top = m.roles
          .map((id) => roleMap.get(id))
          .filter((r): r is NonNullable<typeof r> => Boolean(r))
          .sort(compareRolesHighestFirst)[0];
        members.push({
          userId: m.user.id,
          username: m.user.username,
          displayName: m.nick ?? m.user.global_name ?? m.user.username,
          isBot: Boolean(m.user.bot),
          highestRoleName: top?.name ?? null,
          communicationDisabledUntil: m.communication_disabled_until ?? null,
        });
      }
    }

    let botReady = false;
    let botStatusReason = 'Intendant is not installed on this server yet.';
    if (context.status === 'ok' && context.guild && context.botMember) {
      const botRoleMap = new Map(context.guild.roles.map((r) => [r.id, r]));
      let botBits = parseRawBits(context.botMember.permissions ?? '0');
      for (const rId of context.botMember.roles) {
        const role = botRoleMap.get(rId);
        if (role) botBits |= parseRawBits(role.permissions);
      }
      if ((botBits & DISCORD_PERMISSIONS.ADMINISTRATOR) !== 0n) {
        botReady = true;
        botStatusReason = 'Ready for warnings, timeouts, kicks, bans, and log delivery.';
      } else {
        botStatusReason = 'Administrator permission is required on Intendant before running moderation actions.';
      }
    } else if (context.status === 'unavailable') {
      botStatusReason = context.statusMessage;
    }

    const payload: ModerationWorkspaceResponse = {
      guildId,
      guildName: context.guild?.name ?? authz.guild.name,
      botReady,
      botStatusReason,
      settings,
      cases,
      activeWarningsByUser,
      availableChannels,
      members,
    };
    return jsonResponse(payload);
  }

  if (request.method === 'PATCH' && subRoute === 'settings') {
    const body = (await request.json().catch(() => null)) as Record<string, unknown> | null;
    if (!body || typeof body !== 'object' || Array.isArray(body)) {
      return errorResponse(400, 'Invalid moderation settings payload.', 'INVALID_SETTINGS');
    }

    const existing = await getModerationSettings(env.DB, guildId);
    let logChannelId = existing.logChannelId;
    let logChannelName = existing.logChannelName;

    if ('logChannelId' in body) {
      if (body.logChannelId === null || body.logChannelId === '') {
        logChannelId = null;
        logChannelName = null;
      } else if (typeof body.logChannelId === 'string' && isValidSnowflake(body.logChannelId)) {
        const context = await fetchDiscordGuildLiveContext(env, guildId, actorUserId, authz.guild, fetcher);
        const channel = context.channels?.find((ch) => ch.id === body.logChannelId);
        const viewerBits = parseRawBits(authz.guild.permissions);
        if (
          context.status !== 'ok' ||
          !context.guild ||
          !channel ||
          !canBotSendToModChannel(context.guild, context.botMember, channel) ||
          !canViewerSeeChannel({
            channel,
            guild: context.guild,
            viewerMember: context.viewerMember,
            viewerUserId: actorUserId,
            viewerIsOwnerFromOAuth: authz.guild.owner,
            viewerGuildPermsFromOAuth: viewerBits,
          })
        ) {
          return errorResponse(400, 'Choose a Discord text channel that both you and Intendant can post in.', 'INVALID_LOG_CHANNEL');
        }
        logChannelId = channel.id;
        logChannelName = channel.name ?? channel.id;
      } else {
        return errorResponse(400, 'Invalid moderation log channel.', 'INVALID_LOG_CHANNEL');
      }
    }

    const dmOnWarn = typeof body.dmOnWarn === 'boolean' ? body.dmOnWarn : existing.dmOnWarn;
    const dmOnTimeout = typeof body.dmOnTimeout === 'boolean' ? body.dmOnTimeout : existing.dmOnTimeout;
    const dmOnKick = typeof body.dmOnKick === 'boolean' ? body.dmOnKick : existing.dmOnKick;
    const dmOnBan = typeof body.dmOnBan === 'boolean' ? body.dmOnBan : existing.dmOnBan;

    const warnAutoTimeoutThreshold =
      'warnAutoTimeoutThreshold' in body
        ? isValidWarnThreshold(body.warnAutoTimeoutThreshold)
          ? body.warnAutoTimeoutThreshold
          : -1
        : existing.warnAutoTimeoutThreshold;
    if (warnAutoTimeoutThreshold < 0) {
      return errorResponse(400, 'Auto-timeout warning threshold must be between 0 and 20.', 'INVALID_THRESHOLD');
    }

    const warnAutoTimeoutMinutes =
      'warnAutoTimeoutMinutes' in body
        ? isValidTimeoutMinutes(body.warnAutoTimeoutMinutes)
          ? body.warnAutoTimeoutMinutes
          : -1
        : existing.warnAutoTimeoutMinutes;
    if (warnAutoTimeoutMinutes < 0) {
      return errorResponse(400, 'Auto-timeout duration must be between 1 minute and 28 days.', 'INVALID_DURATION');
    }

    await ensureGuildParentRow(env.DB, guildId, authz.guild.name, authz.guild.icon, nowIso);
    await env.DB.prepare(
      `INSERT INTO moderation_settings (
         guild_id, log_channel_id, log_channel_name,
         dm_on_warn, dm_on_timeout, dm_on_kick, dm_on_ban,
         warn_auto_timeout_threshold, warn_auto_timeout_minutes,
         updated_by_user_id, updated_at
       ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
       ON CONFLICT(guild_id) DO UPDATE SET
         log_channel_id = excluded.log_channel_id,
         log_channel_name = excluded.log_channel_name,
         dm_on_warn = excluded.dm_on_warn,
         dm_on_timeout = excluded.dm_on_timeout,
         dm_on_kick = excluded.dm_on_kick,
         dm_on_ban = excluded.dm_on_ban,
         warn_auto_timeout_threshold = excluded.warn_auto_timeout_threshold,
         warn_auto_timeout_minutes = excluded.warn_auto_timeout_minutes,
         updated_by_user_id = excluded.updated_by_user_id,
         updated_at = excluded.updated_at`,
    )
      .bind(
        guildId,
        logChannelId,
        logChannelName,
        dmOnWarn ? 1 : 0,
        dmOnTimeout ? 1 : 0,
        dmOnKick ? 1 : 0,
        dmOnBan ? 1 : 0,
        warnAutoTimeoutThreshold,
        warnAutoTimeoutMinutes,
        actorUserId,
        nowIso,
      )
      .run();

    await insertAuditEventIdempotent(env.DB, {
      id: crypto.randomUUID(),
      guildId,
      interactionId: null,
      source: 'dashboard',
      action: 'moderation.settings_update',
      actorUserId,
      actorLabel,
      outcome: 'ok',
      summary: logChannelName
        ? `Updated moderation settings (log channel #${logChannelName}).`
        : 'Updated moderation settings (mod log channel cleared).',
      detail: {
        logChannelId,
        dmOnWarn,
        dmOnTimeout,
        dmOnKick,
        dmOnBan,
        warnAutoTimeoutThreshold,
        warnAutoTimeoutMinutes,
      },
      createdAt: nowIso,
    });

    const settings = await getModerationSettings(env.DB, guildId);
    return jsonResponse({ settings });
  }

  if (request.method === 'POST' && subRoute === 'cases') {
    const body = (await request.json().catch(() => null)) as Record<string, unknown> | null;
    if (!body || typeof body !== 'object' || Array.isArray(body)) {
      return errorResponse(400, 'Invalid moderation case request.', 'INVALID_CASE_REQUEST');
    }

    if (!isModerationAction(body.action)) {
      return errorResponse(400, 'Choose a valid moderation action.', 'INVALID_ACTION');
    }
    const action = body.action;
    const targetUserId = typeof body.targetUserId === 'string' ? body.targetUserId.trim() : '';
    if (!isValidSnowflake(targetUserId)) {
      return errorResponse(400, 'Enter a valid Discord member ID.', 'INVALID_TARGET');
    }
    const reason = normalizeModerationReason(body.reason);
    if (!reason) {
      return errorResponse(400, 'Provide a moderation reason (3–400 characters).', 'INVALID_REASON');
    }

    let durationMinutes: number | null = null;
    if (action === 'timeout') {
      if (!isValidTimeoutMinutes(body.durationMinutes)) {
        return errorResponse(400, 'Choose a timeout duration between 1 minute and 28 days.', 'INVALID_DURATION');
      }
      durationMinutes = body.durationMinutes;
    }

    const context = await fetchDiscordGuildLiveContext(env, guildId, actorUserId, authz.guild, fetcher);
    if (context.status === 'not_installed' || !context.guild) {
      return errorResponse(409, 'Intendant must be installed on this server to run moderation actions.', 'BOT_NOT_INSTALLED');
    }
    if (context.status !== 'ok') {
      return errorResponse(503, context.statusMessage, 'DISCORD_API_UNAVAILABLE');
    }

    const targetMember = await fetchDiscordGuildMemberById(env, guildId, targetUserId, fetcher);
    if ((action === 'timeout' || action === 'untimeout' || action === 'kick' || action === 'warn') && !targetMember) {
      return errorResponse(404, 'That member is not currently in this Discord server.', 'MEMBER_NOT_FOUND');
    }

    const safety = evaluateModerationSafety({
      action,
      guild: context.guild,
      botMember: context.botMember,
      actorMember: context.viewerMember,
      actorUserId,
      actorIsOwner: authz.guild.owner,
      actorOAuthPermissionsRaw: authz.guild.permissions,
      targetUserId,
      targetMember,
    });
    if (!safety.ok) {
      return errorResponse(safety.status, safety.error, safety.code);
    }

    const targetUsername =
      targetMember?.nick ??
      targetMember?.user?.global_name ??
      targetMember?.user?.username ??
      (typeof body.targetUsername === 'string' && body.targetUsername.trim()
        ? body.targetUsername.trim().slice(0, 64)
        : `User ${targetUserId}`);

    const settings = await getModerationSettings(env.DB, guildId);
    const shouldDm =
      (action === 'warn' && settings.dmOnWarn) ||
      (action === 'timeout' && settings.dmOnTimeout) ||
      (action === 'kick' && settings.dmOnKick) ||
      (action === 'ban' && settings.dmOnBan);

    await ensureGuildParentRow(env.DB, guildId, context.guild.name, context.guild.icon ?? authz.guild.icon, nowIso);
    const nextNumRow = await env.DB
      .prepare('SELECT COALESCE(MAX(case_number), 0) + 1 AS next_num FROM moderation_cases WHERE guild_id = ?')
      .bind(guildId)
      .first<{ next_num: number }>();
    const previewCaseNumber = nextNumRow?.next_num ?? 1;

    // For kick/ban, notify before removing the member from the server so mutual guild DM remains possible.
    let dmStatus: ModerationDmStatus = 'not_requested';
    if (shouldDm && (action === 'kick' || action === 'ban')) {
      dmStatus = await tryDeliverModerationDm(
        env,
        {
          userId: targetUserId,
          guildName: context.guild.name,
          action,
          reason,
          caseNumber: previewCaseNumber,
          durationMinutes,
        },
        fetcher,
      );
    }

    let expiresAt: string | null = null;
    if (action === 'timeout' && durationMinutes) {
      expiresAt = new Date(now + durationMinutes * 60_000).toISOString();
      const timeoutRes = await patchDiscordGuildMemberTimeout(
        env,
        { guildId, userId: targetUserId, communicationDisabledUntil: expiresAt, reason },
        fetcher,
      );
      if (!timeoutRes.ok) return errorResponse(timeoutRes.status, timeoutRes.error, timeoutRes.code);
    } else if (action === 'untimeout') {
      const untimeoutRes = await patchDiscordGuildMemberTimeout(
        env,
        { guildId, userId: targetUserId, communicationDisabledUntil: null, reason },
        fetcher,
      );
      if (!untimeoutRes.ok) return errorResponse(untimeoutRes.status, untimeoutRes.error, untimeoutRes.code);
    } else if (action === 'kick') {
      const kickRes = await kickDiscordGuildMember(env, { guildId, userId: targetUserId, reason }, fetcher);
      if (!kickRes.ok) return errorResponse(kickRes.status, kickRes.error, kickRes.code);
    } else if (action === 'ban') {
      const deleteMessageSeconds =
        typeof body.deleteMessageSeconds === 'number' ? body.deleteMessageSeconds : 0;
      const banRes = await banDiscordGuildMember(
        env,
        { guildId, userId: targetUserId, deleteMessageSeconds, reason },
        fetcher,
      );
      if (!banRes.ok) return errorResponse(banRes.status, banRes.error, banRes.code);
    } else if (action === 'unban') {
      const unbanRes = await unbanDiscordGuildMember(env, { guildId, userId: targetUserId, reason }, fetcher);
      if (!unbanRes.ok) return errorResponse(unbanRes.status, unbanRes.error, unbanRes.code);
    }

    if (shouldDm && action !== 'kick' && action !== 'ban') {
      dmStatus = await tryDeliverModerationDm(
        env,
        {
          userId: targetUserId,
          guildName: context.guild.name,
          action,
          reason,
          caseNumber: previewCaseNumber,
          durationMinutes,
        },
        fetcher,
      );
    }

    const logMessageId = await tryPostModerationLog(
      env,
      {
        logChannelId: settings.logChannelId,
        caseNumber: previewCaseNumber,
        action,
        targetUserId,
        targetUsername,
        actorLabel,
        reason,
        durationMinutes,
      },
      fetcher,
    );

    const createdCase = await insertModerationCase(env.DB, {
      guildId,
      action,
      targetUserId,
      targetUsername,
      actorUserId,
      actorLabel,
      reason,
      durationMinutes,
      expiresAt,
      active: action === 'warn' || action === 'timeout' || action === 'ban',
      dmStatus,
      logMessageId,
      createdAt: nowIso,
    });

    if (action === 'untimeout') {
      await env.DB
        .prepare(
          `UPDATE moderation_cases
           SET active = 0, revoked_at = ?, revoked_by_user_id = ?, revoked_by_label = ?, revoke_reason = ?
           WHERE guild_id = ? AND target_user_id = ? AND action = 'timeout' AND active = 1`,
        )
        .bind(nowIso, actorUserId, actorLabel, reason, guildId, targetUserId)
        .run();
    } else if (action === 'unban') {
      await env.DB
        .prepare(
          `UPDATE moderation_cases
           SET active = 0, revoked_at = ?, revoked_by_user_id = ?, revoked_by_label = ?, revoke_reason = ?
           WHERE guild_id = ? AND target_user_id = ? AND action = 'ban' AND active = 1`,
        )
        .bind(nowIso, actorUserId, actorLabel, reason, guildId, targetUserId)
        .run();
    }

    await insertAuditEventIdempotent(env.DB, {
      id: crypto.randomUUID(),
      guildId,
      interactionId: null,
      source: 'dashboard',
      action: `moderation.${action}`,
      actorUserId,
      actorLabel,
      outcome: 'ok',
      summary: `Case #${createdCase.caseNumber}: ${moderationActionLabel(action)} for ${targetUsername} — ${reason}`,
      detail: {
        caseId: createdCase.id,
        caseNumber: createdCase.caseNumber,
        targetUserId,
        durationMinutes,
        dmStatus,
      },
      createdAt: nowIso,
    });

    let escalatedCase = null;
    if (action === 'warn' && settings.warnAutoTimeoutThreshold > 0) {
      const activeWarnCount = await countActiveWarningsForUser(env.DB, guildId, targetUserId);
      if (activeWarnCount >= settings.warnAutoTimeoutThreshold) {
        const autoMinutes = settings.warnAutoTimeoutMinutes;
        const autoReason = `Automatic ${formatModerationDuration(autoMinutes)} timeout after reaching ${activeWarnCount} active warnings (Case #${createdCase.caseNumber}).`;
        const autoExpiresAt = new Date(now + autoMinutes * 60_000).toISOString();
        const autoTimeout = await patchDiscordGuildMemberTimeout(
          env,
          { guildId, userId: targetUserId, communicationDisabledUntil: autoExpiresAt, reason: autoReason },
          fetcher,
        );
        if (autoTimeout.ok) {
          const autoCaseNum = createdCase.caseNumber + 1;
          const autoDm: ModerationDmStatus = settings.dmOnTimeout
            ? await tryDeliverModerationDm(
                env,
                {
                  userId: targetUserId,
                  guildName: context.guild.name,
                  action: 'timeout',
                  reason: autoReason,
                  caseNumber: autoCaseNum,
                  durationMinutes: autoMinutes,
                },
                fetcher,
              )
            : 'not_requested';
          const autoLogId = await tryPostModerationLog(
            env,
            {
              logChannelId: settings.logChannelId,
              caseNumber: autoCaseNum,
              action: 'timeout',
              targetUserId,
              targetUsername,
              actorLabel: `${actorLabel} (auto-escalation)`,
              reason: autoReason,
              durationMinutes: autoMinutes,
            },
            fetcher,
          );
          escalatedCase = await insertModerationCase(env.DB, {
            guildId,
            action: 'timeout',
            targetUserId,
            targetUsername,
            actorUserId,
            actorLabel: `${actorLabel} (auto)`,
            reason: autoReason,
            durationMinutes: autoMinutes,
            expiresAt: autoExpiresAt,
            active: true,
            dmStatus: autoDm,
            logMessageId: autoLogId,
            parentCaseId: createdCase.id,
            createdAt: nowIso,
          });
        }
      }
    }

    const activeWarningsByUser = await listActiveWarningCounts(env.DB, guildId);
    return jsonResponse({ caseRecord: createdCase, escalatedCase, activeWarningsByUser }, { status: 201 });
  }

  if (request.method === 'POST' && subRoute === 'revoke' && caseId) {
    const existing = await env.DB
      .prepare('SELECT * FROM moderation_cases WHERE guild_id = ? AND id = ?')
      .bind(guildId, caseId)
      .first<{
        id: string;
        case_number: number;
        action: ModerationAction;
        target_user_id: string;
        target_username: string;
        active: number;
      }>();
    if (!existing) {
      return errorResponse(404, 'Moderation case not found.', 'NOT_FOUND');
    }
    if (existing.active !== 1 || !['warn', 'timeout', 'ban'].includes(existing.action)) {
      return errorResponse(409, 'This moderation case is already resolved or cannot be revoked.', 'CASE_NOT_REVOKABLE');
    }

    const body = (await request.json().catch(() => ({}))) as { reason?: unknown };
    const revokeReason =
      normalizeModerationReason(body?.reason) ??
      `Resolved Case #${existing.case_number}`;

    let followUpCase = null;
    if (existing.action === 'timeout' || existing.action === 'ban') {
      const context = await fetchDiscordGuildLiveContext(env, guildId, actorUserId, authz.guild, fetcher);
      if (context.status !== 'ok' || !context.guild) {
        return errorResponse(503, context.statusMessage || 'Discord API unavailable.', 'DISCORD_API_UNAVAILABLE');
      }
      const targetMember =
        existing.action === 'timeout'
          ? await fetchDiscordGuildMemberById(env, guildId, existing.target_user_id, fetcher)
          : null;
      const safety = evaluateModerationSafety({
        action: existing.action === 'timeout' ? 'untimeout' : 'unban',
        guild: context.guild,
        botMember: context.botMember,
        actorMember: context.viewerMember,
        actorUserId,
        actorIsOwner: authz.guild.owner,
        actorOAuthPermissionsRaw: authz.guild.permissions,
        targetUserId: existing.target_user_id,
        targetMember,
      });
      if (!safety.ok) {
        return errorResponse(safety.status, safety.error, safety.code);
      }

      if (existing.action === 'timeout' && targetMember) {
        const liftRes = await patchDiscordGuildMemberTimeout(
          env,
          { guildId, userId: existing.target_user_id, communicationDisabledUntil: null, reason: revokeReason },
          fetcher,
        );
        if (!liftRes.ok) return errorResponse(liftRes.status, liftRes.error, liftRes.code);
      } else if (existing.action === 'ban') {
        const unbanRes = await unbanDiscordGuildMember(
          env,
          { guildId, userId: existing.target_user_id, reason: revokeReason },
          fetcher,
        );
        if (!unbanRes.ok) return errorResponse(unbanRes.status, unbanRes.error, unbanRes.code);
      }

      const settings = await getModerationSettings(env.DB, guildId);
      const followUpAction: ModerationAction = existing.action === 'timeout' ? 'untimeout' : 'unban';
      const logMsgId = await tryPostModerationLog(
        env,
        {
          logChannelId: settings.logChannelId,
          caseNumber: existing.case_number,
          action: followUpAction,
          targetUserId: existing.target_user_id,
          targetUsername: existing.target_username,
          actorLabel,
          reason: revokeReason,
        },
        fetcher,
      );
      followUpCase = await insertModerationCase(env.DB, {
        guildId,
        action: followUpAction,
        targetUserId: existing.target_user_id,
        targetUsername: existing.target_username,
        actorUserId,
        actorLabel,
        reason: revokeReason,
        active: false,
        dmStatus: 'not_requested',
        logMessageId: logMsgId,
        parentCaseId: existing.id,
        createdAt: nowIso,
      });
    }

    await env.DB
      .prepare(
        `UPDATE moderation_cases
         SET active = 0, revoked_at = ?, revoked_by_user_id = ?, revoked_by_label = ?, revoke_reason = ?
         WHERE guild_id = ? AND id = ?`,
      )
      .bind(nowIso, actorUserId, actorLabel, revokeReason, guildId, existing.id)
      .run();

    await insertAuditEventIdempotent(env.DB, {
      id: crypto.randomUUID(),
      guildId,
      interactionId: null,
      source: 'dashboard',
      action: 'moderation.case_revoke',
      actorUserId,
      actorLabel,
      outcome: 'ok',
      summary: `Revoked Case #${existing.case_number} (${moderationActionLabel(existing.action)}) for ${existing.target_username}.`,
      detail: { caseId: existing.id, caseNumber: existing.case_number, revokeReason },
      createdAt: nowIso,
    });

    const cases = await listModerationCases(env.DB, guildId);
    const activeWarningsByUser = await listActiveWarningCounts(env.DB, guildId);
    return jsonResponse({
      revokedCase: cases.find((c) => c.id === existing.id) ?? null,
      followUpCase,
      activeWarningsByUser,
    });
  }

  return errorResponse(404, 'Moderation endpoint not found.', 'NOT_FOUND');
}
