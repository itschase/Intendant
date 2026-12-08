import { insertAuditEventIdempotent } from '../lib/db';
import type { FetchLike } from '../lib/discord-api';
import { ensureGuildParentRow } from '../lib/embeds-store';
import { errorResponse, isConfiguredValue, isValidSnowflake, jsonResponse, verifyCsrfHeader, verifySameOrigin } from '../lib/http';
import { FULL_DISCORD_PERMISSIONS as bits, isRoleStrictlyLowerThan } from '../lib/roles';
import type { DiscordRole, Env } from '../types';
import { resolveAuthenticatedSession } from './auth';

const roleLimit = 10;
const maxSize = 12_000;
const discordBase = 'https://discord.com/api/v10';
type Data = Record<string, unknown>;
type Display = { name: string; hoist: boolean };
type Change = { id: string; expected: Display; update: Partial<Display> };
type Batch = { mode: 'preview' | 'apply'; changes: Change[] };
type Item = { id: string; status: 'ready' | 'unchanged' | 'blocked' | 'applied' | 'failed' | 'unknown' | 'not_attempted'; detail: string };

const record = (value: unknown): value is Data => !!value && typeof value === 'object' && !Array.isArray(value);
const exactly = (value: Data, allowed: readonly string[]) => Object.keys(value).every(key => allowed.includes(key));
const snowflake = (value: unknown): value is string => typeof value === 'string' && isValidSnowflake(value);
const safeName = (value: unknown): value is string => typeof value === 'string' &&
  !!value.trim() && [...value].length <= 100 && !/[\p{Cc}\p{Cs}\u202a-\u202e\u2066-\u2069]/u.test(value);
const parseChange = (value: unknown): Change | null => {
  if (!record(value) || !exactly(value, ['id', 'expected', 'update']) || !snowflake(value.id)) return null;
  const { expected, update } = value;
  if (!record(expected) || !exactly(expected, ['name', 'hoist']) || !safeName(expected.name) || typeof expected.hoist !== 'boolean' ||
      !record(update) || !exactly(update, ['name', 'hoist']) || Object.keys(update).length === 0) return null;
  const fields: Partial<Display> = {};
  if (Object.hasOwn(update, 'name')) {
    if (!safeName(update.name)) return null;
    fields.name = update.name.trim();
  }
  if (Object.hasOwn(update, 'hoist')) {
    if (typeof update.hoist !== 'boolean') return null;
    fields.hoist = update.hoist;
  }
  return { id: value.id, expected: { name: expected.name, hoist: expected.hoist }, update: fields };
};
export function parseRoleDisplayBatch(value: unknown): Batch | null {
  if (!record(value) || !exactly(value, ['mode', 'changes']) || (value.mode !== 'preview' && value.mode !== 'apply') ||
      !Array.isArray(value.changes) || value.changes.length < 1 || value.changes.length > roleLimit) return null;
  const rows: Change[] = [];
  const seen = new Set<string>();
  for (const raw of value.changes) {
    const row = parseChange(raw);
    if (!row || seen.has(row.id)) return null;
    seen.add(row.id); rows.push(row);
  }
  return { mode: value.mode, changes: rows };
}

async function readBounded(request: Request): Promise<unknown> {
  const size = request.headers.get('content-length');
  if (size !== null && Number(size) > maxSize) throw new RangeError('Request body is too large.');
  if (!request.body) return null;
  const reader = request.body.getReader();
  const decoder = new TextDecoder('utf-8', { fatal: true, ignoreBOM: false });
  let text = '';
  let count = 0;
  try {
    for (;;) {
      const chunk = await reader.read();
      if (chunk.done) break;
      count += chunk.value.byteLength;
      if (count > maxSize) {
        void reader.cancel().catch(() => {});
        throw new RangeError('Request body is too large.');
      }
      text += decoder.decode(chunk.value, { stream: true });
    }
    return JSON.parse(text + decoder.decode()) as unknown;
  } finally { reader.releaseLock(); }
}

function asRole(value: unknown): DiscordRole | null {
  if (!record(value) || !snowflake(value.id) || typeof value.name !== 'string' || typeof value.hoist !== 'boolean' ||
      typeof value.permissions !== 'string' || !/^\d{1,40}$/.test(value.permissions) ||
      typeof value.managed !== 'boolean' || !Number.isSafeInteger(value.position) ||
      (value.tags != null && !record(value.tags))) return null;
  return value as unknown as DiscordRole;
}

type Inventory = { guild: string; roles: Map<string, DiscordRole>; botTop: DiscordRole; botIds: Set<string>; canManage: boolean };
function inspect(guildId: string, actorId: string, botId: string, guild: unknown, member: unknown): Inventory | null {
  if (!record(guild) || guild.id !== guildId || guild.owner_id !== actorId ||
      !record(member) || !record(member.user) || member.user.id !== botId ||
      !Array.isArray(guild.roles) || !Array.isArray(member.roles) || !member.roles.every(snowflake)) return null;
  const roles = new Map<string, DiscordRole>();
  for (const raw of guild.roles) {
    const role = asRole(raw);
    if (!role || roles.has(role.id)) return null;
    roles.set(role.id, role);
  }
  const everyone = roles.get(guildId);
  const botIds = new Set<string>(member.roles);
  if (!everyone || [...botIds].some(id => !roles.has(id))) return null;
  let botTop = everyone;
  let permissionBits = BigInt(everyone.permissions);
  for (const id of botIds) {
    const role = roles.get(id)!;
    permissionBits |= BigInt(role.permissions);
    if (isRoleStrictlyLowerThan(botTop, role)) botTop = role;
  }
  return { guild: guildId, roles, botTop, botIds, canManage: (permissionBits & (bits.ADMINISTRATOR | bits.MANAGE_ROLES)) !== 0n };
}

function review(change: Change, inventory: Inventory): { item: Item; patch?: Partial<Display>; current?: Display } {
  const item = (status: Item['status'], detail: string): Item => ({ id: change.id, status, detail });
  const role = inventory.roles.get(change.id);
  if (!role) return { item: item('blocked', 'Role no longer exists in this server.') };
  if (role.id === inventory.guild || role.managed || Object.keys(role.tags ?? {}).length || inventory.botIds.has(role.id)) {
    return { item: item('blocked', 'Default, managed and Intendant roles cannot be changed here.') };
  }
  if (!inventory.canManage || !isRoleStrictlyLowerThan(role, inventory.botTop)) {
    return { item: item('blocked', 'Intendant needs Manage Roles and must be above this role.') };
  }
  if (role.name !== change.expected.name || role.hoist !== change.expected.hoist) {
    return { item: item('blocked', 'This role changed in Discord. Reload the role list before reviewing again.') };
  }
  const patch: Partial<Display> = {};
  if (change.update.name !== undefined && change.update.name !== role.name) patch.name = change.update.name;
  if (change.update.hoist !== undefined && change.update.hoist !== role.hoist) patch.hoist = change.update.hoist;
  return Object.keys(patch).length
    ? { item: item('ready', 'Discord verified this role for the selected display changes.'), patch, current: { name: role.name, hoist: role.hoist! } }
    : { item: item('unchanged', 'No display change is needed.') };
}

async function retrySeconds(response: Response): Promise<number | undefined> {
  const header = response.headers.get('retry-after');
  if (header?.trim() && Number.isFinite(Number(header)) && Number(header) > 0) return Math.ceil(Number(header));
  const body: unknown = await response.json().catch(() => null);
  return record(body) && typeof body.retry_after === 'number' && Number.isFinite(body.retry_after) && body.retry_after > 0
    ? Math.ceil(body.retry_after) : undefined;
}

async function verificationThrottle(response: Response): Promise<Response> {
  const after = await retrySeconds(response);
  return jsonResponse({ error: 'Discord is rate limiting verification.', code: 'DISCORD_ROLE_RATE_LIMIT' },
    { status: 503, headers: after ? { 'Retry-After': String(after) } : undefined });
}

export async function handleBatchRoleDisplay(request: Request, env: Env, guildId: string, fetcher: FetchLike): Promise<Response> {
  if (request.method !== 'POST') return errorResponse(405, 'Method not allowed.', 'METHOD_NOT_ALLOWED');
  if (!snowflake(guildId)) return errorResponse(400, 'Invalid server ID.', 'INVALID_GUILD_ID');
  // Check origin before reading session state or calling Discord.
  if (!verifySameOrigin(request, env)) return errorResponse(403, 'Request verification failed.', 'REQUEST_VERIFICATION_FAILED');
  const auth = await resolveAuthenticatedSession(request, env);
  if (!auth) return errorResponse(401, 'Sign in to continue.', 'UNAUTHENTICATED');
  if (!await verifyCsrfHeader(request, auth.session.csrf_token_hash)) {
    return errorResponse(403, 'Request verification failed.', 'REQUEST_VERIFICATION_FAILED');
  }
  let raw: unknown;
  try { raw = await readBounded(request); }
  catch (error) {
    return error instanceof RangeError ? errorResponse(413, 'Role batch is too large.', 'ROLE_BATCH_TOO_LARGE')
      : errorResponse(400, 'Invalid role batch.', 'INVALID_ROLE_BATCH');
  }
  const batch = parseRoleDisplayBatch(raw);
  if (!batch) return errorResponse(400, 'Choose 1 to 10 distinct roles and explicit display changes.', 'INVALID_ROLE_BATCH');
  if (!isConfiguredValue(env.DISCORD_BOT_TOKEN) || !snowflake(env.DISCORD_CLIENT_ID)) {
    return errorResponse(503, 'Intendant could not verify its Discord access.', 'BOT_ACCESS_UNAVAILABLE');
  }
  const actor = auth.session.user_id;
  const botId = env.DISCORD_CLIENT_ID;
  const discord = (suffix: string, init?: RequestInit) => fetcher(discordBase + '/guilds/' + guildId + suffix, {
    ...init, redirect: 'manual', signal: AbortSignal.timeout(4000),
    headers: { Authorization: 'Bot ' + env.DISCORD_BOT_TOKEN, ...(init?.headers ?? {}) },
  });
  let inventory: Inventory | null;
  let guildName = '';
  let icon: string | null = null;
  try {
    // Check the session's current OAuth identity once. Only the authenticated
    // Discord account matching the live guild owner may reach this operation.
    const viewer = await fetcher(discordBase + '/users/@me', {
      headers: { Authorization: 'Bearer ' + auth.accessToken },
      redirect: 'manual', signal: AbortSignal.timeout(4000),
    });
    if (viewer.status === 429) return verificationThrottle(viewer);
    if (viewer.status === 401 || viewer.status === 403) {
      return errorResponse(401, 'Discord authorization expired or was revoked. Sign in again.', 'DISCORD_SESSION_REVOKED');
    }
    if (!viewer.ok) return errorResponse(503, 'Could not verify your Discord account.', 'DISCORD_AUTHORITY_UNAVAILABLE');
    const user: unknown = await viewer.json();
    if (!record(user) || user.id !== actor) return errorResponse(401, 'Could not verify your Discord account.', 'DISCORD_SESSION_REVOKED');

    const guildResponse = await discord('');
    if (guildResponse.status === 429) return verificationThrottle(guildResponse);
    const denied = () => errorResponse(403, 'Server ownership could not be verified.', 'OWNER_REQUIRED');
    if ([403, 404].includes(guildResponse.status)) return denied();
    if (!guildResponse.ok) return errorResponse(503, 'Could not verify this Discord server.', 'BOT_ACCESS_UNAVAILABLE');
    const guild: unknown = await guildResponse.json();
    if (!record(guild) || guild.id !== guildId || guild.owner_id !== actor) return denied();
    if (typeof guild.name !== 'string' || !guild.name.length) {
      return errorResponse(503, 'Discord returned incomplete server information.', 'BOT_ACCESS_UNAVAILABLE');
    }
    guildName = guild.name;
    icon = typeof guild.icon === 'string' ? guild.icon : null;

    const memberResponse = await discord('/members/' + botId);
    if (memberResponse.status === 429) return verificationThrottle(memberResponse);
    if (!memberResponse.ok) return errorResponse(503, 'Discord could not verify Intendant in this server.', 'BOT_ACCESS_UNAVAILABLE');
    const member: unknown = await memberResponse.json();
    inventory = inspect(guildId, actor, botId, guild, member);
  } catch {
    return errorResponse(503, 'Discord could not verify the server and bot role hierarchy.', 'BOT_ACCESS_UNAVAILABLE');
  }
  if (!inventory) return errorResponse(503, 'Discord returned incomplete role access information.', 'BOT_ACCESS_UNAVAILABLE');

  const verified = inventory;
  const reviewed = batch.changes.map(row => review(row, verified));
  const items = reviewed.map(row => row.item);
  if (batch.mode === 'preview' || items.every(item => item.status === 'unchanged')) return jsonResponse({ items });
  const stop = (item: Item, detail: string) => { item.status = 'not_attempted'; item.detail = detail; };
  if (items.some(item => item.status === 'blocked')) {
    for (const item of items) if (item.status === 'ready') stop(item, 'Another role needs a new review. Nothing was written.');
    return jsonResponse({ items });
  }

  const nowIso = new Date().toISOString();
  // Require an audit destination before starting. The exact effects are returned
  // even if the subsequent audit write fails, so the client does not resend.
  try { await ensureGuildParentRow(env.DB, guildId, guildName, icon, nowIso); }
  catch { return errorResponse(503, 'Could not prepare the audit record. Nothing was changed.', 'ROLE_BATCH_AUDIT_UNAVAILABLE'); }
  let halt = false;
  let retryAfterSeconds: number | undefined;
  for (const { item, patch, current } of reviewed) {
    if (!patch || !current) continue;
    if (halt) { stop(item, 'The previous result needs review. This role was not sent.'); continue; }
    try {
      const response = await discord('/roles/' + item.id, {
        method: 'PATCH', headers: { 'Content-Type': 'application/json', 'X-Audit-Log-Reason': 'Intendant bulk role display' },
        body: JSON.stringify(patch),
      });
      if (response.status === 429) {
        retryAfterSeconds = await retrySeconds(response);
        item.status = 'failed'; item.detail = 'Discord rate limited this edit. It was not retried.'; halt = true;
      } else if ([400, 401, 403, 404, 409, 422].includes(response.status)) {
        item.status = 'failed'; item.detail = 'Discord refused this edit. Review current permissions before continuing.'; halt = true;
      } else if (response.ok) {
        const result: unknown = await response.json().catch(() => null);
        if (record(result) && result.id === item.id && result.name === (patch.name ?? current.name) &&
            result.hoist === (patch.hoist ?? current.hoist)) {
          item.status = 'applied'; item.detail = 'Discord confirmed the display fields.';
        } else {
          item.status = 'unknown'; item.detail = 'Discord did not confirm the exact result. Reload roles before trying again.'; halt = true;
        }
      } else {
        item.status = 'unknown'; item.detail = 'Discord could not confirm this edit. Reload roles before trying again.'; halt = true;
      }
    } catch {
      item.status = 'unknown'; item.detail = 'Could not confirm the response from Discord. Reload roles before trying again.'; halt = true;
    }
  }
  let auditRecorded = true;
  try {
    const applied = items.filter(item => item.status === 'applied').length;
    await insertAuditEventIdempotent(env.DB, {
      id: crypto.randomUUID(), guildId, interactionId: null, source: 'dashboard',
      action: 'role.display_batch', actorUserId: actor, actorLabel: auth.session.global_name ?? auth.session.username,
      outcome: items.some(item => item.status === 'unknown') ? 'unknown' : halt ? 'denied' : 'ok',
      summary: applied + ' of ' + items.length + ' reviewed roles confirmed updated.',
      detail: { results: items.map(item => ({ roleId: item.id, status: item.status })) }, createdAt: new Date().toISOString(),
    });
  } catch { auditRecorded = false; }
  return jsonResponse({ items, ...(retryAfterSeconds !== undefined ? { retryAfterSeconds } : {}), ...(auditRecorded ? {} : { auditRecorded }) });
}
