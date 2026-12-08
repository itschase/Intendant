import {
  buildColorRolePageMessage,
  COLOR_ROLE_GROUP_LIMIT,
  colorPageAttachmentName,
  colorRoleKey,
  colorRoleSnowflake,
  computeColorPageDigest,
  computeColorStyleDigest,
  emojiToDiscordReactionPathSegment,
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
import { sha256Hex } from '../lib/crypto';
import {
  createDiscordBotMessage,
  createDiscordGuildRole,
  deleteDiscordBotMessage,
  deleteDiscordBotReactions,
  editDiscordBotMessage,
  fetchDiscordGuildLiveContext,
  putDiscordBotReaction,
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

async function readReactionGatewayStatus(env: Env, guildId: string) {
  if (env.COMMUNITY_REACTION_ROLES_ENABLED !== 'true') {
    return {
      ready: false,
      note: 'Emoji reactions require the External Gateway reaction intake flag (COMMUNITY_REACTION_ROLES_ENABLED) and an active Gateway host for this server. Buttons and Dropdown work immediately without the Gateway.',
    };
  }
  const intake = await env.DB.prepare('SELECT enabled FROM community_event_intake WHERE guild_id = ?')
    .bind(guildId)
    .first<{ enabled: number }>();
  if (intake?.enabled !== 1) {
    return {
      ready: false,
      note: 'Community Event Intake is disabled for this server, so Discord reaction events cannot reach Intendant. Enable Intake (Setup / Community Gateway) to publish Reaction mode, or use Buttons or Dropdown.',
    };
  }
  return {
    ready: true,
    note: 'External Gateway reaction intake is active for this server.',
  };
}

export async function handleColorRoles(
  request: Request,
  env: Env,
  guildId: string,
  fetcher: FetchLike = fetch,
): Promise<Response> {
  if (!colorRoleSnowflake(guildId)) return errorResponse(400, 'Invalid server ID.', 'INVALID_GUILD_ID');
  const auth = await resolveAuthenticatedSession(request, env);
  if (!auth) return errorResponse(401, 'Sign in to continue.', 'UNAUTHENTICATED');
  const access = await authorizeGuildLive(auth, env, guildId, fetcher);
  if (!access.ok) return access.response;
  if (!access.guild.owner) {
    return errorResponse(403, 'Only the server owner can manage color roles.', 'OWNER_REQUIRED');
  }

  const now = Date.now();
  if (request.method === 'GET') {
    const [groups, live, gateway] = await Promise.all([
      listColorGroups(env.DB, guildId),
      fetchDiscordGuildLiveContext(env, guildId, null, null, fetcher),
      readReactionGatewayStatus(env, guildId),
    ]);
    const inventory = buildColorRoleInventory({
      live,
      guildId,
      ownerId: auth.session.user_id,
      botId: env.DISCORD_CLIENT_ID,
      reactionGatewayReady: gateway.ready,
      reactionGatewayNote: gateway.note,
    });
    return jsonResponse({ groups, inventory });
  }

  if (request.method !== 'POST') return errorResponse(405, 'Method not allowed.', 'METHOD_NOT_ALLOWED');
  if (!verifySameOrigin(request, env) || !(await verifyCsrfHeader(request, auth.session.csrf_token_hash))) {
    return errorResponse(403, 'Request verification failed.', 'REQUEST_VERIFICATION_FAILED');
  }

  const raw = await request.text();
  if (raw.length > 48_000) return errorResponse(413, 'Color role request is too large.', 'COLOR_ROLES_TOO_LARGE');
  let body: {
    action?: unknown;
    id?: unknown;
    revision?: unknown;
    settings?: unknown;
    pageIndex?: unknown;
    roles?: unknown;
  } | null;
  try {
    body = JSON.parse(raw);
  } catch {
    body = null;
  }

  const action = body?.action;
  if (!body || !['save', 'publish', 'disable', 'render-preview', 'create-roles'].includes(String(action))) {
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
    const pages = paginateColorRoleOptions(settings.options, settings.transportMode);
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
    const gateway = await readReactionGatewayStatus(env, guildId);
    const inventory = buildColorRoleInventory({
      live,
      guildId,
      ownerId: auth.session.user_id,
      botId: env.DISCORD_CLIENT_ID,
      reactionGatewayReady: gateway.ready,
      reactionGatewayNote: gateway.note,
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

    return jsonResponse({ created, failed: [], stoppedEarly: false, remainingCount: 0 });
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

  // 3. Disable action (invalidates revision immediately even if Discord unreachable)
  if (action === 'disable') {
    if (!previous) return conflict();
    const disableRevision = newPanelKey();
    const lock = newPanelKey();
    const locked = await env.DB.prepare(
      `UPDATE color_role_groups SET enabled=0,revision=?,publishing_key=?,publishing_until=?,updated_by=?,updated_at=?
       WHERE guild_id=? AND id=? AND revision=? AND publishing_until<=?`,
    )
      .bind(disableRevision, lock, now + 30_000, auth.session.user_id, now, guildId, groupId, previous.revision, now)
      .run();
    if (!locked.meta.changes) return conflict();

    const group = groupFromRows(previous, previousPages);
    let controlsRemoved = true;
    try {
      if (group && env.DISCORD_CLIENT_ID) {
        const disabledPages = paginateColorRoleOptions(group.options, group.transportMode);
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
            : { flags: 0, content: '*This color picker has been paused.*', embeds: [], components: [] };
          const patched = await panelDiscordFetch(env, fetcher, msgPath, {
            method: 'PATCH',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ ...pausedPayload, allowed_mentions: { parse: [] } }),
          });
          if (!patched?.ok) controlsRemoved = false;
          if (group.transportMode === 'reactions') {
            await deleteDiscordBotReactions(env, { channelId: previous.channel_id, messageId: oldPage.message_id }, fetcher);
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
  const settings = parseColorRoleSettings(body.settings);
  if (!settings) {
    return errorResponse(
      400,
      'Choose a channel, a title, and distinct roles (with unique emojis in Reaction mode).',
      'INVALID_COLOR_ROLE_SETTINGS',
    );
  }
  if (previousPages.some((p) => p.message_id) && previous && previous.channel_id !== settings.channelId) {
    return errorResponse(400, 'Create another color group to post in a different channel.', 'COLOR_CHANNEL_FIXED');
  }
  if (action === 'save' && previousPages.some((p) => p.message_id)) {
    return errorResponse(409, 'Use Update messages to save changes to a posted color picker.', 'COLOR_GROUP_PUBLISHED');
  }
  if (action === 'publish' && settings.transportMode !== 'reactions' && !isInteractionsConfigured(env)) {
    return errorResponse(409, 'Discord interactions are not configured on this server.', 'INTERACTIONS_NOT_CONFIGURED');
  }

  const [live, gateway] = await Promise.all([
    fetchDiscordGuildLiveContext(env, guildId, null, null, fetcher),
    readReactionGatewayStatus(env, guildId),
  ]);
  const inventory = buildColorRoleInventory({
    live,
    guildId,
    ownerId: auth.session.user_id,
    botId: env.DISCORD_CLIENT_ID,
    reactionGatewayReady: gateway.ready,
    reactionGatewayNote: gateway.note,
  });

  if (!inventory || !env.DISCORD_CLIENT_ID) {
    return errorResponse(503, 'Could not verify server channels and roles with Discord.', 'DISCORD_UNAVAILABLE');
  }
  if (!inventory.channels.some((ch) => ch.id === settings.channelId)) {
    return errorResponse(400, 'Choose a verified text or announcement channel where Intendant can send and embed messages.', 'COLOR_CHANNEL_UNVERIFIED');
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
    if (settings.transportMode === 'reactions' && !inventory.reactionGatewayReady) {
      return errorResponse(409, inventory.reactionGatewayNote, 'REACTION_GATEWAY_UNAVAILABLE');
    }
  }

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
         WHERE guild_id=? AND id=? AND revision=? AND publishing_until<=?`,
      )
        .bind(settings.channelId, revision, settingsJson, styleHash, auth.session.user_id, now, guildId, groupId, previous.revision, now)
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
    `UPDATE color_role_groups SET publishing_key=?,publishing_until=?
     WHERE guild_id=? AND id=? AND revision=? AND publishing_until<=?`,
  )
    .bind(lock, now + 45_000, guildId, groupId, previous?.revision ?? revision, now)
    .run();
  if (!claimed.meta.changes) return conflict();

  const updatedPages: ColorRoleGroupPage[] = [];
  const warnings: string[] = [];

  try {
    const pages = paginateColorRoleOptions(settings.options, settings.transportMode);
    for (let pageIndex = 0; pageIndex < pages.length; pageIndex++) {
      const built = buildColorRolePageMessage({
        settings,
        groupId,
        revision,
        pageIndex,
      });
      const contentHash = await sha256Hex(computeColorPageDigest({ settings, pageIndex }));
      const webp = await renderColorPalettePageWebp({ settings, pageIndex });
      const existingPage = previousPages.find((p) => p.page_index === pageIndex);
      let existingMessageId = existingPage?.message_id ?? null;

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
          return errorResponse(409, `Existing Page ${pageIndex + 1} message is not owned by Intendant. No messages were sent.`, 'COLOR_MESSAGE_NOT_OWNED');
        }
      }

      const attachment = {
        filename: colorPageAttachmentName(pageIndex),
        contentType: 'image/webp',
        bytes: webp.bytes,
      };
      const sendResult = existingMessageId
        ? await editDiscordBotMessage(
            env,
            {
              targetChannelOrThreadId: settings.channelId,
              messageId: existingMessageId,
              payload: built.payload,
              allowedRoleIds: [],
              attachments: [attachment],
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
              attachments: [attachment],
            },
            fetcher,
          );

      if (!sendResult.ok) {
        const status = sendResult.kind === 'rate_limited' ? 429 : sendResult.kind === 'blocked_permissions' ? 403 : 502;
        return errorResponse(status, `Page ${pageIndex + 1} failed: ${sendResult.error}`, sendResult.errorCode);
      }

      const finalMsgId = sendResult.messageId;
      await env.DB.prepare(
        `INSERT INTO color_role_pages(guild_id,group_id,page_index,message_id,attachment_name,content_hash)
         VALUES (?,?,?,?,?,?)
         ON CONFLICT(guild_id,group_id,page_index) DO UPDATE SET
           message_id=excluded.message_id,
           attachment_name=excluded.attachment_name,
           content_hash=excluded.content_hash`,
      )
        .bind(guildId, groupId, pageIndex, finalMsgId, built.attachmentName, contentHash)
        .run();

      updatedPages.push({
        pageIndex,
        messageId: finalMsgId,
        attachmentName: built.attachmentName,
        contentHash,
      });

      if (settings.transportMode === 'reactions') {
        for (const opt of pages[pageIndex].options) {
          if (!opt.emoji) continue;
          const segment = emojiToDiscordReactionPathSegment(opt.emoji);
          if (!segment) continue;
          const seeded = await putDiscordBotReaction(
            env,
            { channelId: settings.channelId, messageId: finalMsgId, emojiSegment: segment },
            fetcher,
          );
          if (!seeded.ok) {
            warnings.push(
              seeded.status === 429
                ? `Reaction seeding paused on Page ${pageIndex + 1} (${opt.label}) due to Discord rate limit.`
                : `Could not add bot reaction ${opt.emoji} on Page ${pageIndex + 1} (HTTP ${seeded.status}). Verify Add Reactions permission.`,
            );
            break;
          }
        }
      }
    }

    // Remove overflow pages if palette shrank
    for (const stalePage of previousPages.filter((p) => p.page_index >= pages.length)) {
      if (stalePage.message_id) {
        const del = await deleteDiscordBotMessage(
          env,
          { targetChannelOrThreadId: settings.channelId, messageId: stalePage.message_id },
          fetcher,
        );
        if (!del.ok) {
          warnings.push(`Could not remove unused Page ${stalePage.page_index + 1} message (${stalePage.message_id}).`);
        }
      }
      await env.DB.prepare('DELETE FROM color_role_pages WHERE guild_id=? AND group_id=? AND page_index=?')
        .bind(guildId, groupId, stalePage.page_index)
        .run();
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
