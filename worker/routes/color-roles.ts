import {
  buildColorRolePageMessage,
  buildColorRoleAllCardsMessage,
  COLOR_ROLE_GROUP_LIMIT,
  type ColorRoleGroupSettings,
  colorPageAttachmentName,
  colorRoleKey,
  colorRoleSnowflake,
  computeColorPageDigest,
  computeColorStyleDigest,
  normalizeHexInput,
  paginateColorRoleOptions,
  parseColorRoleSettings,
  resolveRoleColorData,
  type ColorRoleGroupPage,
} from '../../shared/color-roles';
import {
  buildColorRoleInventory,
  groupFromRows,
  listColorGroups,
  readColorGroup,
  readColorGroupPages,
} from '../lib/color-roles';
import { renderColorPalettePageWebp } from '../lib/color-palette-render';
import { planColorRolePlacement } from '../lib/color-role-placement';
import { sortRoles } from '../lib/discord-role-operation';
import { sha256Hex } from '../lib/crypto';
import {
  createDiscordBotMessage,
  createDiscordGuildRole,
  deleteDiscordBotMessage,
  deleteDiscordBotReactions,
  editDiscordBotMessage,
  fetchDiscordGuildLiveContext,
  type FetchLike,
} from '../lib/discord-api';
import { ensureGuildParentRow } from '../lib/embeds-store';
import {
  errorResponse,
  isInteractionsConfigured,
  jsonResponse,
  verifyCsrfHeader,
  verifySameOrigin,
} from '../lib/http';
import { ownedReactionMessage } from '../lib/reaction-roles';
import { newPanelKey, panelDiscordFetch } from '../lib/role-panels';
import { FULL_DISCORD_PERMISSIONS as bits } from '../lib/roles';
import type { Env } from '../types';
import { resolveAuthenticatedSession } from './auth';
import { authorizeGuildLive } from './guilds';

function encodeBase64(bytes: Uint8Array): string {
  let binary = '';
  for (let i = 0; i < bytes.length; i++) {
    binary += String.fromCharCode(bytes[i]);
  }
  return btoa(binary);
}

const maxColorRoleBodyBytes = 48_000;
async function readColorRoleBody(request: Request): Promise<{ text?: string; tooLarge?: boolean }> {
  const reader = request.body?.getReader();
  if (!reader) return {};
  const decoder = new TextDecoder('utf-8', { fatal: true, ignoreBOM: false });
  let size = 0;
  let text = '';
  try {
    for (;;) {
      const { value, done } = await reader.read();
      if (done) return { text: text + decoder.decode() };
      size += value.byteLength;
      if (size > maxColorRoleBodyBytes) return { tooLarge: true };
      text += decoder.decode(value, { stream: true });
    }
  } catch {
    return {};
  } finally {
    await reader.cancel().catch(() => {});
  }
}

const reactionGateway = {
  ready: false,
  note: 'Reactions are not supported for Color Roles by the current Gateway. Use Buttons or Dropdown.',
};

/** Locate a previously accepted, bot-authored page after an unconfirmed POST.
 * Match its exact group, page and attempt revision, not a title or attachment. */
async function recoverColorRolePage(env: Env, fetcher: FetchLike, args: {
  channelId: string; groupId: string; pageIndex: number; pending: string;
}): Promise<string | null> {
  const revision = /^pending:([a-f0-9]{32}):[a-f0-9]{64}$/.exec(args.pending)?.[1];
  if (!revision || !env.DISCORD_CLIENT_ID) return null;
  const response = await panelDiscordFetch(env, fetcher, '/channels/' + args.channelId + '/messages?limit=50');
  if (!response?.ok) return null;
  const messages: unknown = await response.json().catch(() => null);
  if (!Array.isArray(messages)) return null;
  const prefix = 'icr:' + args.groupId + ':' + revision + ':' + args.pageIndex + ':';
  const matchesControls = (value: unknown, depth: number): boolean => {
    if (depth > 3 || !Array.isArray(value) || value.length > 40) return false;
    return value.some(item => {
      if (!item || typeof item !== 'object') return false;
      const control = item as { custom_id?: unknown; components?: unknown };
      return (typeof control.custom_id === 'string' && control.custom_id.startsWith(prefix)) ||
        matchesControls(control.components, depth + 1);
    });
  };
  const matching = messages.slice(0, 50).filter((message: unknown): message is { id: string } => {
    const candidate = message as { id?: unknown; components?: unknown } | null;
    return colorRoleSnowflake(candidate?.id) &&
      Boolean(ownedReactionMessage(message, env.DISCORD_CLIENT_ID!, args.channelId, candidate.id)) &&
      matchesControls(candidate.components, 0);
  });
  return matching.length === 1 ? matching[0].id : null;
}

export async function handleColorRoles(
  request: Request,
  env: Env,
  guildId: string,
  fetcher: FetchLike = fetch,
): Promise<Response> {
  if (!colorRoleSnowflake(guildId)) return errorResponse(400, 'Invalid server ID.', 'INVALID_GUILD_ID');
  if (request.method !== 'GET' && request.method !== 'POST') return errorResponse(405, 'Method not allowed.', 'METHOD_NOT_ALLOWED');
  const auth = await resolveAuthenticatedSession(request, env);
  if (!auth) return errorResponse(401, 'Sign in to continue.', 'UNAUTHENTICATED');
  if (request.method === 'POST' && (!verifySameOrigin(request, env) || !(await verifyCsrfHeader(request, auth.session.csrf_token_hash)))) {
    return errorResponse(403, 'Request verification failed.', 'REQUEST_VERIFICATION_FAILED');
  }
  const access = await authorizeGuildLive(auth, env, guildId, fetcher);
  if (!access.ok) return access.response;
  if (!access.guild.owner) {
    return errorResponse(403, 'Only the server owner can manage color roles.', 'OWNER_REQUIRED');
  }

  const now = Date.now();
  if (request.method === 'GET') {
    const [groups, live] = await Promise.all([
      listColorGroups(env.DB, guildId),
      fetchDiscordGuildLiveContext(env, guildId, null, null, fetcher),
    ]);
    const inventory = buildColorRoleInventory({
      live,
      guildId,
      ownerId: auth.session.user_id,
      botId: env.DISCORD_CLIENT_ID,
      reactionGatewayReady: reactionGateway.ready,
      reactionGatewayNote: reactionGateway.note,
    });
    return jsonResponse({ groups, inventory });
  }

  const read = await readColorRoleBody(request);
  if (read.tooLarge) return errorResponse(413, 'Color role request is too large.', 'COLOR_ROLES_TOO_LARGE');
  let body: {
    action?: unknown;
    id?: unknown;
    revision?: unknown;
    settings?: unknown;
    pageIndex?: unknown;
    roles?: unknown;
    placementAfterRoleId?: unknown;
    adopt?: unknown;
  } | null;
  try {
    body = read.text ? JSON.parse(read.text) : null;
  } catch {
    body = null;
  }

  const action = body?.action;
  if (!body || !['save', 'publish', 'disable', 'render-preview', 'create-roles', 'adopt-colors'].includes(String(action))) {
    return errorResponse(400, 'Invalid color roles request.', 'INVALID_COLOR_ROLE_REQUEST');
  }

  // 1. On-demand WebP preview render (no D1 write, no Discord call)
  if (action === 'render-preview') {
    const settings = parseColorRoleSettings(body.settings);
    if (!settings) {
      return errorResponse(400, 'Complete color role settings before rendering a preview image.', 'INVALID_COLOR_ROLE_SETTINGS');
    }
    const pageIndex = typeof body.pageIndex === 'number' && Number.isInteger(body.pageIndex) && body.pageIndex >= 0
      ? body.pageIndex
      : 0;
    const pages = paginateColorRoleOptions(settings.options, settings.transportMode, settings.paletteStyle);
    if (pageIndex >= pages.length) {
      return errorResponse(400, 'Preview page index is out of range.', 'INVALID_PAGE_INDEX');
    }
    const rendered = await renderColorPalettePageWebp({ settings, pageIndex });
    return jsonResponse({
      pageIndex,
      width: rendered.width,
      height: rendered.height,
      contentType: 'image/webp',
      base64: encodeBase64(rendered.bytes),
    });
  }

  // 2. Explicit batch creation of neutral color roles
  if (action === 'create-roles') {
    if (!Array.isArray(body.roles) || body.roles.length === 0 || body.roles.length > 25) {
      return errorResponse(400, 'Choose between 1 and 25 roles to create.', 'INVALID_ROLE_CREATE_LIST');
    }
    const requested: Array<{ name: string; colorHex: string; colorInt: number }> = [];
    const seenNames = new Set<string>();
    for (const item of body.roles) {
      if (!item || typeof item !== 'object' || Array.isArray(item)) {
        return errorResponse(400, 'Invalid role entry.', 'INVALID_ROLE_CREATE_LIST');
      }
      const rawName = (item as { name?: unknown }).name;
      const rawHex = (item as { colorHex?: unknown }).colorHex;
      if (typeof rawName !== 'string' || !rawName.trim() || rawName.trim().length > 100) {
        return errorResponse(400, 'Each role needs a name between 1 and 100 characters.', 'INVALID_ROLE_NAME');
      }
      const cleanName = rawName.trim();
      const lower = cleanName.toLowerCase();
      if (seenNames.has(lower)) {
        return errorResponse(400, `Duplicate role name "${cleanName}" in batch.`, 'DUPLICATE_ROLE_NAME');
      }
      seenNames.add(lower);
      const hex = normalizeHexInput(rawHex);
      if (!hex) {
        return errorResponse(400, `Invalid hex color for role "${cleanName}".`, 'INVALID_ROLE_COLOR');
      }
      const colorInt = Number.parseInt(hex.slice(1), 16);
      if (colorInt <= 0) {
        return errorResponse(
          400,
          `Role "${cleanName}" uses #000000, which Discord treats as no color. Choose #010101 or another visible color.`,
          'ZERO_ROLE_COLOR',
        );
      }
      requested.push({ name: cleanName, colorHex: hex, colorInt });
    }

    const live = await fetchDiscordGuildLiveContext(env, guildId, null, null, fetcher);
    const inventory = buildColorRoleInventory({
      live,
      guildId,
      ownerId: auth.session.user_id,
      botId: env.DISCORD_CLIENT_ID,
      reactionGatewayReady: reactionGateway.ready,
      reactionGatewayNote: reactionGateway.note,
    });
    if (!inventory || !live.guild || !live.botMember) {
      return errorResponse(503, 'Could not verify Discord server permissions before creating roles.', 'DISCORD_UNAVAILABLE');
    }
    const everyone = live.guild.roles.find((r) => r.id === guildId);
    const botBits = live.botMember.roles.reduce(
      (acc, id) => acc | BigInt(live.guild!.roles.find((r) => r.id === id)?.permissions ?? '0'),
      BigInt(everyone?.permissions ?? '0'),
    );
    if ((botBits & (bits.ADMINISTRATOR | bits.MANAGE_ROLES)) === 0n) {
      return errorResponse(403, 'Intendant needs Manage Roles in Discord to create color roles.', 'MISSING_MANAGE_ROLES');
    }

    const anchor = body.placementAfterRoleId;
    if (anchor !== undefined && (!colorRoleSnowflake(anchor) || !inventory.placementAnchors?.some(role => role.id === anchor))) {
      return errorResponse(400, 'Choose a placement role at or below Intendant’s top role, or leave placement at Discord default.', 'COLOR_ROLE_PLACEMENT_INVALID');
    }
    const existingNames = new Set(live.guild.roles.map((r) => r.name.trim().toLowerCase()));
    const conflicting = requested.filter((r) => existingNames.has(r.name.toLowerCase()));
    if (conflicting.length > 0) {
      return errorResponse(
        409,
        `Existing role name conflict: ${conflicting.map((c) => c.name).join(', ')}. Uncheck or rename conflicting items rather than replacing existing roles.`,
        'ROLE_NAME_CONFLICT',
      );
    }

    const created: Array<{
      id: string;
      name: string;
      position: number;
      colorHex: string | null;
      assignable: boolean;
    }> = [];
    const failed: Array<{ name: string; error: string }> = [];

    for (let i = 0; i < requested.length; i++) {
      const target = requested[i];
      const result = await createDiscordGuildRole(
        env,
        {
          guildId,
          name: target.name,
          colorInt: target.colorInt,
          auditReason: `Intendant color role preset setup by ${auth.session.user_id}`,
        },
        fetcher,
      );
      if (!result.ok) {
        failed.push({ name: target.name, error: result.error });
        // Stop cleanly on rate limit, permission loss, or ambiguous outcome so no duplicates are sent.
        return jsonResponse(
          {
            created,
            failed,
            stoppedEarly: true,
            remainingCount: requested.length - i - 1,
            error: result.error,
            ...(anchor && created.length ? { warnings: ['Placement was skipped because not all roles were created. Move the roles already created in Server Operations → Role order.'] } : {}),
          },
          { status: result.statusCode === 429 ? 429 : created.length > 0 ? 207 : result.statusCode },
        );
      }
      const resolved = resolveRoleColorData(result.role);
      created.push({
        id: result.role.id,
        name: result.role.name,
        position: result.role.position,
        colorHex: resolved.colorHex ?? target.colorHex,
        assignable: true,
      });
    }

    const warnings: string[] = [];
    if (typeof anchor === 'string') {
      // Recheck the owner, bot access, anchor and the entire hierarchy after all creation calls.
      const current = await fetchDiscordGuildLiveContext(env, guildId, null, null, fetcher);
      const currentInventory = buildColorRoleInventory({ live: current, guildId, ownerId: auth.session.user_id, botId: env.DISCORD_CLIENT_ID,
        reactionGatewayReady: reactionGateway.ready, reactionGatewayNote: reactionGateway.note });
      const roles = sortRoles(guildId, current.guild?.roles);
      const previous = sortRoles(guildId, live.guild.roles);
      const ids = created.map(role => role.id);
      const original = roles?.filter(role => !ids.includes(role.id));
      const matches = previous && original && previous.length === original.length && previous.every((role, i) => role.id === original[i].id);
      const plan = currentInventory?.placementAnchors?.some(role => role.id === anchor) && matches && roles && current.botMember &&
        ids.every(id => currentInventory.roles.some(role => role.id === id && role.assignable))
        ? planColorRolePlacement(roles, guildId, current.botMember.roles, anchor, ids) : null;
      if (!plan) {
        warnings.push('Roles were created, but Intendant could not safely place them below the selected role. Select and move them in Server Operations → Role order.');
      } else {
        const response = plan.patch.length ? await panelDiscordFetch(env, fetcher, `/guilds/${guildId}/roles`, {
          method: 'PATCH',
          headers: { 'Content-Type': 'application/json', 'X-Audit-Log-Reason': 'Intendant color role preset placement' },
          body: JSON.stringify(plan.patch),
        }) : null;
        const after = !plan.patch.length ? roles : response?.ok ? sortRoles(guildId, await response.json().catch(() => null)) : null;
        if (after?.length === plan.expectedIds.length && after.every((role, index) => role.id === plan.expectedIds[index])) {
          for (const role of created) role.position = after.find(item => item.id === role.id)!.position;
        } else {
          warnings.push('Roles were created, but Discord did not confirm their exact order. Reload Server Operations → Role order before moving them again.');
        }
      }
    }
    return jsonResponse({ created, failed: [], stoppedEarly: false, remainingCount: 0, ...(warnings.length ? { warnings } : {}) });
  }

  // Validate group ID & optimistic concurrency revision for save/publish/disable
  if (body.id != null && (!colorRoleKey(body.id) || !colorRoleKey(body.revision))) {
    return errorResponse(400, 'Invalid color group identifier.', 'INVALID_COLOR_GROUP_ID');
  }
  if (action === 'publish' && body.id == null) {
    return errorResponse(409, 'Save the draft before publishing to Discord.', 'COLOR_GROUP_DRAFT_REQUIRED');
  }

  const groupId = typeof body.id === 'string' ? body.id : newPanelKey();
  const previous = body.id != null ? await readColorGroup(env.DB, guildId, groupId) : null;
  const previousPages = body.id != null ? await readColorGroupPages(env.DB, guildId, groupId) : [];
  const conflict = () => errorResponse(409, 'This color group changed. Reload before trying again.', 'COLOR_GROUP_CONFLICT');
  if (body.id != null && (!previous || previous.revision !== body.revision || previous.publishing_until > now)) {
    return conflict();
  }

  // Change ownership of the configured color options without reposting or
  // changing message custom IDs. Only the verified server owner can do this.
  if (action === 'adopt-colors') {
    if (!previous || !previousPages.some(page => page.message_id) || typeof body.adopt !== 'boolean') {
      return errorResponse(400, 'Choose a posted color picker first.', 'COLOR_GROUP_PUBLISHED_REQUIRED');
    }
    const group = groupFromRows(previous, previousPages);
    if (!group) return conflict();
    const adoptedRoleIds = body.adopt ? group.options.map(option => option.roleId) : [];
    const updated = await env.DB.prepare(
      "UPDATE color_role_groups SET settings_json=json_set(settings_json, '$.adoptedRoleIds', json(?)), updated_by=?, updated_at=? " +
      'WHERE guild_id=? AND id=? AND revision=? AND publishing_until<=? AND settings_json=?',
    ).bind(JSON.stringify(adoptedRoleIds), auth.session.user_id, now, guildId, groupId, previous.revision, now, previous.settings_json).run();
    if (!updated.meta.changes) return conflict();
    return jsonResponse({ group: { ...group, adoptedRoleIds } });
  }

  // 3. Disable action (invalidates revision immediately even if Discord unreachable)
  if (action === 'disable') {
    if (!previous) return conflict();
    const disableRevision = newPanelKey();
    const lock = newPanelKey();
    const locked = await env.DB.prepare(
      `UPDATE color_role_groups SET enabled=0,revision=?,publishing_key=?,publishing_until=?,updated_by=?,updated_at=?
       WHERE guild_id=? AND id=? AND revision=? AND publishing_until<=? AND settings_json=?`,
    )
      .bind(disableRevision, lock, now + 30_000, auth.session.user_id, now, guildId, groupId, previous.revision, now, previous.settings_json)
      .run();
    if (!locked.meta.changes) return conflict();

    const group = groupFromRows(previous, previousPages);
    let controlsRemoved = true;
    try {
      if (group && env.DISCORD_CLIENT_ID) {
        const disabledPages = paginateColorRoleOptions(group.options, group.transportMode, group.paletteStyle);
        for (const oldPage of previousPages) {
          if (!oldPage.message_id) continue;
          const msgPath = `/channels/${previous.channel_id}/messages/${oldPage.message_id}`;
          const found = await panelDiscordFetch(env, fetcher, msgPath);
          const owned = found?.ok && ownedReactionMessage(await found.json().catch(() => null), env.DISCORD_CLIENT_ID, previous.channel_id, oldPage.message_id);
          if (!owned) {
            controlsRemoved = false;
            continue;
          }
          const pausedPayload = disabledPages[oldPage.page_index]
            ? buildColorRolePageMessage({
                settings: group,
                groupId,
                revision: disableRevision,
                pageIndex: oldPage.page_index,
                disabled: true,
              }).payload
            : { flags: 1 << 15, components: [{ type: 10, content: '*This color picker has been paused.*' }] };
          const patched = await panelDiscordFetch(env, fetcher, msgPath, {
            method: 'PATCH',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ ...pausedPayload, allowed_mentions: { parse: [] } }),
          });
          if (!patched?.ok) controlsRemoved = false;
          if (group.transportMode === 'reactions') {
            const cleared = await deleteDiscordBotReactions(env, { channelId: previous.channel_id, messageId: oldPage.message_id }, fetcher);
            if (!cleared) controlsRemoved = false;
          }
        }
      } else {
        controlsRemoved = false;
      }
    } finally {
      await releasePublishLock(env.DB, guildId, groupId, lock);
    }
    return jsonResponse({
      group: group ? { ...group, enabled: false, revision: disableRevision } : null,
      controlsRemoved,
    });
  }

  // 4. Save / Publish validation
  const parsedSettings = parseColorRoleSettings(body.settings);
  if (!parsedSettings) {
    return errorResponse(
      400,
      'Enter a title and choose distinct color roles (with unique emojis in Reaction mode).',
      'INVALID_COLOR_ROLE_SETTINGS',
    );
  }
  const approved = new Set(previous ? groupFromRows(previous, previousPages)?.adoptedRoleIds ?? [] : []);
  let settings: ColorRoleGroupSettings = {
    ...parsedSettings,
    adoptedRoleIds: parsedSettings.options.filter(option => approved.has(option.roleId)).map(option => option.roleId),
  };
  if (previousPages.some((p) => p.message_id || p.content_hash.startsWith('pending:')) && previous && previous.channel_id !== settings.channelId) {
    return errorResponse(400, 'Create another color group to post in a different channel.', 'COLOR_CHANNEL_FIXED');
  }
  if (action === 'save' && previousPages.some((p) => p.message_id || p.content_hash.startsWith('pending:'))) {
    return errorResponse(409, 'Use Update messages to save changes to a posted color picker.', 'COLOR_GROUP_PUBLISHED');
  }
  if (action === 'publish' && settings.transportMode === 'reactions') {
    return errorResponse(409, reactionGateway.note, 'REACTION_GATEWAY_UNAVAILABLE');
  }
  if (action === 'publish' && !settings.channelId) {
    return errorResponse(400, 'Choose a Discord channel before publishing. You can save a draft without one.', 'COLOR_CHANNEL_REQUIRED');
  }
  if (action === 'publish' && !isInteractionsConfigured(env)) {
    return errorResponse(409, 'Discord interactions are not configured on this server.', 'INTERACTIONS_NOT_CONFIGURED');
  }

  const [live, applicationResponse] = await Promise.all([
    fetchDiscordGuildLiveContext(env, guildId, null, null, fetcher),
    action === 'publish' ? panelDiscordFetch(env, fetcher, '/applications/@me') : null,
  ]);
  if (action === 'publish') {
    if (!applicationResponse?.ok) return errorResponse(503, 'Could not verify the Discord interaction endpoint. Try again before publishing.', 'INTERACTION_DELIVERY_UNVERIFIED');
    const application = (await applicationResponse.json().catch(() => null)) as { id?: unknown; interactions_endpoint_url?: unknown } | null;
    if (!application || !env.DISCORD_CLIENT_ID || application.id !== env.DISCORD_CLIENT_ID) return errorResponse(409, 'The configured Discord bot does not match this application.', 'INTERACTION_APPLICATION_MISMATCH');
    let endpoint: URL | null = null;
    try { if (typeof application.interactions_endpoint_url === 'string') endpoint = new URL(application.interactions_endpoint_url); } catch { /* invalid URL */ }
    if (!endpoint || endpoint.protocol !== 'https:' || endpoint.pathname !== '/interactions' || endpoint.username || endpoint.password || endpoint.search || endpoint.hash) {
      return errorResponse(409, 'Set Intendant’s HTTPS /interactions endpoint in the Discord Developer Portal before publishing. Otherwise the picker cannot receive selections.', 'INTERACTION_ENDPOINT_MISSING');
    }
  }
  const inventory = buildColorRoleInventory({
    live,
    guildId,
    ownerId: auth.session.user_id,
    botId: env.DISCORD_CLIENT_ID,
    reactionGatewayReady: reactionGateway.ready,
    reactionGatewayNote: reactionGateway.note,
  });

  if (!inventory || !env.DISCORD_CLIENT_ID) {
    return errorResponse(503, 'Could not verify server channels and roles with Discord.', 'DISCORD_UNAVAILABLE');
  }
  if (settings.channelId && !inventory.channels.some((ch) => ch.id === settings.channelId)) {
    return errorResponse(400, 'Choose a verified text or announcement channel where Intendant can send messages, embed links, attach the palette, and read message history.', 'COLOR_CHANNEL_UNVERIFIED');
  }

  const roleById = new Map(inventory.roles.map((r) => [r.id, r]));
  const unassignable = settings.options.filter((opt) => !roleById.get(opt.roleId)?.assignable);
  if (unassignable.length > 0) {
    return errorResponse(
      400,
      `These roles cannot be assigned by Intendant: ${unassignable.map((u) => u.label).join(', ')}. Ensure they sit below Intendant’s top role, have no extra permissions, and are not managed.`,
      'UNASSIGNABLE_COLOR_ROLES',
    );
  }

  if (action === 'publish') {
    if (!inventory.canReadAuditLog) {
      return errorResponse(400, 'Intendant needs View Audit Log to preserve moderator-assigned roles safely.', 'COLOR_AUDIT_PERMISSION');
    }
  }

  // The palette represents Discord role colors, never a stale draft snapshot.
  settings = { ...settings, options: settings.options.map(option => {
    const role = roleById.get(option.roleId)!;
    return { ...option, colorHexSnapshot: role.colorHex, roleColorStyle: role.roleColorStyle };
  }) };
  const revision = newPanelKey();
  const styleHash = await sha256Hex(computeColorStyleDigest(settings));
  const settingsJson = JSON.stringify(settings);

  if (!previous) {
    await ensureGuildParentRow(env.DB, guildId, access.guild.name, access.guild.icon ?? null, new Date(now).toISOString());
    const inserted = await env.DB.prepare(
      `INSERT INTO color_role_groups(guild_id,id,channel_id,revision,settings_json,style_hash,enabled,updated_by,updated_at)
       SELECT ?,?,?,?,?,?,0,?,? WHERE (SELECT COUNT(*) FROM color_role_groups WHERE guild_id=?) < ?`,
    )
      .bind(guildId, groupId, settings.channelId, revision, settingsJson, styleHash, auth.session.user_id, now, guildId, COLOR_ROLE_GROUP_LIMIT)
      .run();
    if (!inserted.meta.changes) {
      return errorResponse(409, `This server already has ${COLOR_ROLE_GROUP_LIMIT} color role groups.`, 'COLOR_GROUP_LIMIT');
    }
  }

  if (action === 'save') {
    if (previous) {
      const updated = await env.DB.prepare(
        `UPDATE color_role_groups SET channel_id=?,revision=?,settings_json=?,style_hash=?,updated_by=?,updated_at=?
         WHERE guild_id=? AND id=? AND revision=? AND publishing_until<=? AND settings_json=?`,
      )
        .bind(settings.channelId, revision, settingsJson, styleHash, auth.session.user_id, now, guildId, groupId, previous.revision, now, previous.settings_json)
        .run();
      if (!updated.meta.changes) return conflict();
    }
    return jsonResponse({
      group: {
        ...settings,
        id: groupId,
        revision,
        styleHash,
        enabled: false,
        pages: [],
        updatedAt: now,
      },
    });
  }

  // Publish / update all paginated messages
  const lock = newPanelKey();
  const claimed = await env.DB.prepare(
    `UPDATE color_role_groups SET enabled=0,publishing_key=?,publishing_until=?
     WHERE guild_id=? AND id=? AND revision=? AND publishing_until<=? AND settings_json=?`,
  )
    .bind(lock, now + 45_000, guildId, groupId, previous?.revision ?? revision, now, previous?.settings_json ?? settingsJson)
    .run();
  if (!claimed.meta.changes) return conflict();

  async function renewPublishLock() {
    const time = Date.now();
    const held = await env.DB.prepare(
      'UPDATE color_role_groups SET publishing_until=? WHERE guild_id=? AND id=? AND publishing_key=? AND publishing_until>?',
    ).bind(time + 45_000, guildId, groupId, lock, time).run();
    return held.meta.changes === 1;
  }

  const updatedPages: ColorRoleGroupPage[] = [];
  const warnings: string[] = [];

  try {
    const pages = paginateColorRoleOptions(settings.options, settings.transportMode, settings.paletteStyle);
    const showAll = settings.showAllCards === true && pages.length > 1;
    const onePost = (settings.privatePaging || showAll) && pages.length > 1;
    for (let pageIndex = 0; pageIndex < (onePost ? 1 : pages.length); pageIndex++) {
      const built = showAll ? buildColorRoleAllCardsMessage(settings, groupId, revision) : buildColorRolePageMessage({
        settings,
        groupId,
        revision,
        pageIndex,
        ...(onePost ? { display: { style: 'public' as const } } : {}),
      });
      const contentHash = await sha256Hex(computeColorPageDigest({ settings, pageIndex }));
      const webp = await renderColorPalettePageWebp({ settings, pageIndex });
      const existingPage = previousPages.find((p) => p.page_index === pageIndex);
      let existingMessageId = existingPage?.message_id ?? null;
      if (!existingMessageId && existingPage?.content_hash.startsWith('pending:')) {
        existingMessageId = await recoverColorRolePage(env, fetcher, {
          channelId: settings.channelId, groupId, pageIndex, pending: existingPage.content_hash,
        });
        if (!existingMessageId) {
          return errorResponse(409, 'Discord did not confirm the earlier Page ' + (pageIndex + 1) +
            ' post and it could not be located. Nothing was reposted. The picker remains paused.', 'COLOR_MESSAGE_UNCONFIRMED');
        }
      }

      if (existingMessageId) {
        const msgResp = await panelDiscordFetch(env, fetcher, `/channels/${settings.channelId}/messages/${existingMessageId}`);
        if (!msgResp) {
          return errorResponse(502, `Could not verify existing Page ${pageIndex + 1} message in Discord.`, 'COLOR_MESSAGE_UNREACHABLE');
        }
        if (msgResp.status === 404) {
          const detail = (await msgResp.json().catch(() => null)) as { code?: number } | null;
          if (detail?.code === 10008) {
            existingMessageId = null;
          } else {
            return errorResponse(404, 'The selected channel no longer exists.', 'COLOR_CHANNEL_MISSING');
          }
        } else if (!msgResp.ok || !ownedReactionMessage(await msgResp.json().catch(() => null), env.DISCORD_CLIENT_ID, settings.channelId, existingMessageId)) {
          return errorResponse(409, `Existing Page ${pageIndex + 1} message is not owned by Intendant. The picker is paused.`, 'COLOR_MESSAGE_NOT_OWNED');
        }
      }

      const attachments = [{ filename: colorPageAttachmentName(pageIndex), contentType: 'image/webp', bytes: webp.bytes }];
      if (onePost) {
        for (let index = 1; index < pages.length; index++) {
          const image = await renderColorPalettePageWebp({ settings, pageIndex: index });
          attachments.push({ filename: colorPageAttachmentName(index), contentType: 'image/webp', bytes: image.bytes });
        }
      }
      if (!(await renewPublishLock())) return conflict();
      if (!existingMessageId) {
        const pending = await env.DB.prepare(
          'INSERT INTO color_role_pages(guild_id,group_id,page_index,message_id,attachment_name,content_hash) ' +
          'SELECT guild_id,id,?,NULL,?,? FROM color_role_groups WHERE guild_id=? AND id=? AND publishing_key=? ' +
          'ON CONFLICT(guild_id,group_id,page_index) DO UPDATE SET message_id=NULL,attachment_name=excluded.attachment_name,content_hash=excluded.content_hash',
        ).bind(pageIndex, built.attachmentName, 'pending:' + revision + ':' + contentHash, guildId, groupId, lock).run();
        if (!pending.meta.changes) return conflict();
      }
      const sendResult = existingMessageId
        ? await editDiscordBotMessage(
            env,
            {
              targetChannelOrThreadId: settings.channelId,
              messageId: existingMessageId,
              payload: built.payload,
              allowedRoleIds: [],
              attachments,
            },
            fetcher,
          )
        : await createDiscordBotMessage(
            env,
            {
              targetChannelOrThreadId: settings.channelId,
              payload: {
                ...built.payload,
                nonce: `${groupId.slice(0, 16)}_${pageIndex}_${revision.slice(0, 6)}`,
                enforce_nonce: true,
              },
              allowedRoleIds: [],
              attachments,
            },
            fetcher,
          );

      if (!sendResult.ok) {
        if (!existingMessageId && (sendResult.kind === 'rate_limited' || sendResult.kind === 'blocked_permissions' ||
          (sendResult.statusCode >= 400 && sendResult.statusCode < 500 && sendResult.kind !== 'ambiguous'))) {
          await env.DB.prepare(
            'DELETE FROM color_role_pages WHERE guild_id=? AND group_id=? AND page_index=? AND content_hash=? AND message_id IS NULL',
          ).bind(guildId, groupId, pageIndex, 'pending:' + revision + ':' + contentHash).run();
        }
        const status = sendResult.kind === 'rate_limited' ? 429 : sendResult.kind === 'blocked_permissions' ? 403 : 502;
        return errorResponse(status, 'Page ' + (pageIndex + 1) + ' failed: ' + sendResult.error +
          ' The picker is paused. Reload it before retrying.', sendResult.errorCode);
      }

      const finalMsgId = sendResult.messageId;
      const stored = await env.DB.prepare(
        'INSERT INTO color_role_pages(guild_id,group_id,page_index,message_id,attachment_name,content_hash) ' +
        'SELECT guild_id,id,?,?,?,? FROM color_role_groups WHERE guild_id=? AND id=? AND publishing_key=? ' +
        'ON CONFLICT(guild_id,group_id,page_index) DO UPDATE SET message_id=excluded.message_id,attachment_name=excluded.attachment_name,content_hash=excluded.content_hash',
      ).bind(pageIndex, finalMsgId, built.attachmentName, contentHash, guildId, groupId, lock).run();
      if (!stored.meta.changes) return conflict();

      updatedPages.push({
        pageIndex,
        messageId: finalMsgId,
        attachmentName: built.attachmentName,
        contentHash,
      });

    }

    // Remove overflow pages if palette shrank
    for (const stalePage of previousPages.filter((p) => p.page_index >= (onePost ? 1 : pages.length))) {
      if (!await renewPublishLock()) return conflict();
      let staleId = stalePage.message_id;
      if (!staleId && stalePage.content_hash.startsWith('pending:')) {
        staleId = await recoverColorRolePage(env, fetcher, {
          channelId: settings.channelId, groupId, pageIndex: stalePage.page_index, pending: stalePage.content_hash,
        });
        if (!staleId) {
          warnings.push('Unused Page ' + (stalePage.page_index + 1) + ' has an unconfirmed Discord post. Its record was kept.');
          continue;
        }
      }
      if (staleId) {
        const found = await panelDiscordFetch(env, fetcher, '/channels/' + settings.channelId + '/messages/' + staleId);
        const detail = await found?.json().catch(() => null) as { code?: number } | null;
        if (found?.status === 404 && detail?.code === 10008) {
          // Discord proved it is already gone.
        } else if (found?.ok && ownedReactionMessage(detail, env.DISCORD_CLIENT_ID, settings.channelId, staleId)) {
          const deleted = await deleteDiscordBotMessage(env, { targetChannelOrThreadId: settings.channelId, messageId: staleId }, fetcher);
          if (!deleted.ok) {
            warnings.push('Could not remove unused Page ' + (stalePage.page_index + 1) + '. Its record was kept.');
            continue;
          }
        } else {
          warnings.push('Could not verify ownership of unused Page ' + (stalePage.page_index + 1) + '. It was not removed.');
          continue;
        }
      }
      await env.DB.prepare(
        'DELETE FROM color_role_pages WHERE guild_id=? AND group_id=? AND page_index=? ' +
        'AND EXISTS (SELECT 1 FROM color_role_groups WHERE guild_id=? AND id=? AND publishing_key=?)',
      ).bind(guildId, groupId, stalePage.page_index, guildId, groupId, lock).run();
    }

    const done = await env.DB.prepare(
      `UPDATE color_role_groups
       SET channel_id=?,revision=?,settings_json=?,style_hash=?,enabled=1,publishing_key=NULL,publishing_until=0,updated_by=?,updated_at=?
       WHERE guild_id=? AND id=? AND publishing_key=?`,
    )
      .bind(settings.channelId, revision, settingsJson, styleHash, auth.session.user_id, now, guildId, groupId, lock)
      .run();
    if (!done.meta.changes) return conflict();

    return jsonResponse({
      group: {
        ...settings,
        id: groupId,
        revision,
        styleHash,
        enabled: true,
        pages: updatedPages,
        updatedAt: now,
      },
      warnings,
    });
  } finally {
    await releasePublishLock(env.DB, guildId, groupId, lock);
  }
}

function releasePublishLock(db: D1Database, guildId: string, id: string, lock: string) {
  return db
    .prepare('UPDATE color_role_groups SET publishing_key=NULL,publishing_until=0 WHERE guild_id=? AND id=? AND publishing_key=?')
    .bind(guildId, id, lock)
    .run();
}
