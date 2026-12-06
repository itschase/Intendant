import { computeBotChannelCapabilities, fetchDiscordGuildLiveContext, type FetchLike } from '../lib/discord-api';
import { ensureGuildParentRow, getGuildTemplateAndRevision } from '../lib/embeds-store';
import { errorResponse, isValidSnowflake, jsonResponse, verifyCsrfHeader, verifySameOrigin } from '../lib/http';
import { explicitlyHidesChannelFromEveryone } from '../lib/roles';
import type { Env } from '../types';
import { resolveAuthenticatedSession } from './auth';
import { authorizeGuildLive } from './guilds';
import { validateAndRenderEmbedDraft } from '../../shared/embed-validation';
import { announcementMessageIssue, parseAnnouncementArtwork, resolveAnnouncementArtworkText } from '../../shared/announcement-artwork';
import { renderAnnouncementArtwork } from '../lib/announcement-artwork';

export async function handleAnnouncements(request: Request, env: Env, guildId: string, fetcher: FetchLike) {
  if (!isValidSnowflake(guildId)) return errorResponse(400, 'Invalid server ID.', 'INVALID_GUILD_ID');
  const auth = await resolveAuthenticatedSession(request, env);
  if (!auth) return errorResponse(401, 'Sign in to continue.', 'UNAUTHENTICATED');
  const authorization = await authorizeGuildLive(auth, env, guildId, fetcher);
  if (!authorization.ok) return authorization.response;
  if (!authorization.guild.owner) return errorResponse(403, 'Announcement settings require the server owner.', 'OWNER_REQUIRED');

  if (request.method === 'GET') {
    const query = new URL(request.url).searchParams;
    const rulesOffset = parsePageOffset(query.get('rulesOffset'));
    const historyOffset = parsePageOffset(query.get('historyOffset'));
    if (rulesOffset === null || historyOffset === null) return errorResponse(400, 'Invalid page.', 'INVALID_PAGE');
    const [rules, deliveries, intake] = await env.DB.batch([
      env.DB.prepare('SELECT * FROM announcement_rules WHERE guild_id = ? ORDER BY published_at DESC, id LIMIT 21 OFFSET ?').bind(guildId, rulesOffset),
      env.DB.prepare(`SELECT rule_id, event_key, channel_id, revision_id, status, discord_message_id, error_code, queued_at
        FROM announcement_deliveries WHERE guild_id = ? ORDER BY queued_at DESC, rule_id, event_key LIMIT 21 OFFSET ?`).bind(guildId, historyOffset),
      env.DB.prepare('SELECT enabled FROM community_event_intake WHERE guild_id = ?').bind(guildId),
    ]);
    return jsonResponse({ rules: rules.results.slice(0, 20), recentDeliveries: deliveries.results.slice(0, 20),
      moreRules: rules.results.length > 20, moreDeliveries: deliveries.results.length > 20,
      intakeEnabled: (intake.results[0] as { enabled?: number } | undefined)?.enabled === 1,
      dispatchEnabled: env.COMMUNITY_ANNOUNCEMENTS_ENABLED === 'true' });
  }
  if (!verifySameOrigin(request, env) || !(await verifyCsrfHeader(request, auth.session.csrf_token_hash))) {
    return errorResponse(403, 'Request verification failed.', 'REQUEST_VERIFICATION_FAILED');
  }
  const input: unknown = await request.json().catch(() => null);
  if (!input || typeof input !== 'object' || Array.isArray(input)) return errorResponse(400, 'Invalid announcement settings.', 'INVALID_RULE');
  const data = input as Record<string, unknown>;

  if (request.method === 'POST' && data.preview === true) {
    const artwork = parseAnnouncementArtwork(data.artwork);
    const title = typeof data.name === 'string' ? data.name.trim().slice(0, 100) : '';
    if (!artwork) return errorResponse(400, 'Invalid announcement artwork.', 'INVALID_ARTWORK');
    try {
      const variables = { member: 'Aster Lin', server: authorization.guild.name, rule: title || 'Welcome' };
      const image = await renderAnnouncementArtwork(artwork, {
        ...resolveAnnouncementArtworkText(artwork, variables), variables, initials: 'AL',
      });
      return new Response(Uint8Array.from(image.bytes), { headers: { 'Content-Type': image.contentType, 'Cache-Control': 'no-store' } });
    } catch {
      return errorResponse(503, 'Could not generate this card preview.', 'ARTWORK_UNAVAILABLE');
    }
  }
  const editing = request.method === 'PATCH';
  const ruleId = typeof data.id === 'string' && /^[A-Za-z0-9_-]{1,96}$/.test(data.id) ? data.id : null;
  if (editing && (!ruleId || typeof data.enabled !== 'boolean')) {
    return errorResponse(400, 'Choose a rule to update.', 'INVALID_RULE');
  }
  if (editing && data.enabled === false) {
    const [result] = await env.DB.batch([
      env.DB.prepare('UPDATE announcement_rules SET enabled = 0 WHERE guild_id = ? AND id = ?').bind(guildId, ruleId),
      env.DB.prepare(`UPDATE announcement_deliveries SET status = 'cancelled', error_code = 'RULE_DISABLED'
        WHERE guild_id = ? AND rule_id = ? AND status = 'pending' AND changes() = 1`).bind(guildId, ruleId),
    ]);
    return result.meta.changes === 1 ? new Response(null, { status: 204 }) : errorResponse(404, 'Rule not found.', 'RULE_NOT_FOUND');
  }

  const { kind, channelId, templateId, revisionId } = data;
  const artwork = data.artwork == null ? null : parseAnnouncementArtwork(data.artwork);
  if (data.artwork != null && !artwork) return errorResponse(400, 'Invalid announcement artwork.', 'INVALID_ARTWORK');
  const name = typeof data.name === 'string' ? data.name.trim() : '';
  if (!name || name.length > 100 || (kind !== 'join' && kind !== 'leave' && kind !== 'ban' && kind !== 'boost') ||
      typeof channelId !== 'string' || !isValidSnowflake(channelId) || typeof templateId !== 'string' || typeof revisionId !== 'string') {
    return errorResponse(400, 'Choose an event, channel and published message revision.', 'INVALID_RULE');
  }
  const context = await fetchDiscordGuildLiveContext(env, guildId, auth.session.user_id, authorization.guild, fetcher);
  if (!context.guild || !context.channels) return errorResponse(503, 'Could not verify the Discord destination.', 'DISCORD_UNAVAILABLE');
  const channel = context.channels.find((item) => item.id === channelId && (item.type === 0 || item.type === 5));
  if (context.guild.owner_id !== auth.session.user_id || !channel || !computeBotChannelCapabilities({
    channel, guild: context.guild, botMember: context.botMember,
  }).canSend) return errorResponse(403, 'The owner must select a channel Intendant can post in.', 'DESTINATION_DENIED');
  if (kind === 'ban' && !explicitlyHidesChannelFromEveryone(channel, guildId)) {
    return errorResponse(400, 'Choose a moderation channel that explicitly denies View Channel to @everyone.', 'PRIVATE_CHANNEL_REQUIRED');
  }

  const bundle = await getGuildTemplateAndRevision(env.DB, guildId, templateId, revisionId);
  if (!bundle?.revision || bundle.template.archivedAt) return errorResponse(404, 'Published message revision not found.', 'REVISION_NOT_FOUND');
  const validation = validateAndRenderEmbedDraft({
    messageMode: bundle.revision.messageMode, draft: bundle.revision.payload, senderMode: 'bot',
    variables: { 'server.id': guildId, 'server.name': context.guild.name, 'event.type': kind, 'event.title': name, 'member.name': 'Aster Lin' },
  });
  const issue = announcementMessageIssue(validation, Boolean(artwork));
  if (issue) return errorResponse(400, issue, 'INVALID_ANNOUNCEMENT_MESSAGE');
  if (artwork && !computeBotChannelCapabilities({ channel, guild: context.guild, botMember: context.botMember }).canAttach) {
    return errorResponse(403, 'Intendant cannot attach files in this channel.', 'ATTACHMENT_DENIED');
  }
  const now = Date.now();
  await ensureGuildParentRow(env.DB, guildId, context.guild.name, context.guild.icon ?? null, new Date(now).toISOString());
  if (editing) {
    const [result] = await env.DB.batch([
      env.DB.prepare(`UPDATE announcement_rules SET name = ?, kind = ?, enabled = 1,
        wait_for_screening = ?, channel_id = ?, template_id = ?, revision_id = ?, published_by = ?, published_at = ?, artwork_json = ?
        WHERE guild_id = ? AND id = ?`)
        .bind(name, kind, Number(data.waitForScreening !== false), channelId, templateId, revisionId,
          auth.session.user_id, now, artwork ? JSON.stringify(artwork) : null, guildId, ruleId),
      env.DB.prepare(`UPDATE announcement_deliveries SET status = 'cancelled', error_code = 'RULE_UPDATED'
        WHERE guild_id = ? AND rule_id = ? AND status = 'pending' AND changes() = 1`).bind(guildId, ruleId),
    ]);
    return result.meta.changes === 1 ? jsonResponse({ id: ruleId }) : errorResponse(404, 'Rule not found.', 'RULE_NOT_FOUND');
  }
  const id = crypto.randomUUID();
  await env.DB.prepare(`INSERT INTO announcement_rules
    (guild_id, id, name, kind, enabled, wait_for_screening, channel_id, template_id, revision_id, published_by, published_at, artwork_json)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`)
    .bind(guildId, id, name, kind, Number(data.enabled === true), Number(data.waitForScreening !== false), channelId,
      templateId, revisionId, auth.session.user_id, now, artwork ? JSON.stringify(artwork) : null).run();
  return jsonResponse({ id }, { status: 201 });
}

function parsePageOffset(input: string | null): number | null {
  if (input === null) return 0;
  if (!/^\d+$/.test(input)) return null;
  const value = Number(input);
  return Number.isSafeInteger(value) ? value : null;
}
