import { createCreatorHubCompanionDraft, createCreatorHubDraft, validateCreatorHub } from '../../shared/creator-hub';
import { validateAndRenderEmbedDraft } from '../../shared/embed-validation';
import type { EmbedMessageDraft } from '../../shared/types';
import type { DiscordPartialGuild, Env } from '../types';
import { deletePublishedDiscordMessage, publishTemplateRevisionToDiscord } from './publisher';
import type { FetchLike } from './discord-api';
import { isConfiguredValue, isValidSnowflake } from './http';

const leaseMs = 90_000;
const discordApi = 'https://discord.com/api/v10';
type Actor = { viewerGuild: DiscordPartialGuild; actorUserId: string; actorLabel: string };
type Failure = { ok: false; status: number; code: string; error: string };
type Outcome = { ok: true; retired: boolean; cleanupPending: boolean; restored?: true } | Failure;
type Send = Actor & { guildId: string; channelId: string; appOrigin: string; fetcher: FetchLike };
interface Target { id: string; channel_id: string; discord_message_id: string; status: string }
type PinState = 'pinned' | 'unpinned';
interface VerifiedPost { target: Target; snapshot: string; pin: PinState }
interface Binding {
  publication_id: string | null;
  companion_publication_id: string | null;
  retiring_publication_id: string | null;
  retiring_companion_publication_id: string | null;
}
const conflict = (error: string): Failure => ({ ok: false, status: 409, code: 'CREATOR_PUBLICATION_CONFLICT', error });
const messagePath = (target: Target) => discordApi + '/channels/' + target.channel_id + '/messages/' + target.discord_message_id;
const validTarget = (target: Target | null): target is Target =>
  !!target && isValidSnowflake(target.channel_id) && isValidSnowflake(target.discord_message_id);

async function getMessage(env: Env, target: Target, fetcher: FetchLike): Promise<'missing' | PinState | 'unverified'> {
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

async function readTarget(db: D1Database, guildId: string, id: string | null) {
  if (!id) return null;
  return db.prepare(
    "SELECT id,channel_id,discord_message_id,status FROM embed_publications WHERE guild_id = ? AND id = ? " +
    "AND status IN ('sent','edited','deleted') AND message_mode = 'components_v2' AND sender_mode = 'bot' AND is_test = 0 AND thread_id IS NULL",
  ).bind(guildId, id).first<Target>();
}

async function retireTarget(env: Env, guildId: string, previous: Target, replacement: Target, newState: PinState, actor: Actor, fetcher: FetchLike) {
  if (previous.status === 'deleted') return true;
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
  return deleted.ok;
}

async function retirePrevious(env: Env, guildId: string, lease: string, actor: Actor, fetcher: FetchLike, verifiedNew?: VerifiedPost, verifiedCompanion?: VerifiedPost | null): Promise<'retired' | 'restored' | false> {
  try {
    const binding = await env.DB.prepare(
      'SELECT publication_id, retiring_publication_id, companion_publication_id, retiring_companion_publication_id FROM creator_hub_refresh WHERE guild_id = ? AND lease_id = ? AND lease_until_ms > ?',
    ).bind(guildId, lease, Date.now()).first<Binding>();
    if (!binding?.publication_id || (!binding.retiring_publication_id && !binding.retiring_companion_publication_id)) return false;
    const [replacement, previous, newCompanion, oldCompanion] = await Promise.all([
      verifiedNew?.target.id === binding.publication_id ? verifiedNew.target : readTarget(env.DB, guildId, binding.publication_id),
      readTarget(env.DB, guildId, binding.retiring_publication_id),
      verifiedCompanion?.target.id === binding.companion_publication_id ? verifiedCompanion.target : readTarget(env.DB, guildId, binding.companion_publication_id),
      readTarget(env.DB, guildId, binding.retiring_companion_publication_id),
    ]);
    if (!validTarget(replacement) || (binding.retiring_publication_id && !validTarget(previous)) ||
        (binding.companion_publication_id && (!validTarget(newCompanion) || newCompanion.channel_id !== replacement.channel_id)) ||
        (binding.retiring_companion_publication_id && !validTarget(oldCompanion))) return false;
    const allPosts = [replacement, previous, newCompanion, oldCompanion].filter(validTarget);
    if (new Set(allPosts.map(post => post.discord_message_id)).size !== allPosts.length) return false;
    const newState = replacement.status === 'deleted' ? 'missing'
      : verifiedNew?.target.id === replacement.id ? verifiedNew.pin : await getMessage(env, replacement, fetcher);
    // If the new single post was removed while cleanup was pending, keep and relink the original.
    if (newState === 'missing' && previous && previous.status !== 'deleted' && !newCompanion && !oldCompanion) {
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
    let companionState = newState;
    if (newCompanion) {
      if (newCompanion.status === 'deleted') return false;
      const state = verifiedCompanion?.target.id === newCompanion.id ? verifiedCompanion.pin : await getMessage(env, newCompanion, fetcher);
      if (state !== 'pinned' && state !== 'unpinned') return false;
      companionState = state;
    }
    if (oldCompanion && !(await retireTarget(env, guildId, oldCompanion, newCompanion ?? replacement, companionState, actor, fetcher))) return false;
    if (previous && !(await retireTarget(env, guildId, previous, replacement, newState, actor, fetcher))) return false;
    const cleared = await env.DB.prepare(
      'UPDATE creator_hub_refresh SET retiring_publication_id = NULL, retiring_companion_publication_id = NULL WHERE guild_id = ? AND lease_id = ? ' +
      'AND publication_id = ? AND companion_publication_id IS ? AND retiring_publication_id IS ? AND retiring_companion_publication_id IS ?',
    ).bind(guildId, lease, replacement.id, binding.companion_publication_id, binding.retiring_publication_id, binding.retiring_companion_publication_id).run();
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
    'UPDATE creator_hub_refresh SET lease_id = ?, lease_until_ms = ? WHERE guild_id = ? AND (retiring_publication_id IS NOT NULL OR retiring_companion_publication_id IS NOT NULL) AND lease_until_ms <= ?',
  ).bind(lease, now + leaseMs, guildId, now).run();
  if (take.meta.changes !== 1) return conflict('No previous messages are ready for removal. Reload this Hub before retrying.');
  try {
    const retired = await retirePrevious(env, guildId, lease, actor, fetcher);
    return { ok: true, retired: retired === 'retired', cleanupPending: !retired, ...(retired === 'restored' && { restored: true }) };
  } finally { await release(env.DB, guildId, lease); }
}

async function sendDraft(env: Env, params: Send, draft: EmbedMessageDraft, key: string, distinctFrom: Array<Target | null>): Promise<({ ok: true } & VerifiedPost) | Failure> {
  const { guildId, channelId, appOrigin, fetcher, viewerGuild, actorUserId, actorLabel } = params;
  const rendered = validateAndRenderEmbedDraft({ messageMode: 'components_v2', draft, variables: {}, senderMode: 'bot' });
  if (!rendered.valid) return { ok: false, status: 400, code: 'INVALID_CREATOR_HUB', error: 'Save a Hub with a valid Discord preview first.' };
  const outcome = await publishTemplateRevisionToDiscord({
    env, fetcher, appOrigin, guildId, channelId, guildName: viewerGuild.name, viewerGuild,
    actorUserId, actorLabel, senderMode: 'bot', compose: { messageMode: 'components_v2', payload: draft, key },
  });
  if (!outcome.ok) return outcome;
  const publication = outcome.publication;
  if (publication.channelId !== channelId || !publication.discordMessageId || !isValidSnowflake(publication.discordMessageId) ||
      distinctFrom.some(item => item?.discord_message_id === publication.discordMessageId || item?.id === publication.id)) {
    return conflict('Discord did not confirm a distinct new message. The previous message was kept.');
  }
  const stored = await env.DB.prepare(
    "SELECT payload_snapshot_json FROM embed_publications WHERE guild_id = ? AND id = ? AND actor_user_id = ? AND channel_id = ? AND discord_message_id = ? " +
    "AND status = 'sent' AND message_mode = 'components_v2' AND sender_mode = 'bot' AND is_test = 0 AND thread_id IS NULL",
  ).bind(guildId, publication.id, actorUserId, channelId, publication.discordMessageId).first<{ payload_snapshot_json: string }>();
  if (!stored || JSON.stringify(JSON.parse(stored.payload_snapshot_json).discordPayload) !== JSON.stringify(rendered.discordPayload)) {
    return conflict('The posted message could not be verified and linked. The previous message was kept.');
  }
  const target: Target = { id: publication.id, channel_id: channelId, discord_message_id: publication.discordMessageId, status: 'sent' };
  const pin = await getMessage(env, target, fetcher).catch(() => 'unverified' as const);
  if (pin !== 'pinned' && pin !== 'unpinned') return conflict('Could not confirm the new Discord message. The previous message was kept.');
  return { ok: true, target, snapshot: stored.payload_snapshot_json, pin };
}

export async function publishCreatorHubCompanion(env: Env, params: Omit<Send, 'channelId'> & {
  version: number; expectedPublicationId: string;
}): Promise<{ ok: true } | Failure> {
  const { guildId, expectedPublicationId, version } = params;
  const db = env.DB, now = Date.now(), lease = crypto.randomUUID();
  const take = await db.prepare(
    'UPDATE creator_hub_refresh SET lease_id = ?, lease_until_ms = ? WHERE guild_id = ? AND publication_id = ? ' +
    'AND retiring_publication_id IS NULL AND retiring_companion_publication_id IS NULL AND lease_until_ms <= ? ' +
    'AND EXISTS (SELECT 1 FROM creator_hubs WHERE guild_id = ? AND version = ?)',
  ).bind(lease, now + leaseMs, guildId, expectedPublicationId, now, guildId, version).run();
  if (take.meta.changes !== 1) return conflict('The Hub or linked message changed. Reload before posting its companion.');
  try {
    const state = await db.prepare(
      'SELECT r.companion_publication_id, h.hub_json FROM creator_hub_refresh r JOIN creator_hubs h ON h.guild_id = r.guild_id WHERE r.guild_id = ? AND r.lease_id = ?',
    ).bind(guildId, lease).first<{ companion_publication_id: string | null; hub_json: string }>();
    if (!state) return conflict('The Hub changed. Reload before posting its companion.');
    const draft = createCreatorHubCompanionDraft(validateCreatorHub(JSON.parse(state.hub_json)));
    if (!draft) return conflict('There are no companion profiles to post.');
    if (state.companion_publication_id) return { ok: true };
    const main = await readTarget(db, guildId, expectedPublicationId);
    if (!validTarget(main) || main.status === 'deleted') return conflict('The primary Discord message could not be verified.');
    const primaryState = await getMessage(env, main, params.fetcher).catch(() => 'unverified' as const);
    if (primaryState !== 'pinned' && primaryState !== 'unpinned') return conflict('The primary Discord message could not be verified.');
    const companion = await sendDraft(env, { ...params, channelId: main.channel_id }, draft,
      'creator_hub_extra_v' + version + '_' + expectedPublicationId, [main]);
    if (!companion.ok) return companion;
    const linked = await db.prepare(
      'UPDATE creator_hub_refresh SET companion_publication_id = ?, companion_publication_snapshot = ?, companion_activation_pending = 1, status = ? ' +
      'WHERE guild_id = ? AND lease_id = ? AND lease_until_ms > ? AND publication_id = ? AND companion_publication_id IS NULL',
    ).bind(companion.target.id, companion.snapshot, 'republish_required', guildId, lease, Date.now(), expectedPublicationId).run();
    return linked.meta.changes === 1 ? { ok: true } : conflict('The second message posted but could not be linked. The original message was kept.');
  } finally { await release(db, guildId, lease); }
}

export async function publishCreatorHubMessage(env: Env, params: Send & {
  version: number; expectedPublicationId: string | null;
}): Promise<Outcome> {
  const { guildId, channelId, version, expectedPublicationId, fetcher } = params;
  const now = Date.now(), lease = crypto.randomUUID();
  const db = env.DB;
  const take = await db.prepare(
    "INSERT INTO creator_hub_refresh (guild_id,enabled,next_check_ms,status,lease_id,lease_until_ms) SELECT guild_id,0,?,'pending',?,? " +
    'FROM creator_hubs WHERE guild_id = ? AND version = ? AND ? IS NULL ' +
    'ON CONFLICT(guild_id) DO NOTHING',
  ).bind(now, lease, now + leaseMs, guildId, version, expectedPublicationId).run();
  if (take.meta.changes !== 1) {
    const claim = await db.prepare(
      'UPDATE creator_hub_refresh SET lease_id = ?, lease_until_ms = ? WHERE guild_id = ? AND publication_id IS ? ' +
      'AND retiring_publication_id IS NULL AND retiring_companion_publication_id IS NULL AND lease_until_ms <= ? ' +
      'AND EXISTS (SELECT 1 FROM creator_hubs WHERE guild_id = ? AND version = ?)',
    ).bind(lease, now + leaseMs, guildId, expectedPublicationId, now, guildId, version).run();
    if (claim.meta.changes !== 1) return conflict('The Hub or its linked message changed, or prior removal is pending. Reload before publishing.');
  }
  try {
    const state = await db.prepare(
      'SELECT h.hub_json, r.companion_publication_id FROM creator_hubs h JOIN creator_hub_refresh r ON r.guild_id = h.guild_id ' +
      'WHERE h.guild_id = ? AND h.version = ? AND r.lease_id = ?',
    ).bind(guildId, version, lease).first<{ hub_json: string; companion_publication_id: string | null }>();
    if (!state) return conflict('The Hub changed. Reload before publishing.');
    const hub = validateCreatorHub(JSON.parse(state.hub_json));
    const companionDraft = createCreatorHubCompanionDraft(hub);
    const draft = createCreatorHubDraft(hub, !!companionDraft);
    const [old, oldCompanion] = await Promise.all([
      readTarget(db, guildId, expectedPublicationId), readTarget(db, guildId, state.companion_publication_id),
    ]);
    if ((expectedPublicationId && !validTarget(old)) ||
        (state.companion_publication_id && (!validTarget(oldCompanion) || old?.channel_id !== oldCompanion.channel_id))) {
      return conflict('Could not verify the previous linked messages. Reload this Hub before publishing.');
    }

    const key = 'creator_hub_v' + version + '_' + channelId + '_' + (expectedPublicationId ?? 'first');
    const main = await sendDraft(env, params, draft, key, [old, oldCompanion]);
    if (!main.ok) return main;
    const companion = companionDraft ? await sendDraft(env, params, companionDraft, key + '_companion', [main.target, old, oldCompanion]) : null;
    if (companion && !companion.ok) {
      return { ...companion, error: 'The new primary post exists, but the second message did not confirm. The previous Hub was not removed. ' + companion.error };
    }
    const retireId = old?.status !== 'deleted' ? old?.id ?? null : null;
    const retireCompanionId = oldCompanion?.status !== 'deleted' ? oldCompanion?.id ?? null : null;
    const linked = await db.prepare(
      'UPDATE creator_hub_refresh SET publication_id = ?, publication_version = ?, publication_snapshot = ?, companion_publication_id = ?, ' +
      'companion_publication_snapshot = ?, companion_activation_pending = 0, retiring_publication_id = ?, retiring_companion_publication_id = ?, lease_until_ms = ? ' +
      'WHERE guild_id = ? AND lease_id = ? AND lease_until_ms > ? AND publication_id IS ? AND companion_publication_id IS ? ' +
      'AND retiring_publication_id IS NULL AND retiring_companion_publication_id IS NULL ' +
      'AND EXISTS (SELECT 1 FROM creator_hubs WHERE guild_id = ? AND version = ?)',
    ).bind(main.target.id, version, main.snapshot, companion?.target.id ?? null, companion?.snapshot ?? null, retireId, retireCompanionId,
      Date.now() + leaseMs, guildId, lease, Date.now(), expectedPublicationId, state.companion_publication_id, guildId, version).run();
    if (linked.meta.changes !== 1) return conflict('The posted messages could not be linked. The previous Hub was kept.');
    const pending = !!(retireId || retireCompanionId);
    const retired = pending ? await retirePrevious(env, guildId, lease, params, fetcher, main, companion) : false;
    return { ok: true, retired: retired === 'retired', cleanupPending: pending && !retired };
  } finally { await release(db, guildId, lease); }
}
