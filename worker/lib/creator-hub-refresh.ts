import { createServerPermissionCheck } from './server-permission-lock';
import { createCreatorHubDraft, createCreatorHubCompanionDraft, preserveExistingCreatorHubCards, hasCreatorRefreshSource, MAX_CREATOR_CARDS, validateCreatorHub, type CreatorHub, type CreatorHubSourceHealth, type CreatorSection } from '../../shared/creator-hub';
import { validateAndRenderEmbedDraft } from '../../shared/embed-validation';
import { editDiscordBotMessage, type FetchLike } from './discord-api';
import { isValidSnowflake } from './http';
import { creatorFeedEnvForGuild, refreshCreatorFeed, type VerifiedCreatorFeedProfile } from './creator-feed-provider';
import { parseCreatorFeedSource } from '../../shared/creator-feed-sources';
import type { Env } from '../types';
import { refreshPublicCreatorAvatar } from './creator-public-avatar';
import { applyCreatorPostArtwork } from './creator-post-artwork';
import { resolveWorkerAppOrigin } from './publisher';

export const creatorHubRefreshCron = '25 6 * * *';
const dayMs = 24 * 60 * 60 * 1000;
const leaseMs = 90_000;
const manualCooldownMs = 15 * 60_000;
export type CreatorHubCadence = 1 | 3 | 7;
const hubLimit = 4;
const outboundLimit = 24;
type Status = 'pending' | 'updated' | 'unchanged' | 'source_unavailable' | 'republish_required' | 'delivery_failed' | 'no_sources';
export interface CreatorHubRefreshState {
  enabled: boolean;
  lastCheckedAt: string | null;
  lastSuccessAt: string | null;
  nextCheckAt: string | null;
  status: Status;
  publicationId: string | null;
  messageUrl: string | null;
  cadenceDays: CreatorHubCadence;
  sources?: CreatorHubSourceHealth[];
  retirementPending?: boolean;
  companionMessageUrl?: string | null;
  companionActivationPending?: boolean;
}
interface RefreshRow {
  guild_id: string;
  enabled: number;
  cadence_days: CreatorHubCadence;
  channel_id?: string;
  discord_message_id?: string;
  next_check_ms: number;
  last_checked_ms: number | null;
  last_success_ms: number | null;
  status: Status;
  publication_id: string | null;
  publication_version: number | null;
  publication_snapshot: string | null;
  retiring_publication_id?: string | null;
  companion_publication_id?: string | null;
  companion_activation_pending?: number;
  companion_publication_snapshot?: string | null;
  companion_message_id?: string | null;
  retiring_companion_publication_id?: string | null;
  cache_json: string;
  lease_id: string | null;
  lease_until_ms: number;
}
interface HubRow { version: number; hub_json: string }
interface PublicationRow {
  channel_id: string;
  discord_message_id: string;
  payload_snapshot_json: string;
}
const date = (ms: number | null) => ms === null ? null : new Date(ms).toISOString();

export async function readCreatorHubRefresh(db: D1Database, guildId: string): Promise<CreatorHubRefreshState | null> {
  const row = await db.prepare("SELECT r.*, p.channel_id, p.discord_message_id, c.discord_message_id AS companion_message_id FROM creator_hub_refresh r LEFT JOIN embed_publications p ON p.guild_id = r.guild_id AND p.id = r.publication_id AND p.status IN ('sent', 'edited') LEFT JOIN embed_publications c ON c.guild_id = r.guild_id AND c.id = r.companion_publication_id AND c.channel_id = p.channel_id AND c.status IN ('sent','edited') WHERE r.guild_id = ?").bind(guildId).first<RefreshRow>();
  return row ? {
    enabled: row.enabled === 1,
    lastCheckedAt: date(row.last_checked_ms),
    lastSuccessAt: date(row.last_success_ms),
    nextCheckAt: row.enabled === 1 ? date(row.next_check_ms) : null,
    status: row.status,
    publicationId: row.publication_id,
    cadenceDays: row.cadence_days,
    sources: readSourceHealth(row.cache_json),
    ...(row.companion_activation_pending === 1 && { companionActivationPending: true }),
    ...((row.retiring_publication_id || row.retiring_companion_publication_id) && { retirementPending: true }),
    ...(row.channel_id && row.companion_message_id && isValidSnowflake(row.channel_id) && isValidSnowflake(row.companion_message_id) && {
      companionMessageUrl: 'https://discord.com/channels/' + guildId + '/' + row.channel_id + '/' + row.companion_message_id,
    }),
    messageUrl: row.channel_id && row.discord_message_id && isValidSnowflake(row.channel_id) && isValidSnowflake(row.discord_message_id)
      ? 'https://discord.com/channels/' + guildId + '/' + row.channel_id + '/' + row.discord_message_id : null,
  } : null;
}

function nextDailyRun(now: number): number {
  const today = new Date(now);
  today.setUTCHours(6, 25, 0, 0);
  return today.getTime() > now ? today.getTime() : today.getTime() + dayMs;
}

export async function setCreatorHubRefresh(db: D1Database, guildId: string, enabled: boolean, now = Date.now(), cadence?: CreatorHubCadence) {
  const result = await db.prepare(
    "INSERT INTO creator_hub_refresh (guild_id, enabled, next_check_ms, status, cadence_days) SELECT guild_id, ?, ?, 'pending', ? FROM creator_hubs WHERE guild_id = ? " +
    'ON CONFLICT(guild_id) DO UPDATE SET next_check_ms = CASE WHEN (enabled = 0 AND excluded.enabled = 1) OR (? IS NOT NULL AND cadence_days <> ?) THEN excluded.next_check_ms ELSE next_check_ms END, ' +
    "status = CASE WHEN enabled = 0 AND excluded.enabled = 1 AND status = 'no_sources' THEN 'pending' ELSE status END, " +
    'enabled = excluded.enabled, cadence_days = COALESCE(?, cadence_days) WHERE lease_until_ms <= ?',
  ).bind(Number(enabled), nextDailyRun(now), cadence ?? 1, guildId, cadence ?? null, cadence ?? null, cadence ?? null, now).run();
  return result.meta.changes === 1 ? readCreatorHubRefresh(db, guildId) : null;
}

function renderHub(hub: CreatorHub, separateCompanion = false): Record<string, unknown> | null {
  const rendered = validateAndRenderEmbedDraft({
    messageMode: 'components_v2', draft: createCreatorHubDraft(hub, separateCompanion), variables: {}, senderMode: 'bot',
  });
  return rendered.valid ? rendered.discordPayload : null;
}

function snapshot(payload: Record<string, unknown>) {
  return JSON.stringify({ discordPayload: payload, senderMode: 'bot', messageMode: 'components_v2' });
}

function publicationMatches(p: PublicationRow, payload: Record<string, unknown>): boolean {
  try {
    return JSON.stringify(JSON.parse(p.payload_snapshot_json).discordPayload) === JSON.stringify(payload);
  } catch { return false; }
}

export async function bindCreatorHubPublication(db: D1Database, guildId: string, publicationId: string, actorUserId: string, now = Date.now()): Promise<boolean> {
  const [hub, receipt] = await Promise.all([
    db.prepare('SELECT version, hub_json FROM creator_hubs WHERE guild_id = ?').bind(guildId).first<HubRow>(),
    db.prepare("SELECT channel_id, discord_message_id, payload_snapshot_json FROM embed_publications WHERE guild_id = ? AND id = ? AND actor_user_id = ? AND status = 'sent' AND message_mode = 'components_v2' AND sender_mode = 'bot' AND is_test = 0 AND thread_id IS NULL")
      .bind(guildId, publicationId, actorUserId).first<PublicationRow>(),
  ]);
  if (!hub || !receipt || !isValidSnowflake(receipt.channel_id) || !isValidSnowflake(receipt.discord_message_id)) return false;
  try {
    const payload = renderHub(validateCreatorHub(JSON.parse(hub.hub_json)));
    if (!payload || !publicationMatches(receipt, payload)) return false;
  } catch { return false; }
  const result = await db.prepare(
    "INSERT INTO creator_hub_refresh (guild_id, enabled, next_check_ms, status, publication_id, publication_version, publication_snapshot) SELECT guild_id, 0, ?, 'pending', ?, version, ? FROM creator_hubs " +
    'WHERE guild_id = ? AND version = ? ' +
    "AND EXISTS (SELECT 1 FROM embed_publications WHERE guild_id = ? AND id = ? AND status = 'sent' AND payload_snapshot_json = ?) " +
    'ON CONFLICT(guild_id) DO UPDATE SET publication_id = excluded.publication_id, publication_version = excluded.publication_version, publication_snapshot = excluded.publication_snapshot ' +
    'WHERE lease_until_ms <= ? AND retiring_publication_id IS NULL AND retiring_companion_publication_id IS NULL AND companion_publication_id IS NULL AND (publication_id IS NULL OR publication_id = excluded.publication_id)',
  ).bind(nextDailyRun(now), publicationId, receipt.payload_snapshot_json, guildId, hub.version, guildId, publicationId, receipt.payload_snapshot_json, now).run();
  return result.meta.changes === 1;
}

/** Update the verified companion under the shared lease; never send from refresh. */
async function updateCompanion(env: Env, guildId: string, lease: string, primaryChannel: string, hub: CreatorHub, fetcher: FetchLike, clockNow: number): Promise<{ ok: boolean; edited: boolean }> {
  const row = await env.DB.prepare(
    "SELECT c.id, c.channel_id, c.discord_message_id, c.payload_snapshot_json, r.companion_publication_snapshot FROM creator_hub_refresh r " +
    "JOIN embed_publications c ON c.id = r.companion_publication_id AND c.guild_id = r.guild_id " +
    "JOIN embed_publications p ON p.id = r.publication_id AND p.guild_id = r.guild_id AND p.channel_id = c.channel_id AND p.discord_message_id <> c.discord_message_id " +
    "WHERE r.guild_id = ? AND r.lease_id = ? AND r.lease_until_ms > ? AND c.channel_id = ? " +
    "AND c.status IN ('sent','edited') AND c.sender_mode = 'bot' AND c.message_mode = 'components_v2' AND c.is_test = 0 AND c.thread_id IS NULL",
  ).bind(guildId, lease, clockNow, primaryChannel).first<PublicationRow & { id: string; companion_publication_snapshot: string }>();
  if (!row || row.payload_snapshot_json !== row.companion_publication_snapshot || !isValidSnowflake(row.discord_message_id)) return { ok: false, edited: false };
  const draft = createCreatorHubCompanionDraft(hub);
  if (!draft) return { ok: false, edited: false };
  const rendered = validateAndRenderEmbedDraft({ messageMode: 'components_v2', draft, variables: {}, senderMode: 'bot' });
  if (!rendered.valid) return { ok: false, edited: false };
  if (publicationMatches(row, rendered.discordPayload)) return { ok: true, edited: false };
  const patched = await editDiscordBotMessage(env, {
    targetChannelOrThreadId: row.channel_id, messageId: row.discord_message_id, payload: rendered.discordPayload, allowedRoleIds: [],
  }, fetcher);
  if (!patched.ok || patched.messageId !== row.discord_message_id) return { ok: false, edited: false };
  const serialized = snapshot(rendered.discordPayload);
  const saved = await env.DB.batch([
    env.DB.prepare("UPDATE embed_publications SET status = 'edited', payload_snapshot_json = ?, updated_at = ? " +
      "WHERE guild_id = ? AND id = ? AND status IN ('sent','edited') AND payload_snapshot_json = ? AND discord_message_id = ? " +
      "AND EXISTS (SELECT 1 FROM creator_hub_refresh WHERE guild_id = ? AND lease_id = ? AND companion_publication_id = ?)")
      .bind(serialized, new Date(clockNow).toISOString(), guildId, row.id, row.payload_snapshot_json, row.discord_message_id, guildId, lease, row.id),
    env.DB.prepare("UPDATE creator_hub_refresh SET companion_publication_snapshot = ? WHERE guild_id = ? AND lease_id = ? AND companion_publication_id = ? AND changes() = 1")
      .bind(serialized, guildId, lease, row.id),
  ]);
  return { ok: saved[1].meta.changes === 1, edited: true };
}

/** Update bound publications, under the same lease as scheduled refresh. No POST to Discord. */
export async function updateBoundCreatorHub(env: Env, guildId: string, version: number, fetcher: FetchLike = fetch, activation?: { expectedPublicationId: string; preservePrimary: boolean }): Promise<'updated' | 'conflict' | 'not-linked' | 'failed' | 'companion-failed'> {
  const now = Date.now();
  const lease = crypto.randomUUID();
  const take = await env.DB.prepare(
    'UPDATE creator_hub_refresh SET lease_id = ?, lease_until_ms = ? WHERE guild_id = ? AND publication_id IS NOT NULL AND lease_until_ms <= ? ' +
    'AND EXISTS (SELECT 1 FROM creator_hubs WHERE guild_id = ? AND version = ?)',
  ).bind(lease, now + leaseMs, guildId, now, guildId, version).run();
  if (take.meta.changes !== 1) return 'conflict';
  try {
    const row = await env.DB.prepare(
      "SELECT h.hub_json, r.publication_id, r.publication_snapshot, r.publication_version, r.companion_publication_id, r.companion_activation_pending, p.channel_id, p.discord_message_id, p.payload_snapshot_json FROM creator_hubs h " +
      "JOIN creator_hub_refresh r ON r.guild_id = h.guild_id JOIN embed_publications p ON p.guild_id = h.guild_id AND p.id = r.publication_id " +
      "WHERE h.guild_id = ? AND h.version = ? AND r.lease_id = ? AND p.status IN ('sent','edited') AND p.sender_mode = 'bot' AND p.message_mode = 'components_v2' AND p.is_test = 0 AND p.thread_id IS NULL",
    ).bind(guildId, version, lease).first<PublicationRow & { hub_json: string; publication_id: string; publication_snapshot: string; publication_version: number | null; companion_publication_id: string | null; companion_activation_pending: number }>();
    if (!row || row.payload_snapshot_json !== row.publication_snapshot || !isValidSnowflake(row.channel_id) || !isValidSnowflake(row.discord_message_id)) return 'not-linked';
    if (activation && row.publication_id !== activation.expectedPublicationId) return 'conflict';
    const hub = validateCreatorHub(JSON.parse(row.hub_json));
    let payload = renderHub(hub, Boolean(row.companion_publication_id));
    if (payload && (activation?.preservePrimary || row.companion_activation_pending === 1) && row.publication_version === version) {
      payload = preserveExistingCreatorHubCards(JSON.parse(row.payload_snapshot_json).discordPayload, payload) ?? payload;
    }
    if (!payload) return 'failed';
    if (row.companion_publication_id &&
        !(await updateCompanion(env, guildId, lease, row.channel_id, hub, fetcher, Date.now())).ok) return 'companion-failed';
    if (!payload) return 'failed';
    const alreadyPublished = publicationMatches(row, payload);
    let refreshedSnapshot = row.payload_snapshot_json;
    if (!alreadyPublished) {
      const result = await editDiscordBotMessage(env, {
        targetChannelOrThreadId: row.channel_id, messageId: row.discord_message_id, payload, allowedRoleIds: [],
      }, fetcher);
      if (!result.ok || result.messageId !== row.discord_message_id) return 'failed';
      refreshedSnapshot = snapshot(payload);
    }
    const saved = await env.DB.batch([
      env.DB.prepare("UPDATE embed_publications SET status = CASE WHEN ? THEN status ELSE 'edited' END, payload_snapshot_json = ?, updated_at = ? " +
        "WHERE guild_id = ? AND id = ? AND status IN ('sent','edited') AND payload_snapshot_json = ? AND discord_message_id = ? " +
        "AND EXISTS (SELECT 1 FROM creator_hub_refresh WHERE guild_id = ? AND lease_id = ? AND publication_id = ?)")
        .bind(Number(alreadyPublished), refreshedSnapshot, new Date(now).toISOString(), guildId, row.publication_id, row.payload_snapshot_json, row.discord_message_id, guildId, lease, row.publication_id),
      env.DB.prepare("UPDATE creator_hub_refresh SET publication_version = ?, publication_snapshot = ?, companion_activation_pending = 0, status = 'updated' WHERE guild_id = ? AND lease_id = ? AND changes() = 1")
        .bind(version, refreshedSnapshot, guildId, lease),
    ]);
    return saved[1].meta.changes === 1 ? 'updated' : 'conflict';
  } catch { return 'failed'; }
  finally {
    await env.DB.prepare('UPDATE creator_hub_refresh SET lease_id = NULL, lease_until_ms = 0 WHERE guild_id = ? AND lease_id = ?').bind(guildId, lease).run();
  }
}

const oneLine = (input: string, max: number): string => input.replace(/\p{Cc}+/gu, ' ').trim().slice(0, max);

interface FeedCacheEntry {
  sourceUrl: string;
  profile?: VerifiedCreatorFeedProfile;
  resolvedAt: number;
  status?: CreatorHubSourceHealth['status'];
  checkedAt?: number | null;
  successAt?: number | null;
}

function readFeedCache(serialized: string): FeedCacheEntry[] {
  try {
    const rows = JSON.parse(serialized) as unknown;
    if (!Array.isArray(rows)) return [];
    return rows.filter((row): row is FeedCacheEntry => {
      return !!row && typeof row === 'object' && typeof row.sourceUrl === 'string' &&
        parseCreatorFeedSource(row.sourceUrl)?.url === row.sourceUrl && typeof row.resolvedAt === 'number';
    });
  } catch { return []; }
}

const sourceDate = (value: number | null | undefined) =>
  typeof value === 'number' && Number.isFinite(value) && value > 0 && value <= 8.64e15 ? date(value) : null;

function readSourceHealth(serialized: string): CreatorHubSourceHealth[] {
  return readFeedCache(serialized).flatMap(entry => {
    const { status } = entry;
    if (status !== 'current' && status !== 'unavailable' && status !== 'not_connected' && status !== 'deferred') return [];
    return [{ sourceUrl: entry.sourceUrl, status, lastCheckedAt: sourceDate(entry.checkedAt), lastSuccessAt: sourceDate(entry.successAt) }];
  });
}

async function refreshSection(
  section: CreatorSection, fetcher: FetchLike, cache: FeedCacheEntry[], nextCache: Map<string, FeedCacheEntry>,
  now: number, env: Env, remainingRequestBudget: () => number, guildId: string, forceMedia: boolean,
): Promise<CreatorSection | null> {
  const parsed = parseCreatorFeedSource(section.profileUrl);
  if (!parsed?.automatic) return null;
  const prior = cache.find(entry => entry.sourceUrl === parsed.url);
  const trusted = prior?.profile?.platform === parsed.platform && prior.resolvedAt >= now - 7 * dayMs
    ? { sourceUrl: prior.sourceUrl, profile: prior.profile } : undefined;
  const recordFailure = (status: CreatorHubSourceHealth['status'], checkedAt: number | null) => {
    nextCache.set(parsed.url, {
      sourceUrl: parsed.url, status, checkedAt, successAt: prior?.successAt ?? null,
      resolvedAt: trusted ? prior!.resolvedAt : 0,
      ...(trusted && { profile: trusted.profile }),
    });
  };
  if (remainingRequestBudget() <= 0) {
    recordFailure('deferred', prior?.checkedAt ?? null);
    return null;
  }
  try {
    const result = await refreshCreatorFeed(section.profileUrl, fetcher, trusted, creatorFeedEnvForGuild(env, guildId), section.cards[0]?.imageUrl, forceMedia);
    if (result.status !== 'ok') {
      recordFailure(remainingRequestBudget() < 0 ? 'deferred' : result.status === 'unsupported' ? 'not_connected' : 'unavailable', now);
      return null;
    }
    const { profile } = result;
    const refreshed = {
      ...section,
      displayName: oneLine(profile.label, 80) || section.displayName,
      avatarUrl: profile.avatarUrl || section.avatarUrl,
      cards: result.posts.slice(0, MAX_CREATOR_CARDS).map(post => ({
        title: oneLine(post.title, 80) || 'New post', description: '',
        url: post.url, buttonLabel: 'Open post', imageUrl: post.imageUrl,
      })),
    };
    // Validate before recording a successful fetch; invalid provider cards must
    // not overwrite the last good feed, or fault the other source sections.
    const valid = validateCreatorHub({ title: 'Creator Hub', sections: [refreshed] }).sections[0];
    const composited = valid.postArtwork
      ? await applyCreatorPostArtwork(env, guildId, resolveWorkerAppOrigin('https://intendant.itschase.workers.dev', env),
        valid, fetcher, 'system_creator_hub', section, now)
      : { section: valid };
    nextCache.set(parsed.url, {
      sourceUrl: parsed.url, profile, resolvedAt: trusted ? prior!.resolvedAt : now,
      status: 'current', checkedAt: now, successAt: now,
    });
    return composited.section;
  } catch {
    recordFailure(remainingRequestBudget() < 0 ? 'deferred' : 'unavailable', now);
    return null;
  }
}

interface TickReport { examined: number; checked: number; edited: number; failed: number }
export async function runCreatorHubRefresh(
  env: Env, fetcher: FetchLike = fetch, scheduledTime = Date.now(), now = Date.now(), onlyGuild?: string,
): Promise<TickReport> {
  const startedAt = Date.now();
  const clock = () => now + Math.max(0, Date.now() - startedAt);
  const report: TickReport = { examined: 0, checked: 0, edited: 0, failed: 0 };
  // Budget counts attempted outbound requests, including rejected and redirected attempts.
  let outbound = 0;
  const boundedFetch: FetchLike = (input, init) => {
    if (++outbound > outboundLimit) return Promise.reject(new Error('Creator Hub daily request cap reached'));
    return fetcher(input, init);
  };
  // Skip stale replays. Retry ownership is enforced separately by next_check_ms and a short lease.
  if (!Number.isFinite(scheduledTime) || now - scheduledTime > 60 * 60 * 1000 || scheduledTime > now + 60_000) return report;
  const query = 'SELECT r.*, h.version, h.hub_json FROM creator_hub_refresh AS r JOIN creator_hubs AS h ON h.guild_id = r.guild_id ';
  const rows = await (onlyGuild
    ? env.DB.prepare(query + 'WHERE r.guild_id = ? AND r.companion_activation_pending = 0 AND COALESCE(r.last_checked_ms, 0) <= ? AND r.lease_until_ms <= ?').bind(onlyGuild, now - manualCooldownMs, now)
    : env.DB.prepare(query + 'WHERE r.enabled = 1 AND r.companion_activation_pending = 0 AND r.next_check_ms <= ? AND r.lease_until_ms <= ? ORDER BY r.next_check_ms, r.guild_id LIMIT ?').bind(scheduledTime, now, hubLimit)
  ).all<RefreshRow & HubRow>();

  const checkServerPermission = createServerPermissionCheck(env, fetcher);
  for (const row of rows.results) {
    if (await checkServerPermission(row.guild_id) !== 'ready') {
      if (!onlyGuild) await env.DB.prepare('UPDATE creator_hub_refresh SET next_check_ms=? WHERE guild_id=? AND enabled=1 AND next_check_ms=? AND lease_until_ms<=?')
        .bind(now + 15 * 60_000, row.guild_id, row.next_check_ms, now).run();
      continue;
    }
    if (outbound >= outboundLimit) break;
    report.examined++;
    if (!onlyGuild && row.last_checked_ms !== null && row.last_success_ms === row.last_checked_ms && row.last_checked_ms >= scheduledTime - manualCooldownMs) {
      await env.DB.prepare('UPDATE creator_hub_refresh SET next_check_ms = ? WHERE guild_id = ? AND enabled = 1 AND next_check_ms <= ? AND lease_until_ms <= ? AND last_checked_ms = ?')
        .bind(nextDailyRun(scheduledTime) + (row.cadence_days - 1) * dayMs, row.guild_id, scheduledTime, clock(), row.last_checked_ms).run();
      continue;
    }
    const lease = crypto.randomUUID();
    const leaseUntil = clock() + leaseMs;
    const take = await env.DB.prepare(
      'UPDATE creator_hub_refresh SET lease_id = ?, lease_until_ms = ? WHERE guild_id = ? AND ' +
      (onlyGuild ? 'COALESCE(last_checked_ms, 0) <= ? ' : 'enabled = 1 AND next_check_ms <= ? ') + 'AND companion_activation_pending = 0 AND lease_until_ms <= ? ' +
      'AND EXISTS (SELECT 1 FROM creator_hubs WHERE guild_id = ? AND version = ?)',
    ).bind(lease, leaseUntil, row.guild_id, onlyGuild ? now - manualCooldownMs : scheduledTime, clock(), row.guild_id, row.version).run();
    if (take.meta.changes !== 1) continue;
    let status: Status = 'source_unavailable';
    let refreshSucceeded = false;
    const cache = readFeedCache(row.cache_json);
    const nextCache = new Map<string, FeedCacheEntry>();
    let inspectedSources = false;
    let patch: PublicationRow & { publicationId: string; payload: Record<string, unknown> } | null = null;
    try {
      const hub = validateCreatorHub(JSON.parse(row.hub_json));
      const accounts = hub.sections.filter(hasCreatorRefreshSource).length;
      inspectedSources = true;
      if (!accounts) status = 'no_sources';
      else {
        let failures = 0;
        const sections: CreatorSection[] = [];
        const previous = new Map(cache.map(entry => [entry.sourceUrl, entry]));
        const photoQueue = new Set(hub.sections.filter(section => section.refreshPublicAvatar)
          .map(section => section.profileUrl)
          .sort((a, b) => (previous.get(a)?.checkedAt ?? 0) - (previous.get(b)?.checkedAt ?? 0))
          .slice(0, 8));
        for (const section of hub.sections) {
          if (section.mode !== 'automatic') {
            if (!section.refreshPublicAvatar) { sections.push(section); continue; }
            const old = previous.get(section.profileUrl);
            if (!photoQueue.has(section.profileUrl) || outbound >= outboundLimit) {
              nextCache.set(section.profileUrl, { sourceUrl: section.profileUrl, resolvedAt: 0, status: 'deferred',
                checkedAt: old?.checkedAt ?? null, successAt: old?.successAt ?? null });
              sections.push(section);
              continue;
            }
            const source = parseCreatorFeedSource(section.profileUrl);
            const avatarUrl = source
              ? await refreshPublicCreatorAvatar(env, row.guild_id, source, resolveWorkerAppOrigin('https://intendant.itschase.workers.dev', env), boundedFetch)
              : null;
            if (!avatarUrl) failures++;
            nextCache.set(section.profileUrl, { sourceUrl: section.profileUrl, resolvedAt: 0, status: avatarUrl ? 'current' : 'unavailable',
              checkedAt: now, successAt: avatarUrl ? now : old?.successAt ?? null });
            sections.push(avatarUrl ? { ...section, avatarUrl } : section);
            continue;
          }
          const refreshed = await refreshSection(section, boundedFetch, cache, nextCache, now, env, () => outboundLimit - outbound, row.guild_id, Boolean(onlyGuild));
          if (!refreshed) failures++;
          sections.push(refreshed ?? section);
        }
        const next = validateCreatorHub({ ...hub, sections });
        const payload = renderHub(next, Boolean(row.companion_publication_id));
        if (!payload) throw new Error('Creator Hub rendered beyond Discord limits');
        refreshSucceeded = failures === 0;
        const changed = JSON.stringify(hub) !== JSON.stringify(next);
        let version = row.version;
        const samePublicationVersion = row.publication_version === row.version;
        if (changed) {
          const saved = await env.DB.batch([
            env.DB.prepare('UPDATE creator_hubs SET hub_json = ?, version = version + 1, updated_at = ? WHERE guild_id = ? AND version = ? ' +
              'AND EXISTS (SELECT 1 FROM creator_hub_refresh WHERE guild_id = ? AND (enabled = 1 OR ? = 1) AND lease_id = ?)')
              .bind(JSON.stringify(next), new Date(now).toISOString(), row.guild_id, row.version, row.guild_id, Number(Boolean(onlyGuild)), lease),
            env.DB.prepare('UPDATE creator_hub_refresh SET publication_version = ? WHERE guild_id = ? AND lease_id = ? AND publication_version = ? AND changes() = 1')
              .bind(row.version + 1, row.guild_id, lease, row.version),
          ]);
          if (saved[0].meta.changes !== 1) { status = 'republish_required'; continue; }
          version++;
        }
        status = failures ? 'source_unavailable' : changed ? 'updated' : 'unchanged';
        if (row.publication_id && samePublicationVersion && failures < accounts) {
          const receipt = await env.DB.prepare(
            "SELECT p.channel_id, p.discord_message_id, p.payload_snapshot_json FROM embed_publications p JOIN creator_hub_refresh r ON r.publication_id = p.id AND r.guild_id = p.guild_id " +
            "JOIN creator_hubs h ON h.guild_id = p.guild_id WHERE p.guild_id = ? AND p.id = ? AND p.status IN ('sent', 'edited') AND p.sender_mode = 'bot' AND p.message_mode = 'components_v2' " +
            'AND p.is_test = 0 AND p.thread_id IS NULL AND r.lease_id = ? AND (r.enabled = 1 OR ? = 1) AND r.lease_until_ms > ? AND h.version = ? AND r.publication_version = ?',
          ).bind(row.guild_id, row.publication_id, lease, Number(Boolean(onlyGuild)), clock(), version, version).first<PublicationRow>();
          if (!receipt || receipt.payload_snapshot_json !== row.publication_snapshot || !isValidSnowflake(receipt.channel_id) || !isValidSnowflake(receipt.discord_message_id)) {
            status = 'republish_required';
          } else {
            if (row.companion_publication_id) {
              const companion = await updateCompanion(env, row.guild_id, lease, receipt.channel_id, next, boundedFetch, clock());
              if (companion.edited) report.edited++;
              if (!companion.ok) { status = 'delivery_failed'; continue; }
            }
            if (!publicationMatches(receipt, payload)) {
              const outcome = await editDiscordBotMessage(env, {
                targetChannelOrThreadId: receipt.channel_id, messageId: receipt.discord_message_id, payload, allowedRoleIds: [],
              }, boundedFetch);
              if (outcome.ok && outcome.messageId === receipt.discord_message_id) {
                patch = { ...receipt, publicationId: row.publication_id, payload };
                report.edited++;
                if (!failures) status = 'updated';
              } else status = 'delivery_failed';
            }
          }
        } else if (row.publication_id && !samePublicationVersion) status = 'republish_required';
      }
    } catch {
      report.failed++;
    } finally {
      const statements = [env.DB.prepare(
        'UPDATE creator_hub_refresh SET next_check_ms = ?, last_checked_ms = ?, last_success_ms = CASE WHEN ? THEN ? ELSE last_success_ms END, ' +
        'enabled = CASE WHEN ? AND EXISTS(SELECT 1 FROM creator_hubs WHERE guild_id = ? AND version = ?) THEN 0 ELSE enabled END, ' +
        'status = ?, cache_json = ?, publication_snapshot = COALESCE(?, publication_snapshot), lease_id = NULL, lease_until_ms = 0 WHERE guild_id = ? AND lease_id = ?',
      ).bind(onlyGuild ? row.next_check_ms : nextDailyRun(scheduledTime) + (row.cadence_days - 1) * dayMs, now, Number(refreshSucceeded), now, Number(status === 'no_sources'), row.guild_id, row.version, status, JSON.stringify(inspectedSources ? [...nextCache.values()] : cache), patch ? snapshot(patch.payload) : null, row.guild_id, lease)];
      if (patch) statements.unshift(env.DB.prepare(
        "UPDATE embed_publications SET status = 'edited', payload_snapshot_json = ?, updated_at = ? WHERE guild_id = ? AND id = ? AND discord_message_id = ? " +
        "AND status IN ('sent', 'edited') AND payload_snapshot_json = ? AND EXISTS (SELECT 1 FROM creator_hub_refresh WHERE guild_id = ? AND lease_id = ? AND publication_id = ?)",
      ).bind(snapshot(patch.payload), new Date(now).toISOString(), row.guild_id, patch.publicationId, patch.discord_message_id,
        patch.payload_snapshot_json, row.guild_id, lease, patch.publicationId));
      await env.DB.batch(statements);
      report.checked++;
    }
  }
  return report;
}
