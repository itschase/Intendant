import { createCreatorHubDraft, validateCreatorHub } from '../../shared/creator-hub';
import { validateAndRenderEmbedDraft } from '../../shared/embed-validation';
import type { DiscordPartialGuild, Env } from '../types';
import { deletePublishedDiscordMessage, publishTemplateRevisionToDiscord } from './publisher';
import type { FetchLike } from './discord-api';
import { isConfiguredValue, isValidSnowflake } from './http';

const leaseMs = 90_000;
const discordApi = 'https://discord.com/api/v10';
type Actor = { viewerGuild: DiscordPartialGuild; actorUserId: string; actorLabel: string };
type Outcome =
  | { ok: true; retired: boolean; cleanupPending: boolean; restored?: true }
  | { ok: false; status: number; code: string; error: string };
interface Target { id: string; channel_id: string; discord_message_id: string; status: string }

const conflict = (error: string): Outcome => ({ ok: false, status: 409, code: 'CREATOR_PUBLICATION_CONFLICT', error });
const messagePath = (target: Target) => discordApi + '/channels/' + target.channel_id + '/messages/' + target.discord_message_id;
const validTarget = (target: Target | null): target is Target =>
  !!target && isValidSnowflake(target.channel_id) && isValidSnowflake(target.discord_message_id);

async function getMessage(env: Env, target: Target, fetcher: FetchLike): Promise<'missing' | 'pinned' | 'unpinned' | 'unverified'> {
  if (!isConfiguredValue(env.DISCORD_BOT_TOKEN) || !isConfiguredValue(env.DISCORD_CLIENT_ID)) return 'unverified';
  const response = await fetcher(messagePath(target), {
    method: 'GET', headers: { Authorization: 'Bot ' + env.DISCORD_BOT_TOKEN }, signal: AbortSignal.timeout(4000),
  });
  if (response.status !== 200 && response.status !== 404) return 'unverified';
  const body = await response.json<{ code?: number; id?: string; channel_id?: string; author?: { id?: string }; pinned?: boolean }>().catch(() => null);
  if (response.status === 404 && body?.code === 10008) return 'missing';
  if (response.status !== 200 || !body || body.id !== target.discord_message_id || body.channel_id !== target.channel_id ||
      body.author?.id !== env.DISCORD_CLIENT_ID || typeof body.pinned !== 'boolean') return 'unverified';
  return body.pinned ? 'pinned' : 'unpinned';
}

async function readTarget(db: D1Database, guildId: string, id: string) {
  return db.prepare(
    "SELECT id,channel_id,discord_message_id,status FROM embed_publications WHERE guild_id = ? AND id = ? " +
    "AND status IN ('sent','edited','deleted') AND message_mode = 'components_v2' AND sender_mode = 'bot' AND is_test = 0 AND thread_id IS NULL",
  ).bind(guildId, id).first<Target>();
}

async function retirePrevious(env: Env, guildId: string, lease: string, actor: Actor, fetcher: FetchLike, verifiedNewState?: 'pinned' | 'unpinned'): Promise<'retired' | 'restored' | false> {
  try {
    const binding = await env.DB.prepare(
      'SELECT publication_id, retiring_publication_id FROM creator_hub_refresh WHERE guild_id = ? AND lease_id = ? AND lease_until_ms > ?',
    ).bind(guildId, lease, Date.now()).first<{ publication_id: string; retiring_publication_id: string }>();
    if (!binding?.publication_id || !binding.retiring_publication_id || binding.publication_id === binding.retiring_publication_id) return false;
    const [replacement, previous] = await Promise.all([
      readTarget(env.DB, guildId, binding.publication_id), readTarget(env.DB, guildId, binding.retiring_publication_id),
    ]);
    if (!validTarget(replacement) || !validTarget(previous) ||
        replacement.discord_message_id === previous.discord_message_id) return false;
    const newState = replacement.status === 'deleted' ? 'missing' : verifiedNewState ?? await getMessage(env, replacement, fetcher);
    // If the new post was removed externally while cleanup was pending, keep and relink the original.
    if (newState === 'missing' && previous.status !== 'deleted') {
      const oldState = await getMessage(env, previous, fetcher);
      if (oldState !== 'pinned' && oldState !== 'unpinned') return false;
      const restored = await env.DB.prepare(
        "UPDATE creator_hub_refresh SET publication_id = ?, publication_version = NULL, status = 'republish_required', retiring_publication_id = NULL, " +
        "publication_snapshot = (SELECT payload_snapshot_json FROM embed_publications WHERE guild_id = ? AND id = ? AND status IN ('sent','edited')) " +
        "WHERE guild_id = ? AND lease_id = ? AND publication_id = ? AND retiring_publication_id = ?",
      ).bind(previous.id, guildId, previous.id, guildId, lease, replacement.id, previous.id).run();
      return restored.meta.changes === 1 && 'restored';
    }
    if (newState !== 'pinned' && newState !== 'unpinned') return false;
    if (previous.status !== 'deleted') {
      const oldState = await getMessage(env, previous, fetcher);
      if (oldState === 'unverified') return false;
      if (oldState === 'pinned' && newState !== 'pinned') {
        const pin = await fetcher(discordApi + '/channels/' + replacement.channel_id + '/messages/pins/' + replacement.discord_message_id, {
          method: 'PUT', headers: { Authorization: 'Bot ' + env.DISCORD_BOT_TOKEN }, signal: AbortSignal.timeout(4000),
        });
        if (pin.status !== 204) return false;
      }
      const deleted = await deletePublishedDiscordMessage({ env, guildId, fetcher, publicationId: previous.id,
        actorUserId: actor.actorUserId, actorLabel: actor.actorLabel });
      if (!deleted.ok) return false;
    }
    const cleared = await env.DB.prepare(
      'UPDATE creator_hub_refresh SET retiring_publication_id = NULL WHERE guild_id = ? AND lease_id = ? AND publication_id = ? AND retiring_publication_id = ?',
    ).bind(guildId, lease, replacement.id, previous.id).run();
    return cleared.meta.changes === 1 && 'retired';
  } catch { return false; }
}

async function release(db: D1Database, guildId: string, lease: string) {
  await db.prepare('UPDATE creator_hub_refresh SET lease_id = NULL, lease_until_ms = 0 WHERE guild_id = ? AND lease_id = ?')
    .bind(guildId, lease).run();
}

export async function retryCreatorHubRetirement(env: Env, guildId: string, actor: Actor, fetcher: FetchLike): Promise<Outcome> {
  const lease = crypto.randomUUID();
  const now = Date.now();
  const take = await env.DB.prepare(
    'UPDATE creator_hub_refresh SET lease_id = ?, lease_until_ms = ? WHERE guild_id = ? AND retiring_publication_id IS NOT NULL AND lease_until_ms <= ?',
  ).bind(lease, now + leaseMs, guildId, now).run();
  if (take.meta.changes !== 1) return conflict('No previous message is ready for removal. Reload this Hub before retrying.');
  try {
    const retired = await retirePrevious(env, guildId, lease, actor, fetcher);
    return { ok: true, retired: retired === 'retired', cleanupPending: !retired, ...(retired === 'restored' && { restored: true }) };
  } finally { await release(env.DB, guildId, lease); }
}

export async function publishCreatorHubMessage(env: Env, params: Actor & {
  guildId: string; channelId: string; version: number; expectedPublicationId: string | null; appOrigin: string;
  fetcher: FetchLike;
}): Promise<Outcome> {
  const { guildId, channelId, version, expectedPublicationId, appOrigin, fetcher } = params;
  const now = Date.now(), lease = crypto.randomUUID();
  const db = env.DB;
  // The same lease as Hub refresh and in-place edits serializes two publishers and blocks saves during delivery.
  const take = await db.prepare(
    "INSERT INTO creator_hub_refresh (guild_id,enabled,next_check_ms,status,lease_id,lease_until_ms) SELECT guild_id,0,?,'pending',?,? " +
    'FROM creator_hubs WHERE guild_id = ? AND version = ? AND ? IS NULL ' +
    'ON CONFLICT(guild_id) DO NOTHING',
  ).bind(now, lease, now + leaseMs, guildId, version, expectedPublicationId).run();
  if (take.meta.changes !== 1) {
    const claim = await db.prepare(
      'UPDATE creator_hub_refresh SET lease_id = ?, lease_until_ms = ? WHERE guild_id = ? AND publication_id IS ? AND retiring_publication_id IS NULL AND lease_until_ms <= ? ' +
      'AND EXISTS (SELECT 1 FROM creator_hubs WHERE guild_id = ? AND version = ?)',
    ).bind(lease, now + leaseMs, guildId, expectedPublicationId, now, guildId, version).run();
    if (claim.meta.changes !== 1) return conflict('The Hub or its linked message changed, or prior removal is pending. Reload before publishing.');
  }

  try {
    const hub = await db.prepare('SELECT hub_json FROM creator_hubs WHERE guild_id = ? AND version = ?')
      .bind(guildId, version).first<{ hub_json: string }>();
    if (!hub) return conflict('The Hub changed. Reload before publishing.');
    const draft = createCreatorHubDraft(validateCreatorHub(JSON.parse(hub.hub_json)));
    const rendered = validateAndRenderEmbedDraft({ messageMode: 'components_v2', draft, variables: {}, senderMode: 'bot' });
    if (!rendered.valid) return { ok: false, status: 400, code: 'INVALID_CREATOR_HUB', error: 'Save a Hub with a valid Discord preview first.' };

    const old = expectedPublicationId ? await readTarget(db, guildId, expectedPublicationId) : null;
    if (expectedPublicationId && !validTarget(old)) return conflict('Could not verify the previous linked message. Update or reload this Hub before publishing.');

    const outcome = await publishTemplateRevisionToDiscord({
      env, fetcher, appOrigin, guildId, channelId, guildName: params.viewerGuild.name, viewerGuild: params.viewerGuild,
      actorUserId: params.actorUserId, actorLabel: params.actorLabel, senderMode: 'bot',
      compose: { messageMode: 'components_v2', payload: draft, key: 'creator_hub_v' + version + '_' + channelId + '_' + (expectedPublicationId ?? 'first') },
    });
    if (!outcome.ok) return outcome;
    const publication = outcome.publication;
    if (publication.channelId !== channelId || !publication.discordMessageId || !isValidSnowflake(publication.discordMessageId) ||
        publication.discordMessageId === old?.discord_message_id || publication.id === old?.id) {
      return conflict('Discord did not confirm a distinct replacement. The previous message was kept.');
    }
    const stored = await db.prepare(
      "SELECT payload_snapshot_json FROM embed_publications WHERE guild_id = ? AND id = ? AND actor_user_id = ? AND channel_id = ? AND discord_message_id = ? " +
      "AND status = 'sent' AND message_mode = 'components_v2' AND sender_mode = 'bot' AND is_test = 0 AND thread_id IS NULL",
    ).bind(guildId, publication.id, params.actorUserId, channelId, publication.discordMessageId).first<{ payload_snapshot_json: string }>();
    if (!stored || JSON.stringify(JSON.parse(stored.payload_snapshot_json).discordPayload) !== JSON.stringify(rendered.discordPayload)) {
      return conflict('The posted message could not be verified and linked. The previous message was kept.');
    }

    const newState = await getMessage(env, { id: publication.id, channel_id: channelId, discord_message_id: publication.discordMessageId, status: 'sent' }, fetcher).catch(() => 'unverified' as const);
    if (newState !== 'pinned' && newState !== 'unpinned') {
      return conflict('Could not confirm the new Discord message. The previous message was kept.');
    }
    const retireId = old?.status !== 'deleted' ? old?.id ?? null : null;
    const linked = await db.prepare(
      'UPDATE creator_hub_refresh SET publication_id = ?, publication_version = ?, publication_snapshot = ?, retiring_publication_id = ?, lease_until_ms = ? ' +
      'WHERE guild_id = ? AND lease_id = ? AND lease_until_ms > ? AND publication_id IS ? AND retiring_publication_id IS NULL ' +
      'AND EXISTS (SELECT 1 FROM creator_hubs WHERE guild_id = ? AND version = ?)',
    ).bind(publication.id, version, stored.payload_snapshot_json, retireId, Date.now() + leaseMs, guildId, lease, Date.now(), expectedPublicationId, guildId, version).run();
    if (linked.meta.changes !== 1) return conflict('The posted message could not be linked. The previous message was kept.');
    const retired = retireId ? await retirePrevious(env, guildId, lease, params, fetcher, newState) : false;
    return { ok: true, retired: retired === 'retired', cleanupPending: !!retireId && !retired };
  } finally { await release(db, guildId, lease); }
}
