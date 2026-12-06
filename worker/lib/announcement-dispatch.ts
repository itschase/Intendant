import { validateAndRenderEmbedDraft } from '../../shared/embed-validation';
import type { Env } from '../types';
import { computeBotChannelCapabilities, createDiscordBotMessage, fetchDiscordGuildLiveContext,
  inspectBotInstallation, type FetchLike } from './discord-api';
import { getGuildTemplateAndRevision } from './embeds-store';
import { explicitlyHidesChannelFromEveryone } from './roles';
import { announcementArtworkPayload, announcementMessageIssue, parseAnnouncementArtwork, resolveAnnouncementArtworkText } from '../../shared/announcement-artwork';
import { renderAnnouncementArtwork } from './announcement-artwork';
import { safeAnnouncementMemberName } from '../../shared/community-events';

/** Drain a bounded batch for an explicitly enabled guild. Safe to invoke concurrently. */
export async function dispatchGuildAnnouncements(env: Env, guildId: string, fetcher: FetchLike = fetch, now = Date.now()) {
  const { DB: db } = env;
  const pending = await db.prepare(`SELECT d.*, r.kind, r.name, r.published_by, e.member_json FROM announcement_deliveries d
    LEFT JOIN community_event_inbox e ON e.guild_id = d.guild_id AND e.event_key = d.event_key AND e.subject_id = d.subject_id
    JOIN announcement_rules r ON r.guild_id = d.guild_id AND r.id = d.rule_id AND r.enabled = 1
    JOIN community_event_intake i ON i.guild_id = d.guild_id AND i.enabled = 1
    WHERE d.guild_id = ? AND d.status = 'pending' AND d.next_attempt_at <= ?
    AND NOT EXISTS (SELECT 1 FROM announcement_guild_backoff b WHERE b.guild_id = d.guild_id AND b.retry_at > ?)
    ORDER BY d.queued_at, d.rule_id, d.event_key LIMIT 10`)
    .bind(guildId, now, now).all<{ rule_id: string; event_key: string; channel_id: string; template_id: string;
      revision_id: string; kind: string; name: string; published_by: string; attempt_count: number; artwork_json: string | null; member_json: string | null }>();
  if (!pending.results.length) return 0;

  const context = await fetchDiscordGuildLiveContext(env, guildId, null, null, fetcher);
  if (!context.guild || !context.channels) return 0;
  const installation = await inspectBotInstallation(env, guildId, fetcher);
  if (installation.hasAdministratorGrant !== true) return 0;

  let attempted = 0;
  for (const row of pending.results) {
    const channel = context.channels.find((item) => item.id === row.channel_id && (item.type === 0 || item.type === 5));
    const capabilities = channel ? computeBotChannelCapabilities({ channel, guild: context.guild, botMember: context.botMember }) : null;
    const allowed = row.published_by === context.guild.owner_id && channel &&
      (row.kind !== 'ban' || explicitlyHidesChannelFromEveryone(channel, guildId)) && computeBotChannelCapabilities({
      channel, guild: context.guild, botMember: context.botMember,
    }).canSend && (!row.artwork_json || capabilities?.canAttach);
    const bundle = allowed ? await getGuildTemplateAndRevision(db, guildId, row.template_id, row.revision_id) : null;
    const revision = bundle?.revision;
    let memberName: string | undefined;
    try {
      const member = row.member_json ? JSON.parse(row.member_json) as { displayName?: unknown } : null;
      memberName = safeAnnouncementMemberName(member?.displayName);
    } catch { /* A missing or older event can still use generic artwork. */ }
    const rendered = revision && !bundle.template.archivedAt ? validateAndRenderEmbedDraft({
      messageMode: revision.messageMode, draft: revision.payload,
      variables: { 'server.id': guildId, 'server.name': context.guild.name, 'event.type': row.kind, 'event.title': row.name, 'member.name': memberName ?? 'Member' },
      senderMode: 'bot',
    }) : null;
    const claim = await db.prepare(`UPDATE announcement_deliveries SET status = 'sending', attempted_at = ?, attempt_count = attempt_count + 1
      WHERE guild_id = ? AND rule_id = ? AND event_key = ? AND status = 'pending' AND next_attempt_at <= ?
      AND EXISTS (SELECT 1 FROM community_event_intake WHERE guild_id = ? AND enabled = 1)
      AND NOT EXISTS (SELECT 1 FROM announcement_guild_backoff WHERE guild_id = ? AND retry_at > ?)
      AND EXISTS (SELECT 1 FROM announcement_rules WHERE guild_id = ? AND id = ? AND enabled = 1 AND published_by = ?)`)
      .bind(now, guildId, row.rule_id, row.event_key, now, guildId, guildId, now, guildId, row.rule_id, row.published_by).run();
    if (claim.meta.changes !== 1) continue;
    attempted += 1;

    if (!rendered || announcementMessageIssue(rendered, Boolean(row.artwork_json))) {
      await finish('failed', null, !allowed ? 'DESTINATION_OR_OWNER_CHANGED' : 'INVALID_OR_UNSUPPORTED_MESSAGE');
      continue;
    }
    let attachment: Awaited<ReturnType<typeof renderAnnouncementArtwork>> | undefined;
    let payload = rendered.discordPayload;
    if (row.artwork_json) {
      try {
        const card = parseAnnouncementArtwork(JSON.parse(row.artwork_json));
        if (!card) throw new Error('Invalid artwork');
        const variables = { member: memberName, server: context.guild.name, rule: row.name };
        attachment = await renderAnnouncementArtwork(card, {
          ...resolveAnnouncementArtworkText(card, variables), variables,
          initials: memberName?.split(' ').slice(0, 2).map(part => Array.from(part)[0]).join(''),
        });
        payload = announcementArtworkPayload(rendered, attachment.filename, card.placement);
      } catch {
        await finish('failed', null, 'ARTWORK_RENDER_FAILED');
        continue;
      }
    }
    const sent = await createDiscordBotMessage(env, {
      targetChannelOrThreadId: row.channel_id, payload, allowedRoleIds: [],
      attachments: attachment ? [attachment] : undefined,
    }, fetcher);
    if (!sent.ok && sent.kind === 'rate_limited') {
      const retryAt = now + Math.ceil(Math.max(1, sent.retryAfterSeconds ?? 60) * 1000);
      await db.batch([
        db.prepare(`UPDATE announcement_deliveries SET status = ?, error_code = ?, next_attempt_at = ?
          WHERE guild_id = ? AND rule_id = ? AND event_key = ? AND status = 'sending'`)
          .bind(row.attempt_count < 3 ? 'pending' : 'failed', sent.errorCode, retryAt, guildId, row.rule_id, row.event_key),
        db.prepare(`INSERT INTO announcement_guild_backoff(guild_id, retry_at) VALUES (?, ?)
          ON CONFLICT(guild_id) DO UPDATE SET retry_at = MAX(retry_at, excluded.retry_at)`).bind(guildId, retryAt),
      ]);
      break;
    }
    await finish(sent.ok ? 'sent' : sent.kind === 'ambiguous' ? 'ambiguous' : 'failed',
      sent.ok ? sent.messageId : null, sent.ok ? null : sent.errorCode);

    async function finish(status: string, messageId: string | null, errorCode: string | null) {
      await db.prepare(`UPDATE announcement_deliveries SET status = ?, discord_message_id = ?, error_code = ?
        WHERE guild_id = ? AND rule_id = ? AND event_key = ? AND status = 'sending'`)
        .bind(status, messageId, errorCode, guildId, row.rule_id, row.event_key).run();
    }
  }
  return attempted;
}
