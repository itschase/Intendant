import { hasNeutralAutoRolePermissions } from '../../shared/auto-role-permissions';
import { buildRolePanelMessage, panelLimit, parseRolePanelSettings, rolePanelControlPrefix, rolePanelKey, rolePanelSnowflake } from '../../shared/role-panels';
import { computeBotChannelCapabilities, fetchDiscordGuildLiveContext, type FetchLike } from '../lib/discord-api';
import { ensureGuildParentRow } from '../lib/embeds-store';
import { errorResponse, isInteractionsConfigured, jsonResponse, verifyCsrfHeader, verifySameOrigin } from '../lib/http';
import { ownedReactionMessage } from '../lib/reaction-roles';
import { newPanelKey, panelDiscordFetch, panelFromRow, readPanel, type RolePanelRow } from '../lib/role-panels';
import { FULL_DISCORD_PERMISSIONS as bits, isRoleStrictlyLowerThan } from '../lib/roles';
import type { Env } from '../types';
import { resolveAuthenticatedSession } from './auth';
import { authorizeGuildLive } from './guilds';

export async function handleRolePanels(request: Request, env: Env, guildId: string, fetcher: FetchLike) {
  if (!rolePanelSnowflake(guildId)) return errorResponse(400, 'Invalid server ID.', 'INVALID_GUILD_ID');
  const auth = await resolveAuthenticatedSession(request, env);
  if (!auth) return errorResponse(401, 'Sign in to continue.', 'UNAUTHENTICATED');
  const access = await authorizeGuildLive(auth, env, guildId, fetcher);
  if (!access.ok) return access.response;
  if (!access.guild.owner) return errorResponse(403, 'Only the server owner can manage role panels.', 'OWNER_REQUIRED');
  const now = Date.now();
  if (request.method === 'GET') {
    const [rows, live] = await Promise.all([
      env.DB.prepare(`SELECT id,channel_id,message_id,revision,settings_json,enabled,publishing_until
        FROM self_serve_role_panels WHERE guild_id=? ORDER BY id LIMIT ?`).bind(guildId, panelLimit).all<RolePanelRow>(),
      fetchDiscordGuildLiveContext(env, guildId, null, null, fetcher),
    ]);
    const inventory = panelInventory(live, guildId, auth.session.user_id, env.DISCORD_CLIENT_ID);
    return jsonResponse({ panels: rows.results.map(panelFromRow).filter(Boolean), inventory });
  }
  if (request.method !== 'POST') return errorResponse(405, 'Method not allowed.', 'METHOD_NOT_ALLOWED');
  if (!verifySameOrigin(request, env) || !await verifyCsrfHeader(request, auth.session.csrf_token_hash)) {
    return errorResponse(403, 'Request verification failed.', 'REQUEST_VERIFICATION_FAILED');
  }
  const raw = await request.text();
  if (raw.length > 16_000) return errorResponse(413, 'Role panel is too large.', 'PANEL_TOO_LARGE');
  let body: { action?: unknown; id?: unknown; revision?: unknown; settings?: unknown } | null;
  try { body = JSON.parse(raw); } catch { body = null; }
  if (!body || !['save', 'publish', 'disable'].includes(String(body.action)) ||
      (body.id != null && (!rolePanelKey(body.id) || !rolePanelKey(body.revision)))) {
    return errorResponse(400, 'Invalid role panel request.', 'INVALID_PANEL');
  }
  const { action } = body;
  if (action === 'publish' && body.id == null) return errorResponse(409, 'Save the panel before posting it.', 'PANEL_DRAFT_REQUIRED');
  const id = typeof body.id === 'string' ? body.id : newPanelKey();
  const previous = body.id != null ? await readPanel(env.DB, guildId, id) : null;
  const conflict = () => errorResponse(409, 'This panel changed. Reload before trying again.', 'PANEL_CONFLICT');
  if (body.id != null && (!previous || previous.revision !== body.revision || previous.publishing_until > now)) return conflict();

  if (action === 'disable') {
    if (!previous) return conflict();
    const disableRevision = newPanelKey();
    const disableLock = newPanelKey();
    const disabled = await env.DB.prepare(`UPDATE self_serve_role_panels SET enabled=0,revision=?,publishing_key=?,publishing_until=?
      WHERE guild_id=? AND id=? AND revision=? AND publishing_until<=?`)
      .bind(disableRevision, disableLock, now + 30_000, guildId, id, previous.revision, now).run();
    if (!disabled.meta.changes) return conflict();
    // Disabled controls are inert even if the Discord message can't be reached.
    const panel = panelFromRow(previous);
    let controlsRemoved = false;
    try {
      if (panel && previous.message_id && env.DISCORD_CLIENT_ID) {
        const path = `/channels/${previous.channel_id}/messages/${previous.message_id}`;
        const found = await panelDiscordFetch(env, fetcher, path);
        const owned = found?.ok && ownedReactionMessage(await found.json().catch(() => null), env.DISCORD_CLIENT_ID,
          previous.channel_id, previous.message_id);
        if (owned) controlsRemoved = Boolean((await panelDiscordFetch(env, fetcher, path, {
          method: 'PATCH', headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ components: [], allowed_mentions: { parse: [] } }),
        }))?.ok);
      }
    } finally {
      await releasePublishLock(env.DB, guildId, id, disableLock);
    }
    return jsonResponse({ panel: panel && { ...panel, enabled: false, revision: disableRevision }, controlsRemoved });
  }

  const settings = parseRolePanelSettings(body.settings);
  if (!settings) return errorResponse(400, 'Choose a channel, a title, and distinct roles with button or menu labels.', 'INVALID_PANEL_SETTINGS');
  if (previous && panelFromRow(previous)?.purpose !== settings.purpose) {
    return errorResponse(400, 'Start a new panel for this type of setup.', 'PANEL_PURPOSE_FIXED');
  }
  if (previous?.message_id && previous.channel_id !== settings.channelId) {
    return errorResponse(400, 'Create another panel to use a different channel.', 'PANEL_CHANNEL_FIXED');
  }
  if (action === 'save' && previous?.message_id) return errorResponse(409, 'Use Update message to save a posted panel.', 'PANEL_PUBLISHED');
  if (action === 'publish' && !isInteractionsConfigured(env)) {
    return errorResponse(409, 'Discord interactions are not configured.', 'INTERACTIONS_NOT_CONFIGURED');
  }

  const inventory = panelInventory(await fetchDiscordGuildLiveContext(env, guildId, null, null, fetcher),
    guildId, auth.session.user_id, env.DISCORD_CLIENT_ID);
  if (!inventory?.channels.some(channel => channel.id === settings.channelId) || !env.DISCORD_CLIENT_ID) {
    return errorResponse(400, 'Choose a verified text or announcement channel in this server.', 'PANEL_CHANNEL_UNVERIFIED');
  }
  const safeRoles = new Set(inventory.roles.map(role => role.id));
  const prerequisites = new Set(inventory.prerequisites.map(role => role.id));
  if (settings.options.some(option => !safeRoles.has(option.roleId))) {
    return errorResponse(400, 'Choose ordinary roles below Intendant and verify its Manage Roles permission.', 'UNSAFE_PANEL_ROLES');
  }
  if ((settings.prerequisiteRoleId && !prerequisites.has(settings.prerequisiteRoleId)) ||
      settings.options.some(option => option.prerequisiteRoleId && !prerequisites.has(option.prerequisiteRoleId))) {
    return errorResponse(400, 'Choose a required role that still exists in this server or remove the requirement.', 'UNVERIFIED_PANEL_PREREQUISITE');
  }
  if (action === 'publish' && !inventory.canReadAuditLog) {
    return errorResponse(400, 'Intendant needs View Audit Log to distinguish panel roles from moderator grants.', 'PANEL_AUDIT_PERMISSION');
  }

  const revision = newPanelKey();
  if (!previous) {
    await ensureGuildParentRow(env.DB, guildId, access.guild.name, access.guild.icon ?? null, new Date(now).toISOString());
    const inserted = await env.DB.prepare(`INSERT INTO self_serve_role_panels(guild_id,id,channel_id,revision,settings_json)
      SELECT ?,?,?,?,? WHERE (SELECT COUNT(*) FROM self_serve_role_panels WHERE guild_id=?) < ?`)
      .bind(guildId, id, settings.channelId, revision, JSON.stringify(settings), guildId, panelLimit).run();
    if (!inserted.meta.changes) return errorResponse(409, 'This server already has 25 role panels.', 'PANEL_LIMIT');
  }
  if (action === 'save') {
    if (previous) {
      const updated = await env.DB.prepare(`UPDATE self_serve_role_panels SET channel_id=?,settings_json=?,revision=?
        WHERE guild_id=? AND id=? AND revision=? AND publishing_until<=?`)
        .bind(settings.channelId, JSON.stringify(settings), revision, guildId, id, previous.revision, now).run();
      if (!updated.meta.changes) return conflict();
    }
    return jsonResponse({ panel: { ...settings, id, revision, messageId: null, enabled: false } });
  }

  const lock = newPanelKey();
  const claim = await env.DB.prepare(`UPDATE self_serve_role_panels SET publishing_key=?,publishing_until=?
    WHERE guild_id=? AND id=? AND revision=? AND publishing_until<=?`)
    .bind(lock, now + 30_000, guildId, id, previous?.revision ?? revision, now).run();
  if (!claim.meta.changes) return conflict();
  try {
    const collection = `/channels/${settings.channelId}/messages`;
    if (previous?.message_id) {
      const found = await panelDiscordFetch(env, fetcher, collection + '/' + previous.message_id);
      if (!found?.ok || !ownedReactionMessage(await found.json().catch(() => null), env.DISCORD_CLIENT_ID,
        settings.channelId, previous.message_id)) {
        return errorResponse(409, 'The original Intendant message could not be verified. No message was sent.', 'PANEL_MESSAGE_NOT_OWNED');
      }
    }
    const response = await panelDiscordFetch(env, fetcher, previous?.message_id ? collection + '/' + previous.message_id : collection, {
      method: previous?.message_id ? 'PATCH' : 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ ...buildRolePanelMessage(settings, id, revision),
        ...(!previous?.message_id ? { nonce: id.slice(0, 25), enforce_nonce: true } : {}) }),
    });
    const delivered = (response?.ok ? await response.json().catch(() => null) : null) as {
      id?: unknown; components?: { components?: { custom_id?: unknown }[] }[];
    } | null;
    const nextMessageId = previous?.message_id ?? delivered?.id;
    if (!rolePanelSnowflake(nextMessageId) || !ownedReactionMessage(delivered, env.DISCORD_CLIENT_ID, settings.channelId, nextMessageId)) {
      return errorResponse(502, 'Discord did not confirm the panel message. Reload and check the channel before trying again.', 'PANEL_SEND_UNCONFIRMED');
    }
    // An enforced nonce may return a prior, inert message following an uncertain first send. Update the same message, not a second post.
    const actualComponent = delivered?.components?.[0]?.components?.[0]?.custom_id;
    if (!previous?.message_id && (typeof actualComponent !== 'string' || !actualComponent.startsWith(rolePanelControlPrefix(settings) + ':' + id + ':' + revision + ':'))) {
      const repaired = await panelDiscordFetch(env, fetcher, collection + '/' + nextMessageId, {
        method: 'PATCH', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(buildRolePanelMessage(settings, id, revision)),
      });
      if (!repaired?.ok) return errorResponse(502, 'Could not confirm the recovered panel message.', 'PANEL_SEND_UNCONFIRMED');
    }
    const done = await env.DB.prepare(`UPDATE self_serve_role_panels SET channel_id=?,message_id=?,revision=?,settings_json=?,
      enabled=1,publishing_key=NULL,publishing_until=0 WHERE guild_id=? AND id=? AND publishing_key=?`)
      .bind(settings.channelId, nextMessageId, revision, JSON.stringify(settings), guildId, id, lock).run();
    if (!done.meta.changes) return conflict();
    return jsonResponse({ panel: { ...settings, id, revision, messageId: nextMessageId, enabled: true } });
  } finally {
    await releasePublishLock(env.DB, guildId, id, lock);
  }
}

function releasePublishLock(db: D1Database, guildId: string, id: string, lock: string) {
  return db.prepare(`UPDATE self_serve_role_panels SET publishing_key=NULL,publishing_until=0
    WHERE guild_id=? AND id=? AND publishing_key=?`).bind(guildId, id, lock).run();
}

export function panelInventory(live: Awaited<ReturnType<typeof fetchDiscordGuildLiveContext>>, guildId: string, ownerId: string, botId: string | undefined) {
  const { guild, channels, botMember } = live;
  if (!guild || guild.id !== guildId || guild.owner_id !== ownerId || !botId ||
      botMember?.user?.id !== botId || !channels) return null;
  const roles = new Map(guild.roles.map(role => [role.id, role]));
  const everyone = roles.get(guildId);
  if (!everyone || guild.roles.length !== roles.size ||
    guild.roles.some(role => !rolePanelSnowflake(role.id) || !/^\d+$/.test(role.permissions) || !Number.isSafeInteger(role.position)) ||
    !Array.isArray(botMember.roles) || botMember.roles.some(role => !roles.has(role)) ||
    !channels.every(channel => Array.isArray(channel.permission_overwrites) &&
      channel.permission_overwrites.every(overwrite => /^\d+$/.test(overwrite.allow) && /^\d+$/.test(overwrite.deny)))) return null;
  const botBits = botMember.roles.reduce((value, id) => value | BigInt(roles.get(id)!.permissions), BigInt(everyone.permissions));
  const ceiling = botMember.roles.reduce((highest, id) => isRoleStrictlyLowerThan(highest, roles.get(id)!) ? roles.get(id)! : highest, everyone);
  const restricted = new Set(channels.flatMap(channel => channel.permission_overwrites!
    .filter(overwrite => overwrite.type === 0 && (BigInt(overwrite.allow) !== 0n || BigInt(overwrite.deny) !== 0n))
    .map(overwrite => overwrite.id)));
  const roleOption = ({ id, name }: { id: string; name: string }) => ({ id, name });
  return {
    channels: channels.filter(channel => rolePanelSnowflake(channel.id) && [0, 5].includes(channel.type) &&
      computeBotChannelCapabilities({ guild, botMember, channel }).canEmbed)
      .map(channel => ({ id: channel.id, name: channel.name ?? channel.id, type: channel.type })),
    roles: (botBits & (bits.ADMINISTRATOR | bits.MANAGE_ROLES)) === 0n ? [] : guild.roles.filter(role =>
      role.id !== guildId && !role.managed && !Object.keys(role.tags ?? {}).length && isRoleStrictlyLowerThan(role, ceiling) &&
      hasNeutralAutoRolePermissions(role.permissions, everyone.permissions) && !restricted.has(role.id)).map(roleOption),
    prerequisites: guild.roles.filter(role => role.id !== guildId).map(roleOption),
    canReadAuditLog: (botBits & (bits.ADMINISTRATOR | bits.VIEW_AUDIT_LOG)) !== 0n,
  };
}
