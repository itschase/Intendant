import { deliverNetworkEventLog, getActiveNetworkLogRoute } from '../lib/network-event-logging';
import { isNetworkLogKind } from '../../shared/network-event-logging';
import { createServerPermissionCheck } from '../lib/server-permission-lock';
import { isChannelAutomationEvent, isStickyMessageEvent } from '../../shared/sticky-message-events';
import { runChannelAutomation } from '../lib/channel-automations';
import { runStickyMessageActivity, stickyFreshnessMs } from '../lib/sticky-messages';
import { isReactionRoleEvent } from '../../shared/reaction-role-events';
import { applyReactionRoleEvent, reactionRoleWindowMs } from '../lib/reaction-roles';
import { ownsColorRoleReactionMessage } from '../lib/color-roles';
import { announcementFreshnessMs, departureCorrelationMs } from '../../shared/announcement-events';
import { communityEventKey, isCommunityEvent, type CommunityEvent } from '../../shared/community-events';
import {
  communityClockWindowMs as clockWindow, communityInboxRetentionMs as retention,
  deriveCommunityGuildKey, isAnnouncementWakeEnvelope, verifyCommunitySignature,
} from '../../shared/community-ingest-auth';
import { hasExternalAnnouncementReceiver, isManagedAnnouncementGuild, readGatewayHostKey, usesInstalledAnnouncementGuilds } from '../lib/announcement-scope';
import { createAnnouncementDispatchWake } from '../lib/announcement-dispatch-wake';
import { runGuildAnnouncementTick } from '../lib/announcement-tick';
import type { FetchLike } from '../lib/discord-api';
import { retirePersistentRolesForBan } from '../lib/persistent-role-enrollments';
import { collectMembershipStats } from '../lib/community-stats';
import { ingestActivityMinute, validActivityMinute, type ActivityMinute } from '../lib/stats-activity';
import type { Env } from '../types';

export interface CommunityIngestOptions {
  waitUntil?: (promise: Promise<unknown>) => void;
  fetcher?: FetchLike;
}

function scheduleGuildAnnouncementWake(
  env: Env,
  guild: string,
  now: number,
  options: CommunityIngestOptions,
) {
  if (!options.waitUntil) return;
  const wakeStartedAt = performance.now();
  let passTime = now;
  const requestDispatch = createAnnouncementDispatchWake(async () => {
    const moreReady = await runGuildAnnouncementTick(env, guild, options.fetcher, passTime);
    passTime = now + Math.ceil(Math.max(0, performance.now() - wakeStartedAt));
    return moreReady;
  });
  options.waitUntil(requestDispatch().catch(() => {}));
}

async function hasDueAnnouncementWorkOrDelivery(db: D1Database, guild: string, now: number) {
  const row = await db.prepare(`SELECT (
    EXISTS (
      SELECT 1 FROM announcement_work w
      JOIN community_event_intake i ON i.guild_id = w.guild_id AND i.enabled = 1
      WHERE w.guild_id = ? AND w.due_at <= ?
      LIMIT 1
    ) OR EXISTS (
      SELECT 1 FROM announcement_deliveries d
      JOIN community_event_intake i ON i.guild_id = d.guild_id AND i.enabled = 1
      JOIN announcement_rules r ON r.guild_id = d.guild_id AND r.id = d.rule_id AND r.enabled = 1 AND r.id = 'announcement-' || r.kind
      WHERE d.guild_id = ? AND d.status = 'pending' AND d.next_attempt_at <= ? AND d.queued_at >= ?
        AND NOT EXISTS (SELECT 1 FROM announcement_guild_backoff b WHERE b.guild_id = d.guild_id AND b.retry_at > ?)
        AND NOT EXISTS (SELECT 1 FROM announcement_deliveries s WHERE s.guild_id = d.guild_id AND s.status = 'sending')
      LIMIT 1
    )
  ) AS due`).bind(guild, now, guild, now, now - announcementFreshnessMs, now).first<{ due: number }>();
  return Number(row?.due ?? 0) === 1;
}

export async function handleCommunityIngest(
  request: Request,
  env: Env,
  now = Date.now(),
  options: CommunityIngestOptions = {},
): Promise<Response> {
  const keyring = [env.COMMUNITY_INGEST_ROOT, env.COMMUNITY_INGEST_PREVIOUS_ROOT].filter(
    (key): key is string => typeof key === 'string' && key.length >= 32,
  );
  const guild = request.headers.get('X-Intendant-Guild') ?? '';
  const validGuild = /^\d{17,20}$/.test(guild);
  const receiverRoot = validGuild && isManagedAnnouncementGuild(env, guild) ? readGatewayHostKey(env) : null;
  if (!keyring.length && !receiverRoot) return new Response(null, { status: 404 });
  const timestamp = request.headers.get('X-Intendant-Timestamp') ?? '';
  const signature = request.headers.get('X-Intendant-Signature') ?? '';
  if (!validGuild || !/^\d{13}$/.test(timestamp) ||
      Math.abs(now - Number(timestamp)) > clockWindow || !/^[a-f0-9]{64}$/.test(signature)) {
    return new Response(null, { status: 401 });
  }

  const reader = request.body?.getReader();
  if (!reader) return new Response(null, { status: 400 });
  const bytes = new Uint8Array(4096);
  let size = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    if (size + value.length > bytes.length) {
      await reader.cancel();
      return new Response(null, { status: 413 });
    }
    bytes.set(value, size);
    size += value.length;
  }

  const body = bytes.subarray(0, size);
  const mac = Uint8Array.from(signature.match(/../g) ?? [], (byte) => parseInt(byte, 16));
  let verified = receiverRoot !== null && await verifyCommunitySignature(await deriveCommunityGuildKey(receiverRoot, guild), guild, timestamp, body, mac);
  const verifiedByReceiver = verified;
  for (const root of keyring) {
    if (verified) break;
    const scoped = await deriveCommunityGuildKey(root, guild);
    if (await verifyCommunitySignature(scoped, guild, timestamp, body, mac)) {
      verified = true;
      break;
    }
  }
  if (!verified) return new Response(null, { status: 401 });
  const checkServerPermission = createServerPermissionCheck(env, options.fetcher ?? fetch);
  const blockedEvent = async () => {
    const state = await checkServerPermission(guild);
    // Acknowledge confirmed blocked events without recording work to replay later.
    return state === 'ready' ? null : new Response(null, { status: state === 'unverified' ? 503 : 204 });
  };

  let event: unknown;
  try {
    event = JSON.parse(new TextDecoder('utf-8', { fatal: true, ignoreBOM: true }).decode(body));
  } catch {
    return new Response(null, { status: 400 });
  }
  if (event && typeof event === 'object' && 'type' in event && event.type === 'receiver_check') {
    if (!('version' in event) || event.version !== 1 || !('guildId' in event) || event.guildId !== guild) {
      return new Response(null, { status: 400 });
    }
    if (!isManagedAnnouncementGuild(env, guild)) return new Response(null, { status: 403 });
    const intake = await env.DB.prepare('SELECT enabled FROM community_event_intake WHERE guild_id = ?')
      .bind(guild).first<{ enabled: number }>();
    return new Response(null, { status: intake?.enabled === 1 ? 204 : 409 });
  }
  if (event && typeof event === 'object' && 'type' in event && event.type === 'reaction_role') {
    if (verifiedByReceiver) return new Response(null, { status: 403 });
    if (!isReactionRoleEvent(event) || event.guildId !== guild ||
        event.observedAt > now + clockWindow) return new Response(null, { status: 400 });
    if (env.COMMUNITY_REACTION_ROLES_ENABLED === 'true' && event.observedAt > now - reactionRoleWindowMs) {
      const blocked = await blockedEvent();
      if (blocked) return blocked;
      if (!await ownsColorRoleReactionMessage(env.DB, event)) {
        await applyReactionRoleEvent(env.DB, event, now);
      }
    }
    return new Response(null, { status: 204 });
  }
  if (event && typeof event === 'object' && 'type' in event && event.type === 'sticky_message_activity') {
    // The paired Windows announcement credential is deliberately narrower.
    if (verifiedByReceiver) return new Response(null, { status: 403 });
    if (!isStickyMessageEvent(event) || event.guildId !== guild || event.observedAt > now + 5000) {
      return new Response(null, { status: 400 });
    }
    if (env.COMMUNITY_STICKY_MESSAGES_ENABLED === 'true' && event.observedAt > now - stickyFreshnessMs) {
      const run = runStickyMessageActivity(env, event, now, options.fetcher ?? fetch,
        async () => await checkServerPermission(guild) === 'ready');
      if (options.waitUntil) options.waitUntil(run.catch(() => {}));
      else await run;
    }
    return new Response(null, { status: 204 });
  }
  if (event && typeof event === 'object' && 'type' in event && event.type === 'channel_automation_activity') {
    if (verifiedByReceiver) return new Response(null, { status: 403 });
    if (!isChannelAutomationEvent(event) || event.guildId !== guild || event.observedAt > now + 5000) {
      return new Response(null, { status: 400 });
    }
    const fetcher = options.fetcher ?? fetch;
    const verifyBot = createServerPermissionCheck(env, fetcher, 1800, true);
    const run = runChannelAutomation(env, event, now, fetcher, async () => await verifyBot(guild) === 'ready');
    if (options.waitUntil) options.waitUntil(run.catch(() => {}));
    else await run;
    return new Response(null, { status: 204 });
  }
  // Activity envelopes share signature verification but never enter the member-event inbox.
  if (event && typeof event === 'object' && 'version' in event && event.version === 1 &&
      'type' in event && event.type === 'stats_minute') {
    if (verifiedByReceiver) return new Response(null, { status: 403 });
    if (!('guildId' in event) || event.guildId !== guild || !('kind' in event) ||
        (event.kind !== 'messages' && event.kind !== 'voice') || !('minute' in event) ||
        !('channels' in event) || !validActivityMinute(event as ActivityMinute, now)) return new Response(null, { status: 400 });
    const blocked = await blockedEvent();
    if (blocked) return blocked;
    await ingestActivityMinute(env.DB, event as ActivityMinute, now);
    return new Response(null, { status: 204 });
  }
  if (event && typeof event === 'object' && 'type' in event && event.type === 'announcement_wake') {
    if (!isAnnouncementWakeEnvelope(event) || event.guildId !== guild ||
        Math.abs(event.observedAt - now) > clockWindow) {
      return new Response(null, { status: 400 });
    }
    if (
      options.waitUntil &&
      env.COMMUNITY_ANNOUNCEMENTS_ENABLED === 'true' &&
      hasExternalAnnouncementReceiver(env, guild) &&
      isManagedAnnouncementGuild(env, guild) &&
      await hasDueAnnouncementWorkOrDelivery(env.DB, guild, now)
    ) {
      scheduleGuildAnnouncementWake(env, guild, now, options);
    }
    return new Response(null, { status: 204 });
  }
  if (!isCommunityEvent(event) || event.guildId !== guild || event.observedAt > now + clockWindow ||
      event.observedAt <= now - retention) return new Response(null, { status: 400 });

  const blocked = await blockedEvent();
  if (blocked) return blocked;
  const persisted = await persistCommunityMemberEvent(env, event, now, verifiedByReceiver);

  if (verifiedByReceiver && !persisted.inboxInserted) {
    // On the normal insert path the existing write proved that intake is enabled.
    // Only a dedupe or a disabled server needs a separate read.
    const intake = await env.DB.prepare('SELECT enabled FROM community_event_intake WHERE guild_id = ?')
      .bind(event.guildId).first<{ enabled: number }>();
    if (intake?.enabled !== 1) return new Response(null, { status: 409 });
  }
  const logRoute = options.waitUntil && persisted.inboxInserted && isNetworkLogKind(event.kind)
    ? await getActiveNetworkLogRoute(env, event, now).catch(() => null) : null;
  const log = logRoute ? deliverNetworkEventLog(env, event, now, options.fetcher, logRoute).catch(() => {}) : null;
  if (
    options.waitUntil &&
    persisted.workCreated &&
    persisted.dueAt <= now &&
    env.COMMUNITY_ANNOUNCEMENTS_ENABLED === 'true' &&
    hasExternalAnnouncementReceiver(env, event.guildId) &&
    isManagedAnnouncementGuild(env, event.guildId)
  ) {
    scheduleGuildAnnouncementWake(env, guild, now, log ? {
      ...options, waitUntil: wake => options.waitUntil?.(Promise.all([wake, log])),
    } : options);
  } else if (log) {
    options.waitUntil?.(log);
  }
  return new Response(null, { status: 204 });
}

export interface PersistedCommunityEventResult {
  inboxInserted: boolean;
  workCreated: boolean;
  dueAt: number;
}

/** Internal callers are already bound to explicitly allowed guilds. */
export async function persistCommunityMemberEvent(
  env: Env,
  event: CommunityEvent,
  now: number,
  announcementOnly = false,
): Promise<PersistedCommunityEventResult> {
  const guild = event.guildId;
  const dueAt = Math.max(now, event.observedAt + (event.kind === 'member_leave' ? departureCorrelationMs : 0));
  if (announcementOnly && !isManagedAnnouncementGuild(env, guild)) {
    return { inboxInserted: false, workCreated: false, dueAt };
  }
  // Persist only the validated member fields. This inbox never issues Discord writes.
  const member = event.member || event.profile || event.replayed ? {
    profile: event.profile,
    replayed: event.replayed,
    displayName: event.member?.displayName ?? event.profile?.displayName, bot: event.member?.bot, pending: event.member?.pending, joinedAt: event.member?.joinedAt,
    premiumSince: event.member?.premiumSince, boostKnown: event.member?.boostKnown,
  } : null;
  const eventKey = communityEventKey(event);
  const installedReceiver = announcementOnly && usesInstalledAnnouncementGuilds(env);
  const hasAnnouncement = `EXISTS (SELECT 1 FROM announcement_rules a WHERE a.guild_id = community_event_intake.guild_id
    AND a.enabled = 1 AND a.id = 'announcement-' || a.kind)`;
  const receiverEnrollment = installedReceiver ?
    `AND EXISTS (SELECT 1 FROM guilds g WHERE g.id = community_event_intake.guild_id
      AND g.installed_at IS NOT NULL AND g.last_diagnostic_status <> 'not_installed')
      AND (${hasAnnouncement}
        OR EXISTS (SELECT 1 FROM network_event_log_settings n WHERE n.source_guild_id = community_event_intake.guild_id
          AND n.kind = ? AND n.link_suspended = 0
          AND (n.source_guild_id = n.target_guild_id OR EXISTS (SELECT 1 FROM server_network_peers p
            WHERE p.owner_guild_id = n.link_owner_id AND p.peer_guild_id = n.link_peer_id AND p.state = 'active'))))` : '';
  // When logging alone enrolled an installed Gateway server, persist only metadata for deduplication.
  const memberJson = installedReceiver ? `CASE WHEN ${hasAnnouncement} THEN ? ELSE NULL END` : '?';
  const results = await env.DB.batch([
    env.DB.prepare(`INSERT INTO community_event_inbox
      (guild_id, event_key, kind, subject_id, observed_at, received_at, member_json)
      SELECT guild_id, ?, ?, ?, ?, ?, ${memberJson} FROM community_event_intake WHERE guild_id = ? AND enabled = 1 ${receiverEnrollment}
      ON CONFLICT(guild_id, event_key) DO NOTHING`)
      .bind(eventKey, event.kind, event.subjectId, event.observedAt, now, member ? JSON.stringify(member) : null, guild,
        ...(installedReceiver ? [event.kind] : [])),
    env.DB.prepare(`INSERT INTO announcement_work (guild_id, event_key, subject_id, due_at)
      SELECT guild_id, event_key, subject_id, ? FROM community_event_inbox
      WHERE guild_id = ? AND event_key = ? AND changes() = 1
        AND EXISTS (
          SELECT 1 FROM announcement_rules r
          WHERE r.guild_id = ? AND r.enabled = 1 AND (
            (community_event_inbox.kind = 'member_join' AND r.id = 'announcement-join')
            OR (community_event_inbox.kind = 'member_leave' AND r.id = 'announcement-leave')
            OR (community_event_inbox.kind = 'ban_add' AND r.id = 'announcement-ban')
            OR (community_event_inbox.kind = 'member_update' AND (
              r.id = 'announcement-boost'
              OR (r.id = 'announcement-join' AND r.wait_for_screening = 1)
            ))
          )
        )
      ON CONFLICT(guild_id, event_key) DO NOTHING`)
      .bind(dueAt, guild, eventKey, guild),
    ...(!announcementOnly && event.kind === 'ban_add' ? [retirePersistentRolesForBan(env.DB, guild, event.subjectId, eventKey, event.observedAt)] : []),
    env.DB.prepare(`DELETE FROM community_event_inbox WHERE guild_id = ? AND event_key IN (
      SELECT event_key FROM community_event_inbox WHERE guild_id = ? AND received_at <= ? LIMIT 100
    )`).bind(guild, guild, now - retention),
  ]);
  if (!announcementOnly) await collectMembershipStats(env.DB, event, now, true);
  return {
    inboxInserted: (results[0]?.meta.changes ?? 0) === 1,
    workCreated: (results[1]?.meta.changes ?? 0) === 1,
    dueAt,
  };
}
