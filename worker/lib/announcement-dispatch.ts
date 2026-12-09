import { bannerInlineTemplateId } from '../../shared/announcement-design';
import { announcementFreshnessMs } from '../../shared/announcement-events';
import { announcementComposerIssue, announcementComposerPayload, announcementMessageFromRevision, parseAnnouncementMessage, validateAnnouncementMessage } from '../../shared/announcement-message';
import type { EmbedMessageMode } from '../../shared/types';
import { isBannerEvent } from '../../shared/announcement-design';
import { bannerProfile, type BannerProfile } from '../../shared/announcement-profile';
import { bannerVariables, loadBannerInputs } from './announcement-inputs';
import { bannerInitials } from '../../shared/announcement-profile';
import { validateAndRenderEmbedDraft } from '../../shared/embed-validation';
import type { Env } from '../types';
import { computeBotChannelCapabilities, createDiscordBotMessage, createDiscordDmChannel, fetchDiscordGuildLiveContext,
  inspectBotInstallation, type FetchLike } from './discord-api';
import { getGuildTemplateAndRevision } from './embeds-store';
import { explicitlyHidesChannelFromEveryone } from './roles';
import { announcementArtworkPayload, announcementMessageIssue, parseAnnouncementArtwork, resolveAnnouncementArtworkText } from '../../shared/announcement-artwork';
import { renderAnnouncementArtwork } from './announcement-artwork';
import { sentWithoutAnnouncementArtworkCode, validateAnnouncementWithoutArtwork } from '../../shared/announcement-artwork-fallback';
import { safeAnnouncementMemberName } from '../../shared/community-events';

export const announcementDeliveryBatchSize = 10;

/** Drain a bounded batch for an explicitly enabled guild. Safe to invoke concurrently. */
export async function dispatchGuildAnnouncements(
  env: Env, guildId: string, fetcher: FetchLike = fetch, now = Date.now(), currentTime = Date.now,
) {
  const { DB: db } = env;
  const pending = await db.prepare(`SELECT d.*, r.kind, r.name, r.published_by, e.member_json, e.observed_at FROM announcement_deliveries d
    LEFT JOIN community_event_inbox e ON e.guild_id = d.guild_id AND e.event_key = d.event_key AND e.subject_id = d.subject_id
    JOIN announcement_rules r ON r.guild_id = d.guild_id AND r.id = d.rule_id AND r.enabled = 1 AND r.id = 'announcement-' || r.kind
    JOIN community_event_intake i ON i.guild_id = d.guild_id AND i.enabled = 1
    WHERE d.guild_id = ? AND d.status = 'pending' AND d.next_attempt_at <= ? AND d.queued_at >= ?
    AND NOT EXISTS (SELECT 1 FROM announcement_guild_backoff b WHERE b.guild_id = d.guild_id AND b.retry_at > ?)
    ORDER BY d.queued_at, d.rule_id, d.event_key LIMIT ${announcementDeliveryBatchSize}`)
    .bind(guildId, now, now - announcementFreshnessMs, now).all<{ rule_id: string; event_key: string; channel_id: string; template_id: string;
      revision_id: string; subject_id:string; kind: string; name: string; published_by: string; attempt_count: number; artwork_json: string | null; member_json: string | null; observed_at: number | null }>();
  if (!pending.results.length) return 0;

  const context = await fetchDiscordGuildLiveContext(env, guildId, null, null, fetcher);
  if (!context.guild || !context.channels) {
    if (context.status === 'not_installed') {
      await failPendingDeliveries(db, guildId, pending.results, now, 'ANNOUNCEMENT_BOT_NOT_INSTALLED');
      return pending.results.length;
    }
    return 0;
  }
  const installation = await inspectBotInstallation(env, guildId, fetcher);
  if (installation.installationStatus === 'not_installed') {
    await failPendingDeliveries(db, guildId, pending.results, now, 'ANNOUNCEMENT_BOT_NOT_INSTALLED');
    return pending.results.length;
  }
  if (installation.hasAdministratorGrant === false) {
    await failPendingDeliveries(db, guildId, pending.results, now, 'ANNOUNCEMENT_ADMIN_REQUIRED');
    return pending.results.length;
  }
  if (installation.hasAdministratorGrant !== true) return 0;

  type GuildCounts = { approximate_member_count?: number; premium_subscription_count?: number } | null;
  let countsPromise: Promise<GuildCounts> | undefined;
  const getGuildCounts = () => countsPromise ??= fetcher('https://discord.com/api/v10/guilds/' + guildId + '?with_counts=true', {
    headers: { Authorization: 'Bot ' + env.DISCORD_BOT_TOKEN }, signal: AbortSignal.timeout(3000), redirect: 'manual',
  }).then((r) => r.ok ? r.json() as Promise<GuildCounts> : null).catch(() => null);
  const templateBundles = new Map<string, Promise<Awaited<ReturnType<typeof getGuildTemplateAndRevision>>>>();
  const inlineSnapshots = new Map<string, Promise<{ message_mode: EmbedMessageMode; payload_json: string; sample_vars_json: string } | null>>();

  let attempted = 0;
  for (const row of pending.results) {
    const isDm = row.channel_id === 'dm';
    const channel = !isDm ? context.channels.find((item) => item.id === row.channel_id && (item.type === 0 || item.type === 5)) : null;
    const capabilities = channel ? computeBotChannelCapabilities({ channel, guild: context.guild, botMember: context.botMember }) : null;
    const destinationBlock = row.published_by !== context.guild.owner_id ? 'ANNOUNCEMENT_OWNER_CHANGED'
      : isDm ? (row.kind !== 'join' && row.kind !== 'ban' ? 'ANNOUNCEMENT_CHANNEL_UNAVAILABLE' : null)
      : !channel ? 'ANNOUNCEMENT_CHANNEL_UNAVAILABLE'
      : row.kind === 'ban' && !explicitlyHidesChannelFromEveryone(channel, guildId) ? 'ANNOUNCEMENT_BAN_CHANNEL_NOT_PRIVATE'
      : !capabilities?.canSend ? 'ANNOUNCEMENT_CHANNEL_CANNOT_SEND'
      : row.artwork_json && !capabilities.canAttach ? 'ANNOUNCEMENT_CHANNEL_CANNOT_ATTACH'
      : null;
    const allowed = destinationBlock === null;
    const inline = row.template_id===bannerInlineTemplateId(guildId);
    const cacheKey = `${row.template_id}:${row.revision_id}`;
    const bundle = allowed && !inline ? await (templateBundles.get(cacheKey) ?? (() => {
      const lookup = getGuildTemplateAndRevision(db, guildId, row.template_id, row.revision_id);
      templateBundles.set(cacheKey, lookup);
      return lookup;
    })()) : null;
    const revision = bundle?.revision;
    const snapshot = allowed && inline ? await (inlineSnapshots.get(cacheKey) ?? (() => {
      const lookup = db.prepare(`SELECT message_mode, payload_json, sample_vars_json
      FROM embed_template_revisions WHERE guild_id=? AND template_id=? AND id=?`)
        .bind(guildId, row.template_id, row.revision_id)
        .first<{ message_mode: EmbedMessageMode; payload_json: string; sample_vars_json: string }>();
      inlineSnapshots.set(cacheKey, lookup);
      return lookup;
    })()) : null;
    let message:ReturnType<typeof parseAnnouncementMessage> = null;
    if (snapshot) try {
      const draft:unknown=JSON.parse(snapshot.payload_json);
      const mode:unknown=JSON.parse(snapshot.sample_vars_json)?.__announcementMode;
      message=mode ? parseAnnouncementMessage({mode,draft}) : announcementMessageFromRevision(snapshot.message_mode,draft);
    } catch { /* Ignore damaged snapshots; the delivery below records an actionable error. */ }
    let memberName: string | undefined;
    let profile: BannerProfile = {};
    try {
      const member = row.member_json ? JSON.parse(row.member_json) as { displayName?: unknown; profile?: unknown } : null;
      memberName = safeAnnouncementMemberName(member?.displayName);
      profile = bannerProfile(member?.profile);
    } catch { /* A missing or older event can still use generic artwork. */ }
    const kind = isBannerEvent(row.kind) ? row.kind : 'join';
    const serialized = (snapshot?.payload_json ?? (revision ? JSON.stringify(revision.payload) : '')) + (row.artwork_json ?? '');
    const counts = allowed && /\{\s*(?:server\.(?:members|boosts)|membercount\b)/.test(serialized)
      ? await getGuildCounts() : null;
    const observedAt=row.observed_at??now;
    const values = {...bannerVariables({memberId:row.subject_id,profile,guildId,guildName:context.guild.name,kind,title:row.name,
      at:observedAt,members:counts?.approximate_member_count,boosts:counts?.premium_subscription_count,fallbackName:memberName}),
      'timestamp.iso':new Date(observedAt).toISOString()};
    memberName=values['member.name'];
    const rendered = message ? validateAnnouncementMessage(message,values,Boolean(row.artwork_json)) :
      revision && !bundle.template.archivedAt ? validateAndRenderEmbedDraft({
        messageMode:revision.messageMode,draft:revision.payload,variables:values,senderMode:'bot',
      }) : null;
    const claim = await db.prepare(`UPDATE announcement_deliveries SET status = 'sending', attempted_at = ?, attempt_count = attempt_count + 1
      WHERE guild_id = ? AND rule_id = ? AND event_key = ? AND status = 'pending' AND next_attempt_at <= ?
      AND EXISTS (SELECT 1 FROM community_event_intake WHERE guild_id = ? AND enabled = 1)
      AND NOT EXISTS (SELECT 1 FROM announcement_guild_backoff WHERE guild_id = ? AND retry_at > ?)
      AND NOT EXISTS (SELECT 1 FROM announcement_deliveries WHERE guild_id = ? AND status = 'sending')
      AND EXISTS (SELECT 1 FROM announcement_rules WHERE guild_id = ? AND id = ? AND enabled = 1
        AND published_by = ? AND revision_id = ?
        AND ((? = 1 AND dm_enabled = 1 AND kind IN ('join', 'ban')) OR (? = 0 AND channel_id = ?))
        AND id = 'announcement-' || kind)`)
      .bind(now, guildId, row.rule_id, row.event_key, now, guildId, guildId, now, guildId,
        guildId, row.rule_id, row.published_by, row.revision_id, Number(isDm), Number(isDm), row.channel_id).run();
    if (claim.meta.changes !== 1) continue;
    attempted += 1;

    if (!rendered || (message ? announcementComposerIssue(rendered,Boolean(row.artwork_json)) : announcementMessageIssue(rendered,Boolean(row.artwork_json)))) {
      await finish('failed', null, destinationBlock ?? 'INVALID_OR_UNSUPPORTED_MESSAGE');
      continue;
    }
    let attachment: Awaited<ReturnType<typeof renderAnnouncementArtwork>> | undefined;
    let payload = rendered.discordPayload;
    let deliveryNote: string | null = null;
    if (row.artwork_json) {
      let allowArtworkFallback = false;
      try {
        const card = parseAnnouncementArtwork(JSON.parse(row.artwork_json));
        allowArtworkFallback = card?.sendWithoutArtworkOnFailure === true;
        if (!card) throw new Error('Invalid artwork');
        const variables = { member: memberName, server: context.guild.name, rule: row.name, values };
        const images = await loadBannerInputs(db,guildId,card,row.subject_id,profile,fetcher);
        if(images.missing)throw new Error('Missing background');
        attachment = await renderAnnouncementArtwork(card, {
          ...resolveAnnouncementArtworkText(card, variables), variables, ...images, kind,
          initials: bannerInitials(memberName??'Member'),
        });
        payload = message ? announcementComposerPayload(rendered,attachment.filename,card.placement) : announcementArtworkPayload(rendered, attachment.filename, card.placement);
      } catch {
        const fallback = allowArtworkFallback && message && validateAnnouncementWithoutArtwork(message, values);
        if (!fallback) {
          await finish('failed', null, 'ARTWORK_RENDER_FAILED');
          continue;
        }
        attachment = undefined;
        payload = fallback.discordPayload;
        deliveryNote = sentWithoutAnnouncementArtworkCode;
      }
    }
    const current = await db.prepare(`SELECT 1 FROM announcement_deliveries d
      JOIN announcement_rules r ON r.guild_id = d.guild_id AND r.id = d.rule_id
      JOIN community_event_intake i ON i.guild_id = r.guild_id AND i.enabled = 1
      WHERE d.guild_id = ? AND d.rule_id = ? AND d.event_key = ? AND d.status = 'sending' AND d.attempted_at = ?
        AND r.enabled = 1 AND r.revision_id = ? AND r.published_by = ?
        AND ((? = 1 AND r.dm_enabled = 1 AND r.kind IN ('join', 'ban')) OR (? = 0 AND r.channel_id = ?))`)
      .bind(guildId, row.rule_id, row.event_key, now, row.revision_id, row.published_by, Number(isDm), Number(isDm), row.channel_id).first();
    if (!current) {
      await finish('cancelled', null, 'RULE_CHANGED');
      continue;
    }
    let targetChannelId = row.channel_id;
    if (isDm) {
      const dm = await createDiscordDmChannel(env, row.subject_id, fetcher);
      if (!dm.ok && dm.kind === 'rate_limited') {
        const retryAt = Math.max(now, currentTime()) + Math.ceil(Math.max(1, dm.retryAfterSeconds) * 1000);
        await db.batch([
          db.prepare(`UPDATE announcement_deliveries SET status = ?, error_code = ?, next_attempt_at = ?
            WHERE guild_id = ? AND rule_id = ? AND event_key = ? AND status = 'sending'`)
            .bind(row.attempt_count < 3 ? 'pending' : 'failed', dm.errorCode, retryAt, guildId, row.rule_id, row.event_key),
          db.prepare(`INSERT INTO announcement_guild_backoff(guild_id, retry_at) VALUES (?, ?)
            ON CONFLICT(guild_id) DO UPDATE SET retry_at = MAX(retry_at, excluded.retry_at)`).bind(guildId, retryAt),
        ]);
        break;
      }
      if (!dm.ok) {
        await finish('failed', null, dm.errorCode);
        continue;
      }
      targetChannelId = dm.channelId;
    }
    const sent = await createDiscordBotMessage(env, {
      targetChannelOrThreadId: targetChannelId, payload, allowedRoleIds: [],
      attachments: attachment ? [attachment] : undefined,
    }, fetcher);
    if (!sent.ok && sent.kind === 'rate_limited') {
      // Discord's delay starts at the response, not the tick that began the send.
      const retryAt = Math.max(now, currentTime()) + Math.ceil(Math.max(1, sent.retryAfterSeconds ?? 60) * 1000);
      await db.batch([
        db.prepare(`UPDATE announcement_deliveries SET status = ?, error_code = ?, next_attempt_at = ?
          WHERE guild_id = ? AND rule_id = ? AND event_key = ? AND status = 'sending'`)
          .bind(row.attempt_count < 3 ? 'pending' : 'failed', sent.errorCode, retryAt, guildId, row.rule_id, row.event_key),
        db.prepare(`INSERT INTO announcement_guild_backoff(guild_id, retry_at) VALUES (?, ?)
          ON CONFLICT(guild_id) DO UPDATE SET retry_at = MAX(retry_at, excluded.retry_at)`).bind(guildId, retryAt),
      ]);
      break;
    }
    const errorCode = sent.ok ? deliveryNote : isDm && sent.errorCode === 'DISCORD_FORBIDDEN' ? 'ANNOUNCEMENT_DM_CLOSED' : sent.errorCode;
    await finish(sent.ok ? 'sent' : sent.kind === 'ambiguous' ? 'ambiguous' : 'failed',
      sent.ok ? sent.messageId : null, errorCode);

    async function finish(status: string, messageId: string | null, errorCode: string | null) {
      await db.prepare(`UPDATE announcement_deliveries SET status = ?, discord_message_id = ?, error_code = ?
        WHERE guild_id = ? AND rule_id = ? AND event_key = ? AND status = 'sending'`)
        .bind(status, messageId, errorCode, guildId, row.rule_id, row.event_key).run();
    }
  }
  return attempted;
}

async function failPendingDeliveries(
  db: D1Database,
  guildId: string,
  rows: ReadonlyArray<{ rule_id: string; event_key: string }>,
  attemptedAt: number,
  errorCode: 'ANNOUNCEMENT_BOT_NOT_INSTALLED' | 'ANNOUNCEMENT_ADMIN_REQUIRED',
) {
  if (!rows.length) return;
  await db.batch(rows.map((row) =>
    db.prepare(`UPDATE announcement_deliveries
      SET status = 'failed', attempted_at = ?, attempt_count = attempt_count + 1, error_code = ?
      WHERE guild_id = ? AND rule_id = ? AND event_key = ? AND status = 'pending'`)
      .bind(attemptedAt, errorCode, guildId, row.rule_id, row.event_key),
  ));
}

