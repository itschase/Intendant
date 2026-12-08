import { hasNeutralAutoRolePermissions } from '../../shared/auto-role-permissions';
import {
  COLOR_ROLE_GROUP_LIMIT,
  buildColorRolePageMessage,
  colorPageAttachmentName,
  paginateColorRoleOptions,
  colorRoleSnowflake,
  findHigherColoredRoleOverride,
  parseColorComponentCustomId,
  parseColorRoleSettings,
  planColorRoleSelection,
  resolveRoleColorData,
  type ColorRoleGroup,
  type ColorRoleGroupPage,
  type ColorRoleInventory,
  type ColorRoleInventoryRole,
} from '../../shared/color-roles';
import type { ReactionRoleEvent } from '../../shared/reaction-role-events';
import type { DiscordMember, Env } from '../types';
import { evaluateCommunityRoleChange } from './community-role-policy';
import { DISCORD_PERMISSIONS, fetchDiscordGuildLiveContext, type FetchLike } from './discord-api';
import { jsonResponse } from './http';
import { auditConfirmsGrant, panelDiscordFetch } from './role-panels';
import { compareRolesHighestFirst, FULL_DISCORD_PERMISSIONS as bits, isRoleStrictlyLowerThan } from './roles';

export interface ColorRoleGroupRow {
  id: string;
  channel_id: string;
  revision: string;
  settings_json: string;
  style_hash: string;
  enabled: number;
  publishing_until: number;
  updated_at: number;
}

export interface ColorRolePageRow {
  page_index: number;
  message_id: string | null;
  attachment_name: string;
  content_hash: string;
}

interface ColorGrantRow {
  role_id: string;
  grant_reason: string;
}

export function groupFromRows(row: ColorRoleGroupRow, pages: ColorRolePageRow[]): ColorRoleGroup | null {
  try {
    const settings = parseColorRoleSettings(JSON.parse(row.settings_json));
    if (!settings || settings.channelId !== row.channel_id) return null;
    const mappedPages: ColorRoleGroupPage[] = pages
      .slice()
      .sort((a, b) => a.page_index - b.page_index)
      .map((p) => ({
        pageIndex: p.page_index,
        messageId: p.message_id,
        attachmentName: p.attachment_name,
        contentHash: p.content_hash,
      }));
    return {
      ...settings,
      id: row.id,
      revision: row.revision,
      styleHash: row.style_hash,
      enabled: row.enabled === 1,
      pages: mappedPages,
      updatedAt: row.updated_at,
    };
  } catch {
    return null;
  }
}

export async function readColorGroup(db: D1Database, guildId: string, groupId: string) {
  return db
    .prepare(
      'SELECT id,channel_id,revision,settings_json,style_hash,enabled,publishing_until,updated_at FROM color_role_groups WHERE guild_id=? AND id=?',
    )
    .bind(guildId, groupId)
    .first<ColorRoleGroupRow>();
}

export async function readColorGroupPages(db: D1Database, guildId: string, groupId: string) {
  const { results } = await db
    .prepare(
      'SELECT page_index,message_id,attachment_name,content_hash FROM color_role_pages WHERE guild_id=? AND group_id=? ORDER BY page_index ASC',
    )
    .bind(guildId, groupId)
    .all<ColorRolePageRow>();
  return results;
}

export async function listColorGroups(db: D1Database, guildId: string): Promise<ColorRoleGroup[]> {
  const [groupRows, pageRows] = await Promise.all([
    db
      .prepare(
        'SELECT id,channel_id,revision,settings_json,style_hash,enabled,publishing_until,updated_at FROM color_role_groups WHERE guild_id=? ORDER BY updated_at DESC, id ASC LIMIT ?',
      )
      .bind(guildId, COLOR_ROLE_GROUP_LIMIT)
      .all<ColorRoleGroupRow>(),
    db
      .prepare(
        'SELECT group_id,page_index,message_id,attachment_name,content_hash FROM color_role_pages WHERE guild_id=? ORDER BY page_index ASC',
      )
      .bind(guildId)
      .all<ColorRolePageRow & { group_id: string }>(),
  ]);

  const pagesByGroup = new Map<string, ColorRolePageRow[]>();
  for (const page of pageRows.results) {
    const arr = pagesByGroup.get(page.group_id) ?? [];
    arr.push(page);
    pagesByGroup.set(page.group_id, arr);
  }
  return groupRows.results
    .map((row) => groupFromRows(row, pagesByGroup.get(row.id) ?? []))
    .filter((group): group is ColorRoleGroup => group !== null);
}

export function buildColorRoleInventory(params: {
  live: Awaited<ReturnType<typeof fetchDiscordGuildLiveContext>>;
  guildId: string;
  ownerId: string;
  botId: string | undefined;
  reactionGatewayReady: boolean;
  reactionGatewayNote: string;
}): ColorRoleInventory | null {
  const { guild, channels, botMember } = params.live;
  if (!guild || guild.id !== params.guildId || guild.owner_id !== params.ownerId || !params.botId ||
      botMember?.user?.id !== params.botId || !channels) {
    return null;
  }
  const roleMap = new Map(guild.roles.map((r) => [r.id, r]));
  const everyone = roleMap.get(params.guildId);
  if (
    !everyone ||
    guild.roles.length !== roleMap.size ||
    guild.roles.some((r) => !colorRoleSnowflake(r.id) || !/^\d+$/.test(r.permissions) || !Number.isSafeInteger(r.position)) ||
    !Array.isArray(botMember.roles) ||
    botMember.roles.some((id) => !roleMap.has(id)) ||
    !channels.every((c) => Array.isArray(c.permission_overwrites) && c.permission_overwrites.every((ow) => /^\d+$/.test(ow.allow) && /^\d+$/.test(ow.deny)))
  ) {
    return null;
  }

  const botBits = botMember.roles.reduce((bitsAcc, id) => bitsAcc | BigInt(roleMap.get(id)!.permissions), BigInt(everyone.permissions));
  const botHasManageRoles = (botBits & (bits.ADMINISTRATOR | bits.MANAGE_ROLES)) !== 0n;
  const ceiling = botMember.roles.reduce(
    (highest, id) => (isRoleStrictlyLowerThan(highest, roleMap.get(id)!) ? roleMap.get(id)! : highest),
    everyone,
  );
  if (channels.some(ch => (ch.permission_overwrites ?? []).some(ow => !/^\d+$/.test(ow.allow) || !/^\d+$/.test(ow.deny)))) {
    return null;
  }
  const restricted = new Set(
    channels.flatMap((c) =>
      (c.permission_overwrites ?? [])
        .filter((ow) => ow.type === 0 && (BigInt(ow.allow) !== 0n || BigInt(ow.deny) !== 0n))
        .map((ow) => ow.id),
    ),
  );

  const sortedRoles = [...guild.roles]
    .filter((role) => role.id !== params.guildId)
    .sort(compareRolesHighestFirst);

  const roles: ColorRoleInventoryRole[] = sortedRoles.map((role) => {
    const resolved = resolveRoleColorData(role);
    let blockedReason: string | null = null;
    if (role.managed || Object.keys(role.tags ?? {}).length > 0) {
      blockedReason = 'Managed by Discord or an integration';
    } else if (!isRoleStrictlyLowerThan(role, ceiling)) {
      blockedReason = `Position ${role.position} is at or above Intendant’s highest role (${ceiling.name})`;
    } else if (!botHasManageRoles) {
      blockedReason = 'Intendant lacks Manage Roles permission';
    } else if (!hasNeutralAutoRolePermissions(role.permissions, everyone.permissions)) {
      blockedReason = 'Carries extra server permissions above @everyone';
    } else if (restricted.has(role.id)) {
      blockedReason = 'Has channel permission overwrites';
    }
    return {
      id: role.id,
      name: role.name,
      position: role.position,
      colorHex: resolved.colorHex,
      roleColorStyle: resolved.roleColorStyle,
      assignable: blockedReason === null,
      blockedReason,
    };
  });

  const eligibleChannels = channels
    .filter((ch) => {
      if (!colorRoleSnowflake(ch.id) || ![0, 5].includes(ch.type)) return false;
      const roleSet = new Set(botMember.roles);
      let effective = botBits;
      if ((effective & bits.ADMINISTRATOR) === 0n) {
        for (const ow of ch.permission_overwrites ?? []) {
          if (ow.type === 0 && ow.id === params.guildId) {
            effective = (effective & ~BigInt(ow.deny)) | BigInt(ow.allow);
          }
        }
        let allow = 0n;
        let deny = 0n;
        for (const ow of ch.permission_overwrites ?? []) {
          if (ow.type === 0 && ow.id !== params.guildId && roleSet.has(ow.id)) {
            allow |= BigInt(ow.allow);
            deny |= BigInt(ow.deny);
          }
        }
        effective = (effective & ~deny) | allow;
        const memberOverwrite = ch.permission_overwrites?.find(ow => ow.type === 1 && ow.id === params.botId);
        if (memberOverwrite) effective = (effective & ~BigInt(memberOverwrite.deny)) | BigInt(memberOverwrite.allow);
      }
      const needed = bits.VIEW_CHANNEL | bits.SEND_MESSAGES | bits.EMBED_LINKS | DISCORD_PERMISSIONS.ATTACH_FILES | DISCORD_PERMISSIONS.READ_MESSAGE_HISTORY;
      return (effective & bits.ADMINISTRATOR) !== 0n || (effective & needed) === needed;
    })
    .map((ch) => ({ id: ch.id, name: ch.name ?? ch.id, type: ch.type }));

  const placementAnchors = botHasManageRoles ? sortedRoles.filter(role => role.position > 0 &&
    (role.id === ceiling.id || isRoleStrictlyLowerThan(role, ceiling))).map(({ id, name, position }) => ({ id, name, position })) : [];
  return {
    channels: eligibleChannels,
    roles,
    placementAnchors,
    canReadAuditLog: (botBits & (bits.ADMINISTRATOR | bits.VIEW_AUDIT_LOG)) !== 0n,
    reactionGatewayReady: params.reactionGatewayReady,
    reactionGatewayNote: params.reactionGatewayNote,
  };
}

type ComponentPayload = {
  id?: unknown;
  application_id?: unknown;
  token?: unknown;
  guild_id?: unknown;
  channel?: { id?: unknown };
  channel_id?: unknown;
  message?: { id?: unknown; channel_id?: unknown; author?: { id?: unknown }; webhook_id?: unknown; flags?: unknown };
  member?: { user?: { id?: unknown; bot?: unknown } };
  data?: { custom_id?: unknown; component_type?: unknown; values?: unknown };
};

export function parseColorRoleClick(payload: ComponentPayload, applicationId: string | undefined) {
  const { id, application_id: appId, token, guild_id: guildId, message, member, data } = payload;
  const channelId = payload.channel?.id ?? payload.channel_id;
  const memberId = member?.user?.id;
  const parsed = parseColorComponentCustomId(data?.custom_id);
  if (
    !parsed ||
    !colorRoleSnowflake(appId) ||
    appId !== applicationId ||
    !colorRoleSnowflake(id) ||
    !colorRoleSnowflake(guildId) ||
    !colorRoleSnowflake(channelId) ||
    !colorRoleSnowflake(memberId) ||
    member?.user?.bot === true ||
    !colorRoleSnowflake(message?.id) ||
    message?.channel_id !== channelId ||
    message.author?.id !== appId ||
    (parsed.recipientId
      ? parsed.recipientId !== memberId || typeof message.flags !== 'number' || !(message.flags & 64) || (message.webhook_id != null && message.webhook_id !== appId)
      : message.webhook_id != null || (typeof message.flags === 'number' && Boolean(message.flags & 64))) ||
    typeof token !== 'string' ||
    !/^[A-Za-z0-9_.-]{1,1024}$/.test(token) ||
    data?.component_type !== (parsed.choice === 's' ? 3 : 2)
  ) {
    return null;
  }
  return {
    id,
    appId,
    token,
    guildId,
    channelId,
    memberId,
    messageId: message.id,
    groupId: parsed.groupId,
    revision: parsed.revision,
    pageIndex: parsed.pageIndex,
    choice: parsed.choice,
    recipientId: parsed.recipientId,
    values: data?.values,
  };
}

async function applyMemberColorMutation(params: {
  env: Env;
  fetcher: FetchLike;
  guildId: string;
  groupId: string;
  group: ColorRoleGroup;
  memberId: string;
  channelId: string;
  botId: string;
  eventTag: string;
  planFactory: (currentRoles: string[]) => ReturnType<typeof planColorRoleSelection>;
  startedAt: number;
  checkActive: () => Promise<boolean>;
  signedSelfSelection?: boolean;
}): Promise<{ ok: boolean; message: string; rateLimited?: boolean }> {
  const { env, fetcher, guildId, groupId, group, memberId, channelId, botId, eventTag, planFactory, startedAt, checkActive } = params;
  const memberPath = `/guilds/${guildId}/members/${memberId}`;
  const [context, memberResponse] = await Promise.all([
    fetchDiscordGuildLiveContext(env, guildId, null, null, fetcher),
    panelDiscordFetch(env, fetcher, memberPath),
  ]);
  const member = memberResponse?.ok ? ((await memberResponse.json().catch(() => null)) as DiscordMember | null) : null;
  const current = member?.roles;
  if (
    context.guild?.id !== guildId ||
    !context.channels?.some((c) => c.id === channelId && [0, 5].includes(c.type)) ||
    context.botMember?.user?.id !== botId ||
    member?.user?.id !== memberId ||
    member.user?.bot ||
    member.pending === true ||
    !Array.isArray(current)
  ) {
    return { ok: false, message: 'Could not verify your server membership or the color channel. No roles changed.' };
  }

  const plan = planFactory(current);
  if (plan.status === 'deselect_disabled') {
    return { ok: false, message: 'Color removal is turned off on this picker. Choose another color to switch.' };
  }
  if (plan.status === 'invalid') {
    return { ok: false, message: 'That color selection is not valid for this picker.' };
  }

  const labelOf = (roleId: string) => group.options.find((o) => o.roleId === roleId)?.label ?? 'that color';

  if (!plan.add.length && !plan.remove.length) {
    if (plan.selectedRoleId) {
      const higher = findHigherColoredRoleOverride({
        guildRoles: context.guild.roles,
        memberRoles: current,
        targetRoleId: plan.selectedRoleId,
      });
      if (higher) {
        return {
          ok: true,
          message: `You already have **${labelOf(plan.selectedRoleId)}**, but **${higher.roleName}** sits above it and controls your display name color.`,
        };
      }
      return { ok: true, message: `Your display color is already **${labelOf(plan.selectedRoleId)}**.` };
    }
    return { ok: true, message: 'You have no color role from this picker to clear.' };
  }

  const configured = new Set(group.options.map((o) => o.roleId));
  // The owner can explicitly delegate this picker's existing neutral colors.
  // Do not invent a previous grant or touch unrelated/member-independent roles.
  const adopted = new Set(group.adoptedRoleIds);
  const adoptableHeld = new Set(context.guild.roles.filter(role => adopted.has(role.id) &&
    configured.has(role.id) && resolveRoleColorData(role).colorHex !== null).map(role => role.id));
  const requiresProof = plan.remove.filter(id => !adoptableHeld.has(id));
  let confirmedRemove = plan.remove.filter(id => adoptableHeld.has(id));
  if (requiresProof.length) {
    const grants = (
      await env.DB.prepare(
        `SELECT role_id,grant_reason FROM color_role_grants WHERE guild_id=? AND group_id=? AND member_id=? AND role_id IN (${requiresProof.map(() => '?').join(',')})`,
      )
        .bind(guildId, groupId, memberId, ...requiresProof)
        .all<ColorGrantRow>()
    ).results;
    if (grants.length) {
      const audit = await panelDiscordFetch(env, fetcher, `/guilds/${guildId}/audit-logs?action_type=25&limit=100`);
      const entries = audit?.ok ? ((await audit.json().catch(() => null)) as { audit_log_entries?: unknown } | null)?.audit_log_entries : null;
      confirmedRemove = [...confirmedRemove, ...grants
        .filter((grant) => auditConfirmsGrant(entries, grant, memberId, botId, Date.parse(member.joined_at ?? '')))
        .map((grant) => grant.role_id)];
    }
  }

  const owned = new Set(confirmedRemove);
  const preserved = plan.remove.length - confirmedRemove.length;
  if (preserved > 0 && group.singleChoice && plan.add.length > 0) {
    return {
      ok: false,
      message: 'Your existing color role was not granted by this color picker, so Intendant kept it. Ask a moderator to remove it first.',
    };
  }

  const isAllowed = (roleId: string, operation: 'add' | 'remove') =>
    evaluateCommunityRoleChange({
      guild: context.guild!,
      channels: context.channels,
      bot: context.botMember,
      member,
      roleId,
      configuredRoleIds: configured,
      protectedRoleIds: new Set(),
      ownedRoleIds: owned,
      operation,
      allowOwnerSelfSelection: params.signedSelfSelection,
    }).ok;

  if (plan.add.some((roleId) => !isAllowed(roleId, 'add')) || confirmedRemove.some((roleId) => !isAllowed(roleId, 'remove'))) {
    return { ok: false, message: 'That color role cannot be assigned safely right now (check bot hierarchy and permissions). No roles changed.' };
  }

  let added = 0;
  let removed = 0;
  let resultingRoles = [...current];
  const removals = confirmedRemove.map(roleId => ({ roleId, add: false }));
  const additions = plan.add.map(roleId => ({ roleId, add: true }));
  // Keep the existing color if Discord refuses to grant its replacement.
  const operations = confirmedRemove.some(id => adoptableHeld.has(id))
    ? [...additions, ...removals] : [...removals, ...additions];

  for (const { roleId, add } of operations) {
    if (Date.now() - startedAt > 22_000) {
      return { ok: false, message: `Timed out while updating roles (${added} added, ${removed} removed). Check your roles before trying again.` };
    }
    if (!(await checkActive())) {
      return { ok: false, message: `This color picker was updated (${added} added, ${removed} removed). Use the current message.` };
    }
    const reason = `Intendant color role ${groupId} / ${eventTag}`;
    const resp = await panelDiscordFetch(env, fetcher, `${memberPath}/roles/${roleId}`, {
      method: add ? 'PUT' : 'DELETE',
      headers: { 'X-Audit-Log-Reason': encodeURIComponent(reason) },
    });
    if (!resp?.ok) {
      const rateLimited = resp?.status === 429;
      return {
        ok: false,
        rateLimited,
        message: rateLimited
          ? `Discord rate-limited role updates (${added} added, ${removed} removed). Wait briefly before trying again.`
          : `Discord refused the role update (${added} added, ${removed} removed). Check bot permissions or try again.`,
      };
    }
    if (add) {
      added++;
      if (!resultingRoles.includes(roleId)) resultingRoles.push(roleId);
      await env.DB.prepare(
        `INSERT INTO color_role_grants(guild_id,group_id,member_id,role_id,grant_reason,granted_at) VALUES (?,?,?,?,?,?)
         ON CONFLICT(guild_id,group_id,member_id,role_id) DO UPDATE SET grant_reason=excluded.grant_reason,granted_at=excluded.granted_at`,
      )
        .bind(guildId, groupId, memberId, roleId, reason, Date.now())
        .run();
    } else {
      removed++;
      resultingRoles = resultingRoles.filter((id) => id !== roleId);
      await env.DB.prepare('DELETE FROM color_role_grants WHERE guild_id=? AND group_id=? AND member_id=? AND role_id=?')
        .bind(guildId, groupId, memberId, roleId)
        .run();
    }
  }

  if (preserved > 0) {
    return { ok: true, message: 'Kept your existing color role because it was not granted by this color picker.' };
  }

  if (plan.selectedRoleId) {
    const chosenId = plan.selectedRoleId;
    const higher = findHigherColoredRoleOverride({
      guildRoles: context.guild.roles,
      memberRoles: resultingRoles,
      targetRoleId: chosenId,
    });
    if (higher) {
      return {
        ok: true,
        message: `Applied **${labelOf(chosenId)}**, but **${higher.roleName}** sits above it in the server role list and currently controls your display name color.`,
      };
    }
    return { ok: true, message: `Your display color is now **${labelOf(chosenId)}**.` };
  }

  return { ok: true, message: 'Cleared your display color.' };
}

async function applyColorClick(env: Env, fetcher: FetchLike, click: NonNullable<ReturnType<typeof parseColorRoleClick>>) {
  const { guildId, groupId, memberId, id } = click;
  const row = await readColorGroup(env.DB, guildId, groupId);
  const pages = await readColorGroupPages(env.DB, guildId, groupId);
  const group = row ? groupFromRows(row, pages) : null;
  const privateChoice = Boolean(click.recipientId);
  const anchor = privateChoice ? pages.find(page => page.page_index === 0 && page.message_id) : null;
  const sourcePage = privateChoice || group?.showAllCards ? 0 : click.pageIndex;
  const sourceId = privateChoice ? anchor?.message_id : click.messageId;
  const matches = (r: ColorRoleGroupRow | null, p: ColorRolePageRow[]) =>
    r?.enabled === 1 &&
    r.publishing_until <= Date.now() &&
    r.revision === click.revision &&
    r.channel_id === click.channelId &&
    p.some((page) => page.page_index === sourcePage && page.message_id === sourceId && Boolean(sourceId));

  if (!matches(row, pages) || !group || (click.pageIndex >= paginateColorRoleOptions(group.options, group.transportMode, group.paletteStyle).length) || (privateChoice && !group.privatePaging) || group.transportMode === 'reactions' ||
      (group.transportMode === 'select' ? click.choice !== 's' && click.choice !== 'x' : click.choice === 's')) {
    return 'This color picker is no longer active. Use the current picker.';
  }

  const now = Date.now();
  if ((BigInt(id) >> 22n) % 32n === 0n) {
    await env.DB.batch([
      env.DB.prepare(
        `DELETE FROM color_role_claims WHERE rowid IN (SELECT rowid FROM color_role_claims WHERE busy_until < ? AND observed_at < ? ORDER BY busy_until LIMIT 128)`,
      ).bind(now - 600_000, now - 600_000),
      env.DB.prepare(
        `DELETE FROM color_role_grants WHERE rowid IN (SELECT rowid FROM color_role_grants WHERE granted_at < ? ORDER BY granted_at LIMIT 128)`,
      ).bind(now - 45 * 86_400_000),
    ]);
  }

  const claim = await env.DB.prepare(
    `INSERT INTO color_role_claims(guild_id,group_id,member_id,event_key,session_id,sequence,observed_at,busy_until)
     VALUES (?,?,?,?,NULL,NULL,?,?)
     ON CONFLICT(guild_id,group_id,member_id) DO UPDATE SET
       event_key=excluded.event_key,
       observed_at=excluded.observed_at,
       busy_until=excluded.busy_until
     WHERE color_role_claims.busy_until <= ?
       AND (color_role_claims.session_id IS NOT NULL
         OR (length(color_role_claims.event_key), color_role_claims.event_key) < (length(excluded.event_key), excluded.event_key))`,
  )
    .bind(guildId, groupId, memberId, id, now, now + 90_000, now)
    .run();

  if (!claim.meta.changes) {
    return 'Another color selection is already being processed. Try again.';
  }

  try {
    const result = await applyMemberColorMutation({
      env,
      fetcher,
      guildId,
      groupId,
      group,
      memberId,
      channelId: click.channelId,
      botId: click.appId,
      eventTag: id,
      startedAt: now,
      signedSelfSelection: true,
      checkActive: async () => Boolean(await env.DB.prepare(
        'SELECT 1 FROM color_role_groups g JOIN color_role_pages p ON p.guild_id=g.guild_id AND p.group_id=g.id ' +
        'WHERE g.guild_id=? AND g.id=? AND g.enabled=1 AND g.publishing_until<=? AND g.channel_id=? AND g.revision=? AND g.settings_json=? AND p.page_index=? AND p.message_id=?',
      ).bind(guildId, groupId, Date.now(), click.channelId, click.revision, row!.settings_json, sourcePage, sourceId).first()),
      planFactory: (currentRoles) =>
        planColorRoleSelection({
          settings: group,
          pageIndex: click.pageIndex,
          choice: click.choice,
          values: click.values,
          currentRoles,
        }),
    });
    return result.message;
  } finally {
    await env.DB.prepare(
      'UPDATE color_role_claims SET busy_until=? WHERE guild_id=? AND group_id=? AND member_id=? AND event_key=?',
    )
      .bind(Date.now(), guildId, groupId, memberId, id)
      .run();
  }
}

type ColorClick = NonNullable<ReturnType<typeof parseColorRoleClick>>;

async function browseColorPage(env: Env, fetcher: FetchLike, click: ColorClick): Promise<Record<string, unknown> | null> {
  const [row, pages] = await Promise.all([readColorGroup(env.DB, click.guildId, click.groupId), readColorGroupPages(env.DB, click.guildId, click.groupId)]);
  if (!row || row.enabled !== 1 || row.publishing_until > Date.now() || row.revision !== click.revision || row.channel_id !== click.channelId) return null;
  const group = groupFromRows(row, pages);
  const anchorId = pages.find(page => page.page_index === 0)?.message_id;
  if (!group?.privatePaging || group.transportMode === 'reactions' || !anchorId ||
      (click.choice === 'o' && (click.pageIndex !== 0 || click.messageId !== anchorId))) return null;
  const pageCount = paginateColorRoleOptions(group.options, group.transportMode, group.paletteStyle).length;
  if (pageCount < 2 || click.pageIndex >= pageCount) return null;
  const source = await panelDiscordFetch(env, fetcher, `/channels/${click.channelId}/messages/${anchorId}`);
  const message = source?.ok ? await source.json().catch(() => null) as { id?: unknown; channel_id?: unknown; author?: {id?: unknown}; webhook_id?: unknown; attachments?: unknown } | null : null;
  if (message?.id !== anchorId || message.channel_id !== click.channelId || message.author?.id !== click.appId || message.webhook_id != null || !Array.isArray(message.attachments)) return null;
  const filename = colorPageAttachmentName(click.pageIndex);
  const image = message.attachments.find((file: { filename?: unknown }) => file?.filename === filename);
  if (typeof image?.url !== 'string') return null;
  let url: URL;
  try { url = new URL(image.url); } catch { return null; }
  const parts = url.pathname.split('/');
  if (url.protocol !== 'https:' || url.hostname !== 'cdn.discordapp.com' || url.username || url.password || url.port ||
      parts.length !== 5 || parts[1] !== 'attachments' || parts[2] !== click.channelId || !colorRoleSnowflake(parts[3]) || parts[4] !== filename) return null;
  const built = buildColorRolePageMessage({ settings: group, groupId: click.groupId, revision: click.revision, pageIndex: click.pageIndex,
    display: { style: 'private', recipientId: click.memberId, imageUrl: url.href } });
  return built.payload;
}

export function handleColorRoleComponent(
  payload: ComponentPayload,
  env: Env,
  fetcher: FetchLike,
  context?: Pick<ExecutionContext, 'waitUntil'>,
) {
  const click = parseColorRoleClick(payload, env.DISCORD_CLIENT_ID);
  if (!click || !context) {
    return jsonResponse({ type: 4, data: { content: 'This color picker is unavailable.', flags: 64 } });
  }
  const browsing = click.choice === 'o' || click.choice === 'p';
  context.waitUntil(
    (async () => {
      const browse = browsing ? await browseColorPage(env, fetcher, click).catch(() => null) : null;
      const content = browsing ? null : await applyColorClick(env, fetcher, click).catch(
        () => 'Could not confirm the color change. Check your roles before retrying.',
      );
      await fetcher(`https://discord.com/api/v10/webhooks/${click.appId}/${click.token}/messages/@original`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(browsing ? { ...(browse ?? { flags: 1 << 15, components: [{ type: 10, content: 'This color picker is no longer available. Reopen it from the channel.' }] }), allowed_mentions: { parse: [] } } : { content, allowed_mentions: { parse: [] } }),
        redirect: 'manual',
        signal: AbortSignal.timeout(3000),
      }).catch(() => null);
    })(),
  );
  return click.choice === 'p' ? jsonResponse({ type: 6 }) : jsonResponse({ type: 5, data: { flags: 64 } });
}

/** Existing Color Roles pages must not accidentally fall through to the
 * ordinary reaction-grant route; no current receiver can reconcile their
 * single-choice add/remove semantics. Buttons and dropdowns use Discord HTTP. */
export async function ownsColorRoleReactionMessage(db: D1Database, event: ReactionRoleEvent): Promise<boolean> {
  const found = await db.prepare(
    'SELECT 1 FROM color_role_pages p JOIN color_role_groups g ON g.guild_id=p.guild_id AND g.id=p.group_id ' +
    'WHERE p.guild_id=? AND g.channel_id=? AND p.message_id=? LIMIT 1',
  ).bind(event.guildId, event.channelId, event.messageId).first();
  return found !== null;
}
