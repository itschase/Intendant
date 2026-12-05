import type { FetchLike } from './discord-api';
import { insertAuditEventIdempotent } from './db';
import { getGuildWebhookWithToken } from './embeds-store';
import { resolveYouTubeThumbnail, youtubeThumbnailUrl, youtubeVideoIdFromThumbnail } from './youtube-thumbnail';
import type { Env } from '../types';

type ObjectValue = Record<string, unknown>;
const object = (v: unknown): ObjectValue | undefined =>
  v !== null && typeof v === 'object' && !Array.isArray(v) ? v as ObjectValue : undefined;

// Change only the authored gallery for this video's YouTube image, never text,
// custom media, sender identity, colors, button URLs, or role markup.
export function upgradeVideoGallery(components: unknown, videoId: string, next: string): unknown[] | undefined {
  if (!Array.isArray(components) || youtubeVideoIdFromThumbnail(next) !== videoId) return;
  let count = 0;
  function visit(blocks: unknown[]): unknown[] {
    return blocks.map(block => {
      const b = object(block);
      if (b?.type === 17 && Array.isArray(b.components)) return { ...b, components: visit(b.components) };
      if (b?.type !== 12 || !Array.isArray(b.items)) return block;
      return { ...b, items: b.items.map(item => {
        const i = object(item);
        const m = object(i?.media);
        if (typeof m?.url !== 'string' || !/\/(?:hqdefault|sddefault|mqdefault)\.jpg$/.test(m.url) ||
            youtubeVideoIdFromThumbnail(m.url) !== videoId || m.url === next) return item;
        count++;
        return { ...i, media: { ...m, url: next } };
      }) };
    });
  }
  const upgraded = visit(components);
  return count === 1 ? upgraded : undefined;
}

// The Discord response adds read-only fields (component IDs, media proxies).
// Match every authored field before changing anything, and skip divergent posts.
export function matchesAuthoredComponents(live: unknown, stored: unknown): boolean {
  if (Array.isArray(stored)) return Array.isArray(live) && live.length === stored.length &&
    stored.every((child, i) => matchesAuthoredComponents(live[i], child));
  const expected = object(stored);
  if (expected) {
    const found = object(live);
    return !!found && Object.entries(expected).every(([key, value]) =>
      matchesAuthoredComponents(found[key], value));
  }
  return live === stored || (live === undefined && (stored === false || stored === null));
}

interface Candidate {
  id: string; discord_message_id: string; webhook_id: string; event_id: string; payload_snapshot_json: string;
}
export const THUMBNAIL_BACKFILL_CRON = '1-59 * * * *';
const GUILD = '1532823859856670871';
const CHANNEL = '1532828729640882408';
const AUTHORIZED_BEFORE = '2026-12-05T22:29:00.000Z';
const EXPIRES = Date.parse('2026-12-06T00:00:00Z');
const ACTION = 'social.youtube_thumbnail_backfill.dec05.maxres';
// These specific source images were independently verified on YouTube before the repair.
const VERIFIED_MAXRES = new Set(['hLUJo_DYSQg', 'LPw_hEP3A64', 'rGnxMikcHY8', 'a_IH3qFvi68', 'i7rN_2Om8sY',
  'CGR4Uf89vRA', 'xI8_07rX5GU', '5F8sN4PaDJA', 'xMOZd-rSTl4', 'KGy4R6P2j4I']);

export async function runYouTubeThumbnailBackfill(env: Env, fetcher: FetchLike) {
  if (Date.now() >= EXPIRES) return { outcomes: [], deferred: false };
  const { results } = await env.DB.prepare(
    "SELECT DISTINCT p.id,p.discord_message_id,p.webhook_id,p.payload_snapshot_json,e.external_event_id AS event_id " +
    "FROM embed_publications p JOIN social_alert_deliveries d ON d.publication_id=p.id AND d.guild_id=p.guild_id " +
    "JOIN social_provider_events e ON e.id=d.provider_event_id " +
    "WHERE p.guild_id=? AND p.channel_id=? AND p.created_at<? AND p.thread_id IS NULL AND " +
    "p.actor_user_id='system_social' AND p.sender_mode='managed_webhook' AND p.message_mode='components_v2' AND " +
    "p.status IN ('sent','edited') AND p.discord_message_id IS NOT NULL AND p.webhook_id IS NOT NULL AND e.provider='youtube' AND " +
    "NOT EXISTS(SELECT 1 FROM guild_audit_events a WHERE a.id=?||p.id) ORDER BY p.id LIMIT 5",
  ).bind(GUILD, CHANNEL, AUTHORIZED_BEFORE, ACTION + ':').all<Candidate>();
  const outcomes: string[] = [];
  let deferred = false;
  for (const row of results) {
    let step = 'opening saved message';
    const result = await repair(row, stage => { step = stage; }).catch((error: unknown) =>
      'retry ' + step + (error instanceof Error ? ' (' + (['Error', 'TypeError', 'SyntaxError', 'OperationError', 'TimeoutError', 'AbortError'].includes(error.name) ? error.name : 'runtime error') + ')' : ''));
    if (result.startsWith('retry')) { outcomes.push(result); deferred = true; break; }
    outcomes.push(result);
    await insertAuditEventIdempotent(env.DB, {
      id: ACTION + ':' + row.id, guildId: GUILD, interactionId: null, source: 'dashboard',
      action: ACTION, actorUserId: 'system_social', actorLabel: 'Intendant',
      outcome: result === 'maxres' || result === 'widescreen' || result === 'deleted' ? 'ok' : 'unavailable',
      summary: 'YouTube alert thumbnail repair: ' + result + '.',
      detail: { publicationId: row.id, result }, createdAt: new Date().toISOString(),
    });
  }

  return { outcomes, deferred };

  async function repair(row: Candidate, step: (label: string) => void): Promise<string> {
    if (!/^\d{17,20}$/.test(row.discord_message_id)) return 'invalid message';
    const snapshot = object(JSON.parse(row.payload_snapshot_json));
    const payload = object(snapshot?.discordPayload);
    if (!snapshot || !payload || !Array.isArray(payload.components)) return 'no saved components';
    step('finding artwork');
    const newUrl = VERIFIED_MAXRES.has(row.event_id) ? youtubeThumbnailUrl(row.event_id, 'maxresdefault')
      : await resolveYouTubeThumbnail(row.event_id, fetcher);
    const updated = upgradeVideoGallery(payload.components, row.event_id, newUrl);
    if (!updated) return 'no matching older thumbnail';
    step('opening original webhook');
    const webhook = await getGuildWebhookWithToken(env.DB, GUILD, row.webhook_id, env.TOKEN_ENCRYPTION_KEY);
    if (!webhook || webhook.record.status !== 'active' || webhook.record.channelId !== CHANNEL) return 'original webhook unavailable';
    const webhookId = webhook.record.discordWebhookId;
    const url = 'https://discord.com/api/v10/webhooks/' + webhookId + '/' + encodeURIComponent(webhook.decryptedToken) + '/messages/' + row.discord_message_id;
    step('reading from Discord');
    // Read the message through the bot's channel API. The webhook credential
    // remains confined to the PATCH which only its original sender can perform.
    const response = await fetcher('https://discord.com/api/v10/channels/' + CHANNEL + '/messages/' + row.discord_message_id, {
      headers: { Authorization: 'Bot ' + env.DISCORD_BOT_TOKEN }, redirect: 'manual', signal: AbortSignal.timeout(4000),
    });
    if (response.status === 429 || response.status >= 500) return 'retry Discord read ' + response.status;
    if (!response.ok) {
      const errorBody = await response.json<{ code?: number }>().catch(() => null);
      return response.status === 404 && errorBody?.code === 10008 ? 'deleted' : 'Discord read failed ' + response.status;
    }
    step('reading Discord response');
    const live = await response.json<{ id?: string; webhook_id?: string; channel_id?: string; components?: unknown }>();
    if (live.id !== row.discord_message_id || live.webhook_id !== webhookId || live.channel_id !== CHANNEL) return 'destination mismatch';
    if (!matchesAuthoredComponents(live.components, updated)) {
      if (!matchesAuthoredComponents(live.components, payload.components)) return 'Discord message differs from saved version';
      step('rechecking publication');
      const current = await env.DB.prepare("SELECT 1 FROM embed_publications WHERE id=? AND guild_id=? AND channel_id=? " +
        "AND status IN ('sent','edited') AND payload_snapshot_json=?").bind(row.id, GUILD, CHANNEL, row.payload_snapshot_json).first();
      if (!current) return 'retry';
      step('editing in Discord');
      const edit = await fetcher(url + '?with_components=true', {
        method: 'PATCH', redirect: 'manual', signal: AbortSignal.timeout(4000),
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ components: updated, allowed_mentions: { parse: [], roles: [], users: [], replied_user: false } }),
      });
      if (edit.status === 429 || edit.status >= 500) return 'retry Discord edit ' + edit.status;
      if (!edit.ok) {
        const errorBody = await edit.json<{ code?: number }>().catch(() => null);
        return edit.status === 404 && errorBody?.code === 10008 ? 'deleted' : 'Discord edit failed ' + edit.status;
      }
      step('confirming Discord edit');
      const verified = await edit.json<{ id?: string; components?: unknown }>();
      if (verified.id !== row.discord_message_id || !matchesAuthoredComponents(verified.components, updated)) {
        return 'Discord did not confirm the new thumbnail';
      }
    }
    step('recording verified edit');
    const result = await env.DB.prepare("UPDATE embed_publications SET payload_snapshot_json=?, updated_at=? " +
      "WHERE id=? AND guild_id=? AND status IN ('sent','edited') AND payload_snapshot_json=?")
      .bind(JSON.stringify({ ...snapshot, discordPayload: { ...payload, components: updated } }), new Date().toISOString(),
        row.id, GUILD, row.payload_snapshot_json).run();
    if (result.meta.changes !== 1) return 'retry';
    return newUrl.endsWith('/maxresdefault.jpg') ? 'maxres' : 'widescreen';
  }
}
