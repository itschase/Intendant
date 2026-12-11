import { createServerPermissionCheck, serverPermissionResponse } from '../lib/server-permission-lock';
import { networkRoleHistoryLimit, networkRoleHistoryWindowMs, type NetworkRoleChange, type NetworkRoleHistory,
  type NetworkRoleHistoryStatus, type NetworkRoleMapping, type NetworkRolePreviewResult, type NetworkRoleSyncResult } from '../../shared/network-role-sync';
import { evaluateCommunityRoleChange } from '../lib/community-role-policy';
import { networkRoleRuleDraft } from '../lib/network-role-rule-drafts';
import { fetchDiscordGuildLiveContext, fetchDiscordGuildMemberById, type FetchLike } from '../lib/discord-api';
import { errorResponse, isConfiguredValue, isValidSnowflake, jsonResponse, verifyCsrfHeader, verifySameOrigin } from '../lib/http';
import type { DiscordGuild, Env } from '../types';
import { resolveAuthenticatedSession } from './auth';
import { authorizeGuildLive } from './guilds';

type Mapping = {
  id: string; source_guild_id: string; target_guild_id: string; source_role_id: string; target_role_id: string;
  source_owner_id: string; target_owner_id: string | null;
};

const active = `EXISTS (SELECT 1 FROM server_network_peers p WHERE p.owner_guild_id = network_role_mappings.owner_guild_id
  AND p.peer_guild_id = network_role_mappings.peer_guild_id AND p.state = 'active')`;

function parse(raw: unknown): NetworkRoleChange | null {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
  const body = raw as Record<string, unknown>;
  const snowflake = (id: unknown): id is string => typeof id === 'string' && isValidSnowflake(id);
  if (body.action === 'propose' && snowflake(body.ownerGuildId) && snowflake(body.peerGuildId)
    && snowflake(body.sourceRoleId) && snowflake(body.targetRoleId)) {
    return { action: body.action, ownerGuildId: body.ownerGuildId, peerGuildId: body.peerGuildId,
      sourceRoleId: body.sourceRoleId, targetRoleId: body.targetRoleId };
  }
  if (typeof body.mappingId !== 'string' || !/^[a-f0-9-]{36}$/.test(body.mappingId)) return null;
  if (body.action === 'approve' || body.action === 'remove') return { action: body.action, mappingId: body.mappingId };
  return (body.action === 'sync' || body.action === 'preview') && snowflake(body.memberId)
    ? { action: body.action, mappingId: body.mappingId, memberId: body.memberId } : null;
}

async function list(db: D1Database, guildId: string) {
  const rows = await db.prepare(`SELECT id, source_guild_id, target_guild_id, source_role_id, target_role_id, target_owner_id
    FROM network_role_mappings WHERE (source_guild_id = ?1 OR target_guild_id = ?1) AND ${active} LIMIT 200`).bind(guildId).all<Mapping>();
  const mappings: NetworkRoleMapping[] = rows.results.map((row) => ({
    id: row.id, sourceGuildId: row.source_guild_id, targetGuildId: row.target_guild_id,
    sourceRoleId: row.source_role_id, targetRoleId: row.target_role_id, approved: Boolean(row.target_owner_id),
  }));
  return jsonResponse({ mappings });
}


async function recentRoleChecks(db: D1Database, guildId: string, now: number): Promise<Response> {
  // Read only this destination's bounded recent window. Member and mapping IDs are never selected.
  const rows = await db.prepare(`SELECT started_ms, status FROM network_role_sync_attempts INDEXED BY idx_network_role_target_budget
    WHERE target_guild_id=? AND started_ms BETWEEN ? AND ? ORDER BY started_ms DESC LIMIT ?`)
    .bind(guildId, now - networkRoleHistoryWindowMs, now, networkRoleHistoryLimit)
    .all<{ started_ms: number; status: NetworkRoleHistoryStatus }>();
  return jsonResponse({ checkedAt: now, checks: rows.results.map(row => ({
    startedAt: row.started_ms, status: row.status,
  })) } satisfies NetworkRoleHistory);
}

type RoleChoice = { id: string; name: string };

async function roleChoices(env: Env, guildId: string, ownerId: string, fetcher: FetchLike): Promise<RoleChoice[] | null> {
  if (!isConfiguredValue(env.DISCORD_BOT_TOKEN)) return null;
  try {
    const response = await fetcher('https://discord.com/api/v10/guilds/' + guildId, {
      headers: { Authorization: 'Bot ' + env.DISCORD_BOT_TOKEN },
      redirect: 'manual', signal: AbortSignal.timeout(4000),
    });
    if (!response.ok) return null;
    const guild = await response.json() as DiscordGuild;
    if (guild.id !== guildId || guild.owner_id !== ownerId || !Array.isArray(guild.roles)) return null;
    return guild.roles.filter(role => role && typeof role.id === 'string' && isValidSnowflake(role.id)
      && role.id !== guildId && !role.managed && !Object.keys(role.tags ?? {}).length
      && typeof role.name === 'string' && role.name.length <= 100)
      .slice(0, 250).map(({id, name}) => ({id, name}));
  } catch { return null; }
}

async function connectionRoleChoices(request: Request, env: Env, guildId: string, actor: string, fetcher: FetchLike, editingRules: boolean) {
  const query = new URL(request.url).searchParams;
  const first = query.get('ownerGuildId');
  const second = query.get('peerGuildId');
  if (!first || !second || !isValidSnowflake(first) || !isValidSnowflake(second) || first === second || (guildId !== first && guildId !== second)) {
    return errorResponse(404, 'Active network connection not found.', 'NETWORK_LINK_UNAVAILABLE');
  }
  const activeLink = await env.DB.prepare("SELECT 1 FROM server_network_peers WHERE owner_guild_id = ? AND peer_guild_id = ? AND state = 'active'").bind(first, second).first();
  if (!activeLink) return errorResponse(404, 'Active network connection not found.', 'NETWORK_LINK_UNAVAILABLE');
  const targetGuildId = guildId === first ? second : first;
  const [source, target] = await Promise.all([
    roleChoices(env, guildId, actor, fetcher),
    roleChoices(env, targetGuildId, actor, fetcher),
  ]);
  if (!source) return errorResponse(503, 'Could not verify your server roles with Discord.', 'NETWORK_ROLES_UNAVAILABLE');
  if (editingRules) {
    if (!target) return errorResponse(403, 'Role drafts require current ownership of both servers.', 'NETWORK_RULE_OWNER_REQUIRED');
    return networkRoleRuleDraft(request, env.DB, guildId, { ownerGuildId: first, peerGuildId: second },
      new Map([[guildId, new Set(source.map(role => role.id))], [targetGuildId, new Set(target.map(role => role.id))]]));
  }
  return jsonResponse({ source, target });
}

async function inspectSync(env: Env, row: Mapping, guildId: string, userId: string, memberId: string, fetcher: FetchLike): Promise<NetworkRolePreviewResult> {
  try {
    const [sourceGuild, source, target, targetMember] = await Promise.all([
      fetcher('https://discord.com/api/v10/guilds/' + row.source_guild_id, {
        headers: { Authorization: 'Bot ' + env.DISCORD_BOT_TOKEN }, signal: AbortSignal.timeout(4000), redirect: 'manual',
      }).then(response => response.ok ? (response.json() as Promise<DiscordGuild>) : null).catch(() => null),
      fetchDiscordGuildMemberById(env, row.source_guild_id, memberId, fetcher),
      fetchDiscordGuildLiveContext(env, guildId, null, null, fetcher),
      fetchDiscordGuildMemberById(env, guildId, memberId, fetcher),
    ]);
    if (sourceGuild?.id !== row.source_guild_id || sourceGuild.owner_id !== row.source_owner_id
      || !sourceGuild.roles.some(role => role.id === row.source_role_id)
      || source?.user?.id !== memberId || source.user.bot || source.pending || !source.roles.includes(row.source_role_id)
      || target.status !== 'ok' || target.guild?.id !== guildId || target.guild.owner_id !== userId
      || target.botMember?.user?.id !== env.DISCORD_CLIENT_ID || targetMember?.user?.id !== memberId || targetMember.user.bot || targetMember.pending) {
      return 'rejected';
    }
    const decision = evaluateCommunityRoleChange({
      guild: target.guild, channels: target.channels, bot: target.botMember, member: targetMember, roleId: row.target_role_id,
      configuredRoleIds: new Set([row.target_role_id]), protectedRoleIds: new Set(), ownedRoleIds: new Set(), operation: 'add',
    });
    if (!decision.ok) return 'rejected';
    const stillApproved = await env.DB.prepare(`SELECT id FROM network_role_mappings WHERE id = ? AND target_guild_id = ?
      AND target_owner_id = ? AND ${active}`).bind(row.id, guildId, userId).first();
    return stillApproved ? decision.changeRequired ? 'would_add' : 'already_has_role' : 'rejected';
  } catch {
    return 'rejected';
  }
}

async function sync(env: Env, guildId: string, userId: string, input: Extract<NetworkRoleChange, { action: 'sync' | 'preview' }>, fetcher: FetchLike): Promise<Response> {
  const row = await env.DB.prepare(`SELECT * FROM network_role_mappings WHERE id = ? AND target_guild_id = ?
    AND target_owner_id = ? AND ${active}`).bind(input.mappingId, guildId, userId).first<Mapping>();
  if (!row) return errorResponse(409, 'This role mapping needs approval from both current owners.', 'MAPPING_NOT_READY');
  if (input.action === 'preview') {
    const bucket = Math.floor(Date.now() / 3_600_000);
    const limit = await env.DB.prepare(`INSERT INTO network_role_preview_limits(guild_id, hour, used) VALUES (?, ?, 1)
      ON CONFLICT(guild_id) DO UPDATE SET hour = excluded.hour,
        used = CASE WHEN network_role_preview_limits.hour = excluded.hour THEN network_role_preview_limits.used + 1 ELSE 1 END
      WHERE network_role_preview_limits.hour < excluded.hour
        OR (network_role_preview_limits.hour = excluded.hour AND network_role_preview_limits.used < 20)`).bind(guildId, bucket).run();
    if (limit.meta.changes !== 1) return errorResponse(429, 'This server reached its hourly role preview limit.', 'ROLE_PREVIEW_LIMIT');
  }
  const blocked = serverPermissionResponse(await createServerPermissionCheck(env, fetcher)(row.source_guild_id));
  if (blocked) return blocked;
  if (!isConfiguredValue(env.DISCORD_BOT_TOKEN)) return errorResponse(503, 'Discord connection unavailable.', 'DISCORD_NOT_CONFIGURED');
  if (input.action === 'preview') return jsonResponse({ outcome: await inspectSync(env, row, guildId, userId, input.memberId, fetcher) });

  // A claim precedes Discord reads and writes, so unsuccessful probes also count toward the cap.
  const now = Date.now();
  const id = crypto.randomUUID();
  const claim = await env.DB.prepare(`INSERT INTO network_role_sync_attempts(id, mapping_id, target_guild_id, member_id, started_ms, status)
    SELECT ?1, id, ?3, ?4, ?5, 'pending' FROM network_role_mappings WHERE id = ?2 AND target_guild_id = ?3 AND target_owner_id = ?6
    AND ${active} AND (SELECT count(*) FROM network_role_sync_attempts WHERE target_guild_id = ?3 AND started_ms >= ?7) < 20
    AND NOT EXISTS (SELECT 1 FROM network_role_sync_attempts WHERE mapping_id = ?2 AND member_id = ?4 AND (started_ms >= ?8 OR status IN ('pending', 'uncertain')))`)
    .bind(id, row.id, guildId, input.memberId, now, userId, now - 3600000, now - 120000).run();
  if (!claim.meta.changes) return jsonResponse({ outcome: 'limited' satisfies NetworkRoleSyncResult });

  let outcome: NetworkRoleSyncResult = 'rejected';
  try {
    const preview = await inspectSync(env, row, guildId, userId, input.memberId, fetcher);
    if (preview !== 'would_add') {
      outcome = preview;
      return jsonResponse({ outcome });
    }

    outcome = 'uncertain';
    const response = await fetcher(`https://discord.com/api/v10/guilds/${guildId}/members/${input.memberId}/roles/${row.target_role_id}`, {
      method: 'PUT', redirect: 'manual', signal: AbortSignal.timeout(4000),
      headers: { Authorization: 'Bot ' + env.DISCORD_BOT_TOKEN, 'X-Audit-Log-Reason': 'Intendant Network Role Sync' },
    });
    if (response.status === 204) outcome = 'applied';
    else if (response.status >= 400 && response.status < 500 && response.status !== 408) outcome = 'rejected';
    return jsonResponse({ outcome });
  } catch {
    return jsonResponse({ outcome });
  } finally {
    await env.DB.prepare('UPDATE network_role_sync_attempts SET status = ?, member_id = CASE WHEN ? THEN member_id ELSE NULL END WHERE id = ? AND target_guild_id = ?')
      .bind(outcome === 'already_has_role' ? 'applied' : outcome, Number(outcome === 'uncertain'), id, guildId).run();
    // The hourly budget is target-scoped and pruned on demand, never with a scheduled job.
    await env.DB.prepare(`DELETE FROM network_role_sync_attempts WHERE id IN (
      SELECT id FROM network_role_sync_attempts WHERE target_guild_id = ? AND started_ms < ?
      LIMIT 20)`).bind(guildId, now - networkRoleHistoryWindowMs).run();
  }
}

export async function handleNetworkRoleSync(request: Request, env: Env, guildId: string, fetcher: FetchLike = fetch): Promise<Response> {
  if (!isValidSnowflake(guildId)) return errorResponse(400, 'Invalid server ID.', 'INVALID_GUILD_ID');
  if (request.method !== 'GET' && request.method !== 'POST') return errorResponse(405, 'Method not allowed.', 'METHOD_NOT_ALLOWED');
  const auth = await resolveAuthenticatedSession(request, env);
  if (!auth) return errorResponse(401, 'Sign in to continue.', 'UNAUTHENTICATED');
  if (request.method === 'POST' && (!verifySameOrigin(request, env) || !(await verifyCsrfHeader(request, auth.session.csrf_token_hash)))) {
    return errorResponse(403, 'Refresh the dashboard and try again.', 'CSRF_INVALID');
  }
  const authority = await authorizeGuildLive(auth, env, guildId, fetcher);
  if (!authority.ok) return authority.response;
  if (authority.reason !== 'owner') return errorResponse(403, 'Only the server owner can manage role sync.', 'OWNER_REQUIRED');
  const view = new URL(request.url).searchParams.get('view');
  if (view === 'rule-draft') return connectionRoleChoices(request, env, guildId, auth.session.user_id, fetcher, true);
  if (request.method === 'GET') {
    if (view === 'roles') return connectionRoleChoices(request, env, guildId, auth.session.user_id, fetcher, false);
    if (view === 'recent-checks') return recentRoleChecks(env.DB, guildId, Date.now());
    return list(env.DB, guildId);
  }
  const input = parse(await request.json().catch(() => null));
  if (!input) return errorResponse(400, 'Check the role settings and try again.', 'INVALID_MAPPING');
  const userId = auth.session.user_id;
  if (input.action === 'sync' || input.action === 'preview') return sync(env, guildId, userId, input, fetcher);
  let statement: D1PreparedStatement | undefined;
  if (input.action === 'propose') {
    const target = input.ownerGuildId === guildId ? input.peerGuildId : input.peerGuildId === guildId ? input.ownerGuildId : null;
    if (target && target !== guildId && input.sourceRoleId !== guildId && input.targetRoleId !== target) {
      statement = env.DB.prepare(`INSERT INTO network_role_mappings(id, owner_guild_id, peer_guild_id, source_guild_id, target_guild_id, source_role_id, target_role_id, source_owner_id)
        SELECT ?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8
        WHERE EXISTS (SELECT 1 FROM server_network_peers WHERE owner_guild_id = ?2 AND peer_guild_id = ?3 AND state = 'active')
        AND (SELECT count(*) FROM network_role_mappings WHERE owner_guild_id = ?2 AND peer_guild_id = ?3) < 5 ON CONFLICT DO NOTHING`)
        .bind(crypto.randomUUID(), input.ownerGuildId, input.peerGuildId, guildId, target, input.sourceRoleId, input.targetRoleId, userId);
    }
  } else if (input.action === 'approve') {
    statement = env.DB.prepare(`UPDATE network_role_mappings SET target_owner_id = ?1 WHERE id = ?2 AND target_guild_id = ?3 AND target_owner_id IS NULL AND ${active}`)
      .bind(userId, input.mappingId, guildId);
  } else if (input.action === 'remove') {
    statement = env.DB.prepare('DELETE FROM network_role_mappings WHERE id = ?1 AND (source_guild_id = ?2 OR target_guild_id = ?2)')
      .bind(input.mappingId, guildId);
  }
  if (!statement || !(await statement.run()).meta.changes) return errorResponse(409, 'This role mapping change is unavailable.', 'MAPPING_UNAVAILABLE');
  return list(env.DB, guildId);
}
