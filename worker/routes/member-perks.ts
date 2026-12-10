import { createServerPermissionCheck, serverPermissionResponse } from '../lib/server-permission-lock';
import { memberPerkGuildId, memberPerkId, memberPerkLimit, parseMemberPerkSettings, safeRewardUrl } from '../../shared/member-perks';
import { fetchDiscordGuildMemberById, type FetchLike } from '../lib/discord-api';
import { ensureGuildParentRow } from '../lib/embeds-store';
import { errorResponse, isConfiguredValue, jsonResponse, verifyCsrfHeader, verifySameOrigin } from '../lib/http';
import { makeMemberPerkClaim, memberPerkFromRow, memberPerkKey, previewMemberPerk, readPerkForMember, type PerkClaimRow } from '../lib/member-perks';
import type { Env } from '../types';
import { resolveAuthenticatedSession } from './auth';
import { authorizeGuildLive } from './guilds';

async function perkRoleOptions(env: Env, guildId: string, fetcher: FetchLike): Promise<{ id: string; name: string }[] | null> {
  if (!isConfiguredValue(env.DISCORD_BOT_TOKEN)) return null;
  try {
    const response = await fetcher(`https://discord.com/api/v10/guilds/${guildId}/roles`, {
      headers: { Authorization: 'Bot ' + env.DISCORD_BOT_TOKEN }, redirect: 'manual', signal: AbortSignal.timeout(3500),
    });
    if (!response.ok) return null;
    const roles: unknown = await response.json();
    if (!Array.isArray(roles)) return null;
    return roles.filter(role => memberPerkGuildId(role?.id) && role.id !== guildId && typeof role.name === 'string' && role.name.length <= 100)
      .map(role => ({ id: role.id, name: role.name }));
  } catch { return null; }
}

export async function handleMemberPerks(request: Request, env: Env, guildId: string, fetcher: FetchLike) {
  if (!memberPerkGuildId(guildId)) return errorResponse(400, 'Invalid server ID.', 'INVALID_GUILD_ID');
  if (request.method !== 'GET' && request.method !== 'POST') return errorResponse(405, 'Method not allowed.', 'METHOD_NOT_ALLOWED');
  const auth = await resolveAuthenticatedSession(request, env);
  if (!auth) return errorResponse(401, 'Sign in to continue.', 'UNAUTHENTICATED');
  if (request.method === 'POST' && (!verifySameOrigin(request, env) || !await verifyCsrfHeader(request, auth.session.csrf_token_hash))) {
    return errorResponse(403, 'Request verification failed.', 'REQUEST_VERIFICATION_FAILED');
  }
  const access = await authorizeGuildLive(auth, env, guildId, fetcher);
  if (!access.ok) return access.response;
  if (!access.guild.owner) return errorResponse(403, 'Only the server owner can manage member perks.', 'OWNER_REQUIRED');
  if (request.method === 'GET') {
    const query = new URL(request.url).searchParams;
    if (query.get('scope') === 'archived') {
      const after = query.get('after');
      const match = after?.match(/^(\d{1,15}):([a-f0-9]{32})$/);
      const createdAt = match ? Number(match[1]) : null;
      if (after !== null && (!match || createdAt === null || !Number.isSafeInteger(createdAt))) {
        return errorResponse(400, 'Invalid archive page.', 'INVALID_PERK_CURSOR');
      }
      // Both equality and sort match the existing tenant/state/created index.
      const statement = env.DB.prepare(`SELECT id,title,description,required_role_id,claim_cap,claim_count,created_at,closed_at
        FROM member_perks INDEXED BY member_perks_by_guild_created WHERE guild_id=? AND (closed_at IS NOT NULL)=1
        ${match ? 'AND (created_at,id)<(?,?)' : ''} ORDER BY created_at DESC,id DESC LIMIT ?`);
      const result = await (match ? statement.bind(guildId, createdAt, match[2], memberPerkLimit + 1)
        : statement.bind(guildId, memberPerkLimit + 1)).all<Omit<PerkClaimRow, 'receipt'>>();
      const perks = result.results.slice(0, memberPerkLimit).map(memberPerkFromRow);
      const last = perks.at(-1);
      return jsonResponse({ perks, nextCursor: last && result.results.length > memberPerkLimit ? last.createdAt + ':' + last.id : null });
    }
    const activeOnly = query.get('scope') === 'active';
    const [rows, roles] = await Promise.all([
      env.DB.prepare(`SELECT id,title,description,required_role_id,claim_cap,claim_count,created_at,closed_at
        FROM member_perks WHERE guild_id=? ${activeOnly ? 'AND (closed_at IS NOT NULL)=0' : ''}
        ORDER BY (closed_at IS NOT NULL),created_at DESC,id DESC LIMIT ?`)
        .bind(guildId, memberPerkLimit).all<Omit<PerkClaimRow, 'receipt'>>(),
      perkRoleOptions(env, guildId, fetcher),
    ]);
    return jsonResponse({ perks: rows.results.map(memberPerkFromRow), roles });
  }
  if (Number(request.headers.get('content-length')) > 8192) return errorResponse(413, 'Request is too large.', 'PAYLOAD_TOO_LARGE');
  const raw = await request.text();
  if (raw.length > 8192) return errorResponse(413, 'Request is too large.', 'PAYLOAD_TOO_LARGE');
  let body: { action?: unknown; id?: unknown; closedAt?: unknown; settings?: unknown } | null;
  try { body = JSON.parse(raw); } catch { body = null; }
  const now = Date.now();
  if (body?.action === 'close' && memberPerkId(body.id)) {
    const row = await env.DB.prepare(`UPDATE member_perks SET closed_at=COALESCE(closed_at,?)
      WHERE guild_id=? AND id=? RETURNING id,title,description,required_role_id,claim_cap,claim_count,created_at,closed_at`)
      .bind(now, guildId, body.id).first<Omit<PerkClaimRow, 'receipt'>>();
    if (!row) return errorResponse(404, 'Perk not found.', 'PERK_NOT_FOUND');
    return jsonResponse({ perk: memberPerkFromRow(row) });
  }
  if (body?.action === 'restore' && memberPerkId(body.id)) {
    if (typeof body.closedAt !== 'number' || !Number.isSafeInteger(body.closedAt) || body.closedAt <= 0) {
      return errorResponse(400, 'Refresh the archive before reopening this perk.', 'INVALID_PERK_VERSION');
    }
    const row = await env.DB.prepare(`UPDATE member_perks SET closed_at=NULL
      WHERE guild_id=? AND id=? AND closed_at=?
        AND (SELECT COUNT(*) FROM member_perks WHERE guild_id=? AND closed_at IS NULL) < ?
      RETURNING id,title,description,required_role_id,claim_cap,claim_count,created_at,closed_at`)
      .bind(guildId, body.id, body.closedAt, guildId, memberPerkLimit).first<Omit<PerkClaimRow, 'receipt'>>();
    if (row) return jsonResponse({ perk: memberPerkFromRow(row) });
    const existing = await env.DB.prepare('SELECT closed_at FROM member_perks WHERE guild_id=? AND id=?')
      .bind(guildId, body.id).first<{ closed_at: number | null }>();
    if (!existing) return errorResponse(404, 'Perk not found.', 'PERK_NOT_FOUND');
    if (existing.closed_at === null) return errorResponse(409, 'This perk was already reopened. Refresh the list.', 'PERK_ALREADY_ACTIVE');
    if (existing.closed_at !== body.closedAt) return errorResponse(409, 'This archive entry changed. Refresh before reopening.', 'PERK_ARCHIVE_CHANGED');
    return errorResponse(409, 'This server already has 30 active perks. Close one before reopening another.', 'PERK_LIMIT');
  }
  const settings = body?.action === 'create' ? parseMemberPerkSettings(body.settings) : null;
  if (!settings) return errorResponse(400, 'Enter a title, a valid HTTPS reward link, and a claim limit.', 'INVALID_PERK');
  if (settings.requiredRoleId) {
    const roles = await perkRoleOptions(env, guildId, fetcher);
    if (!roles?.some(role => role.id === settings.requiredRoleId)) {
      return errorResponse(400, 'Choose a role Intendant can verify in this server.', 'PERK_ROLE_UNVERIFIED');
    }
  }
  await ensureGuildParentRow(env.DB, guildId, access.guild.name, access.guild.icon ?? null, new Date(now).toISOString());
  const id = memberPerkKey();
  const inserted = await env.DB.prepare(`INSERT INTO member_perks
    (guild_id,id,title,description,required_role_id,reward_url,claim_cap,created_at)
    SELECT ?,?,?,?,?,?,?,? WHERE (SELECT COUNT(*) FROM member_perks WHERE guild_id=? AND closed_at IS NULL) < ?`)
    .bind(guildId, id, settings.title, settings.description, settings.requiredRoleId, settings.rewardUrl, settings.claimCap, now, guildId, memberPerkLimit).run();
  if (!inserted.meta.changes) return errorResponse(409, 'This server already has 30 open perks.', 'PERK_LIMIT');
  const { title, description, requiredRoleId, claimCap } = settings;
  return jsonResponse({ perk: { id, title, description, requiredRoleId, claimCap, claimCount: 0, createdAt: now, closedAt: null } }, { status: 201 });
}

export async function handleMemberPerkClaim(request: Request, env: Env, guildId: string, perkId: string, fetcher: FetchLike) {
  const notFound = () => errorResponse(404, 'This perk is unavailable.', 'PERK_NOT_FOUND');
  if (!memberPerkGuildId(guildId) || !memberPerkId(perkId)) return notFound();
  if (request.method !== 'GET' && request.method !== 'POST') return errorResponse(405, 'Method not allowed.', 'METHOD_NOT_ALLOWED');
  const auth = await resolveAuthenticatedSession(request, env);
  if (!auth) return errorResponse(401, 'Sign in to continue.', 'UNAUTHENTICATED');
  if (request.method === 'POST' && (!verifySameOrigin(request, env) || !await verifyCsrfHeader(request, auth.session.csrf_token_hash))) {
    return errorResponse(403, 'Request verification failed.', 'REQUEST_VERIFICATION_FAILED');
  }
  const memberId = auth.session.user_id;
  if (!memberPerkGuildId(memberId)) return notFound();
  const row = await readPerkForMember(env.DB, guildId, perkId, memberId);
  if (!row) return notFound();
  const member = await fetchDiscordGuildMemberById(env, guildId, memberId, fetcher);
  if (member?.user?.id !== memberId || member.user.bot || member.pending || !Array.isArray(member.roles)) return notFound();
  if (row.required_role_id && !member.roles.includes(row.required_role_id)) return notFound();
  const blocked = serverPermissionResponse(await createServerPermissionCheck(env, fetcher)(guildId));
  if (blocked) return blocked;
  const preview = previewMemberPerk(row, true);
  if (request.method === 'GET') return jsonResponse({ perk: preview, csrfToken: auth.csrfToken });
  if (preview.status === 'closed' || (preview.status === 'full' && !preview.claimed)) {
    return errorResponse(409, 'This perk is no longer accepting claims.', 'PERK_CLOSED_OR_FULL');
  }
  const url = safeRewardUrl(await makeMemberPerkClaim(env.DB, guildId, perkId, memberId, Date.now()));
  if (!url) return errorResponse(409, 'This perk is no longer accepting claims.', 'PERK_CLOSED_OR_FULL');
  return jsonResponse({ rewardUrl: url }, { headers: { 'Referrer-Policy': 'no-referrer' } });
}
