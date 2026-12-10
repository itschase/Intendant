import { createServerPermissionCheck, serverPermissionResponse } from '../lib/server-permission-lock';
import {
  creatorTeamId, creatorTeamMemberId, parseCreatorTeamDraft, type CreatorTeam, type CreatorTeamDraft,
} from '../../shared/creator-teams';
import { fetchDiscordGuildMemberById, type FetchLike } from '../lib/discord-api';
import { errorResponse, jsonResponse, verifyCsrfHeader, verifySameOrigin } from '../lib/http';
import type { Env } from '../types';
import { resolveAuthenticatedSession } from './auth';
import { authorizeGuildLive } from './guilds';

const missing = () => errorResponse(404, 'This creator team is unavailable.', 'CREATOR_TEAM_UNAVAILABLE');
const conflict = () => errorResponse(409, 'The draft was already reviewed or is unavailable.', 'CREATOR_DRAFT_CONFLICT');
const bad = () => errorResponse(400, 'Check the creator team details and try again.', 'INVALID_CREATOR_TEAM_REQUEST');
const makeId = () => crypto.randomUUID().replaceAll('-', '');
const columns = 'id, member_id AS memberId, title, body, url, status, note, created_at AS createdAt';

async function readBody(request: Request): Promise<Record<string, unknown> | null> {
  const max = 8192;
  if (Number(request.headers.get('content-length')) > max || !request.body) return null;
  const reader = request.body.getReader();
  const decoder = new TextDecoder();
  let input = '';
  let size = 0;
  try {
    while (true) {
      const part = await reader.read();
      if (part.done) break;
      size += part.value.byteLength;
      if (size > max) { await reader.cancel(); return null; }
      input += decoder.decode(part.value, { stream: true });
    }
    const parsed: unknown = JSON.parse(input + decoder.decode());
    return parsed && typeof parsed === 'object' && !Array.isArray(parsed) ? parsed as Record<string, unknown> : null;
  } catch { return null; }
  finally { reader.releaseLock(); }
}

async function liveMember(env: Env, guildId: string, memberId: string, fetcher: FetchLike) {
  const member = await fetchDiscordGuildMemberById(env, guildId, memberId, fetcher);
  return member?.user?.id === memberId && !member.user.bot && !member.pending && Array.isArray(member.roles);
}

export async function handleCreatorTeams(
  request: Request, env: Env, guildId: string, teamId: string | null, fetcher: FetchLike = fetch,
): Promise<Response> {
  if (!creatorTeamMemberId(guildId) || (teamId !== null && !creatorTeamId(teamId))) return missing();
  if (request.method !== 'GET' && request.method !== 'POST') return errorResponse(405, 'Method not allowed.', 'METHOD_NOT_ALLOWED');
  const auth = await resolveAuthenticatedSession(request, env);
  if (!auth) return errorResponse(401, 'Sign in to view this workspace.', 'UNAUTHENTICATED');
  const actor = auth.session.user_id;
  if (!creatorTeamMemberId(actor)) return missing();
  if (request.method === 'POST' && (!verifySameOrigin(request, env) ||
      !(await verifyCsrfHeader(request, auth.session.csrf_token_hash)))) {
    return errorResponse(403, 'Refresh the page and try again.', 'CREATOR_TEAM_REQUEST_VERIFICATION_FAILED');
  }
  if (teamId) {
    // No guild workspace authorization is granted by a creator seat. The public portal
    // can see only its assigned team and the authenticated actor's own submissions.
    const team = await env.DB.prepare(`SELECT t.name FROM creator_teams t JOIN creator_team_contributors c
      ON c.guild_id=t.guild_id AND c.team_id=t.id WHERE t.guild_id=? AND t.id=? AND c.member_id=?`)
      .bind(guildId, teamId, actor).first<{ name: string }>();
    if (!team || !(await liveMember(env, guildId, actor, fetcher))) return missing();
    const blocked = serverPermissionResponse(await createServerPermissionCheck(env, fetcher)(guildId));
    if (blocked) return blocked;
    if (request.method === 'GET') {
      const drafts = await env.DB.prepare(`SELECT ${columns} FROM creator_team_drafts
        WHERE guild_id=? AND team_id=? AND member_id=? AND EXISTS (SELECT 1 FROM creator_team_contributors
          WHERE guild_id=? AND team_id=? AND member_id=?) ORDER BY created_at DESC,id LIMIT 30`)
        .bind(guildId, teamId, actor, guildId, teamId, actor).all<CreatorTeamDraft>();
      return jsonResponse({ name: team.name, drafts: drafts.results, csrfToken: auth.csrfToken });
    }
    const body = await readBody(request);
    const draft = body && creatorTeamId(body.id) && parseCreatorTeamDraft(body);
    if (!draft || !body) return bad();
    // Revalidate the seat in the write itself so concurrent revocation cannot be bypassed.
    const id = body.id;
    const result = await env.DB.prepare(`INSERT OR IGNORE INTO creator_team_drafts
      (guild_id,team_id,id,member_id,title,body,url,created_at)
      SELECT ?,?,?,?,?,?,?,? WHERE EXISTS (SELECT 1 FROM creator_team_contributors
        WHERE guild_id=? AND team_id=? AND member_id=?) AND NOT EXISTS (SELECT 1 FROM creator_team_drafts
        WHERE guild_id=? AND team_id=? AND status='pending' LIMIT 1 OFFSET 39)`)
      .bind(guildId, teamId, id, actor, draft.title, draft.body, draft.url, Date.now(), guildId, teamId, actor, guildId, teamId).run();
    if (result.meta.changes === 1) return jsonResponse({ id }, { status: 201 });
    const duplicate = await env.DB.prepare(`SELECT d.id FROM creator_team_drafts d JOIN creator_team_contributors c
      ON c.guild_id=d.guild_id AND c.team_id=d.team_id AND c.member_id=d.member_id
      WHERE d.guild_id=? AND d.team_id=? AND d.id=? AND d.member_id=? AND d.title=? AND d.body=? AND d.url IS ?`)
      .bind(guildId, teamId, id, actor, draft.title, draft.body, draft.url).first();
    return duplicate ? jsonResponse({ id }) : errorResponse(409, 'This draft could not be saved. Check team access and review backlog.', 'CREATOR_TEAM_SUBMISSION_CONFLICT');
  }

  const authority = await authorizeGuildLive(auth, env, guildId, fetcher);
  if (!authority.ok) return authority.response;
  if (authority.reason !== 'owner') return errorResponse(403, 'Only the server owner can manage creator teams.', 'OWNER_REQUIRED');
  if (request.method === 'GET') {
    const review = new URL(request.url).searchParams.get('review');
    if (review !== null) {
      if (!creatorTeamId(review)) return missing();
      const team = await env.DB.prepare('SELECT name FROM creator_teams WHERE guild_id=? AND id=?')
        .bind(guildId, review).first<{ name: string }>();
      if (!team) return missing();
      const result = await env.DB.prepare(`SELECT ${columns} FROM creator_team_drafts WHERE guild_id=? AND team_id=?
        ORDER BY (status='pending') DESC,created_at DESC,id LIMIT 50`).bind(guildId, review).all<CreatorTeamDraft>();
      return jsonResponse({ name: team.name, drafts: result.results });
    }
    const [teams, seats] = await env.DB.batch<{ id: string; name: string; team_id: string; member_id: string }>([
      env.DB.prepare('SELECT id,name FROM creator_teams WHERE guild_id=? ORDER BY created_at,id').bind(guildId),
      env.DB.prepare('SELECT team_id,member_id FROM creator_team_contributors WHERE guild_id=? ORDER BY team_id,member_id').bind(guildId),
    ]);
    const data: CreatorTeam[] = teams.results.map(t => ({ id: t.id, name: t.name, contributorIds: [] }));
    const byId = new Map(data.map(t => [t.id, t]));
    for (const seat of seats.results) byId.get(seat.team_id)?.contributorIds.push(seat.member_id);
    return jsonResponse({ teams: data });
  }

  const body = await readBody(request);
  if (!body) return bad();
  if (body.action === 'create') {
    const name = typeof body.name === 'string' && body.name.length <= 80 && body.name.trim();
    if (!name) return bad();
    const id = makeId();
    const now = Date.now();
    const iso = new Date(now).toISOString();
    const [, result] = await env.DB.batch([
      env.DB.prepare('INSERT OR IGNORE INTO guilds (id,name,created_at,updated_at) VALUES (?,?,?,?)')
        .bind(guildId, authority.guild.name, iso, iso),
      env.DB.prepare(`INSERT INTO creator_teams (guild_id,id,name,created_at)
        SELECT ?,?,?,? WHERE NOT EXISTS (SELECT 1 FROM creator_teams WHERE guild_id=? LIMIT 1 OFFSET 15)`)
        .bind(guildId, id, name, now, guildId),
    ]);
    return result.meta.changes === 1 ? jsonResponse({ team: { id, name, contributorIds: [] } }, { status: 201 })
      : errorResponse(409, 'This server already has 16 creator teams.', 'CREATOR_TEAM_LIMIT');
  }
  if (!creatorTeamId(body.teamId)) return bad();
  const selected = body.teamId;
  if ((body.action === 'add' || body.action === 'remove') && creatorTeamMemberId(body.memberId)) {
    const memberId = body.memberId;
    const team = await env.DB.prepare('SELECT id FROM creator_teams WHERE guild_id=? AND id=?').bind(guildId, selected).first();
    if (!team) return missing();
    if (body.action === 'remove') {
      await env.DB.prepare('DELETE FROM creator_team_contributors WHERE guild_id=? AND team_id=? AND member_id=?')
        .bind(guildId, selected, memberId).run();
      return jsonResponse({ memberId });
    }
    if (!(await liveMember(env, guildId, memberId, fetcher))) {
      return errorResponse(422, 'Could not verify that Discord member in this server.', 'CREATOR_TEAM_MEMBER_UNVERIFIED');
    }
    const result = await env.DB.prepare(`INSERT OR IGNORE INTO creator_team_contributors (guild_id,team_id,member_id)
      SELECT ?,?,? WHERE NOT EXISTS (SELECT 1 FROM creator_team_contributors WHERE guild_id=? AND team_id=? LIMIT 1 OFFSET 19)`)
      .bind(guildId, selected, memberId, guildId, selected).run();
    if (result.meta.changes === 1 || await env.DB.prepare('SELECT member_id FROM creator_team_contributors WHERE guild_id=? AND team_id=? AND member_id=?')
      .bind(guildId, selected, memberId).first()) return jsonResponse({ memberId });
    return errorResponse(409, 'This team already has 20 contributors.', 'CREATOR_TEAM_CONTRIBUTOR_LIMIT');
  }
  if (body.action === 'review' && creatorTeamId(body.draftId) && (body.status === 'approved' || body.status === 'returned') &&
      typeof body.note === 'string' && body.note.length <= 500 && (body.status !== 'returned' || body.note.trim())) {
    const result = await env.DB.prepare(`UPDATE creator_team_drafts SET status=?,note=?
      WHERE guild_id=? AND team_id=? AND id=? AND status='pending'`)
      .bind(body.status, body.note.trim(), guildId, selected, body.draftId).run();
    return result.meta.changes === 1 ? jsonResponse({ status: body.status }) : conflict();
  }
  return bad();
}
