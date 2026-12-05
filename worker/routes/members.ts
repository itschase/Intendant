import type {
  GuildMemberRoleBadge,
  GuildMembersResponse,
  GuildMemberSummary,
  MemberChannelAccessFactor,
  MemberChannelAccessResponse,
} from '../../shared/types';
import {
  DISCORD_PERMISSIONS,
  fetchDiscordGuildLiveContext,
  fetchDiscordGuildMemberById,
  fetchDiscordGuildMembersPage,
  type FetchLike,
} from '../lib/discord-api';
import { errorResponse, isValidSnowflake, jsonResponse } from '../lib/http';
import {
  canViewerSeeChannel,
  compareRolesHighestFirst,
  formatRoleColorHex,
  parseRawBits,
} from '../lib/roles';
import type { DiscordChannel, DiscordGuild, DiscordMember, Env } from '../types';
import { resolveAuthenticatedSession } from './auth';
import { authorizeGuildLive } from './guilds';

function buildRoleBadgeMap(guild: DiscordGuild): {
  orderedBadges: GuildMemberRoleBadge[];
  badgeById: Map<string, GuildMemberRoleBadge>;
} {
  const sorted = [...guild.roles]
    .filter((r) => r.id !== guild.id)
    .sort(compareRolesHighestFirst);

  const badgeById = new Map<string, GuildMemberRoleBadge>();
  const orderedBadges: GuildMemberRoleBadge[] = [];

  for (const r of sorted) {
    const badge: GuildMemberRoleBadge = {
      id: r.id,
      name: r.name,
      colorHex: formatRoleColorHex(r.color),
      position: r.position,
    };
    badgeById.set(r.id, badge);
    orderedBadges.push(badge);
  }

  return { orderedBadges, badgeById };
}

function hydrateMemberSummary(
  member: DiscordMember,
  badgeById: Map<string, GuildMemberRoleBadge>,
): GuildMemberSummary | null {
  if (!member.user?.id) return null;
  const roles = member.roles
    .map((id) => badgeById.get(id))
    .filter((r): r is GuildMemberRoleBadge => Boolean(r))
    .sort((a, b) => b.position - a.position);

  const displayName =
    member.nick ??
    member.user.global_name ??
    member.user.username;

  return {
    userId: member.user.id,
    username: member.user.username,
    globalName: member.user.global_name ?? null,
    nick: member.nick ?? null,
    displayName,
    isBot: Boolean(member.user.bot),
    joinedAt: member.joined_at ?? null,
    pending: Boolean(member.pending),
    communicationDisabledUntil: member.communication_disabled_until ?? null,
    userAvatarHash: member.user.avatar ?? null,
    guildAvatarHash: member.avatar ?? null,
    userBannerHash: member.user.banner ?? null,
    avatarDecorationData: member.user.avatar_decoration_data?.asset
      ? {
          asset: member.user.avatar_decoration_data.asset,
          skuId: member.user.avatar_decoration_data.sku_id,
        }
      : null,
    roleIds: member.roles,
    roles,
    highestRoleName: roles[0]?.name ?? null,
  };
}

export async function handleGetGuildMembers(
  request: Request,
  env: Env,
  guildId: string,
  fetcher: FetchLike = fetch,
): Promise<Response> {
  if (!isValidSnowflake(guildId)) {
    return errorResponse(400, 'Invalid Discord server identifier.', 'INVALID_GUILD_ID');
  }
  const auth = await resolveAuthenticatedSession(request, env);
  if (!auth) {
    return errorResponse(401, 'Authentication required.', 'UNAUTHENTICATED');
  }
  const authz = await authorizeGuildLive(auth, env, guildId, fetcher);
  if (!authz.ok) return authz.response;

  const url = new URL(request.url);
  const rawLimit = Number.parseInt(url.searchParams.get('limit') ?? '25', 10);
  const limit = Number.isFinite(rawLimit) ? Math.min(Math.max(rawLimit, 1), 50) : 25;
  const after = url.searchParams.get('after');
  const checkedAt = new Date().toISOString();

  const [context, membersResult] = await Promise.all([
    fetchDiscordGuildLiveContext(env, guildId, auth.session.user_id, authz.guild, fetcher),
    fetchDiscordGuildMembersPage(env, guildId, { limit, after }, fetcher),
  ]);

  if (context.status === 'not_installed' || (!membersResult.ok && membersResult.kind === 'not_installed')) {
    const resp: GuildMembersResponse = {
      guild: { id: guildId, name: authz.guild.name, iconHash: authz.guild.icon },
      status: 'not_installed',
      coverageNote: 'Intendant is not installed on this server yet.',
      intentRequirementNote: 'Full member enumeration requires bot installation and the Discord Server Members privileged intent.',
      checkedAt,
      members: [],
      hasMore: false,
      nextAfter: null,
      visibleChannels: [],
      roles: [],
    };
    return jsonResponse(resp);
  }

  if (context.status !== 'ok' || !context.guild) {
    const resp: GuildMembersResponse = {
      guild: { id: guildId, name: authz.guild.name, iconHash: authz.guild.icon },
      status: 'unavailable',
      coverageNote: context.statusMessage,
      intentRequirementNote: 'Full member enumeration requires the Discord Server Members Intent (GUILD_MEMBERS).',
      checkedAt,
      members: [],
      hasMore: false,
      nextAfter: null,
      visibleChannels: [],
      roles: [],
    };
    return jsonResponse(resp);
  }

  const { orderedBadges, badgeById } = buildRoleBadgeMap(context.guild);
  const viewerBits = parseRawBits(authz.guild.permissions);
  const canEvalChannels =
    context.channels !== null &&
    (authz.guild.owner ||
      context.guild.owner_id === auth.session.user_id ||
      (viewerBits & DISCORD_PERMISSIONS.ADMINISTRATOR) !== 0n ||
      context.viewerMember !== null);

  const visibleChannels = canEvalChannels && context.channels
    ? context.channels
        .filter((ch) =>
          (ch.type === 0 || ch.type === 2 || ch.type === 5 || ch.type === 15) &&
          canViewerSeeChannel({
            channel: ch,
            guild: context.guild!,
            viewerUserId: auth.session.user_id,
            viewerMember: context.viewerMember,
            viewerIsOwnerFromOAuth: authz.guild.owner,
            viewerGuildPermsFromOAuth: viewerBits,
          }),
        )
        .map((ch) => ({
          id: ch.id,
          name: ch.name ?? `channel-${ch.id}`,
          type: ch.type,
        }))
    : [];

  if (!membersResult.ok) {
    const resp: GuildMembersResponse = {
      guild: {
        id: context.guild.id,
        name: context.guild.name,
        iconHash: context.guild.icon,
      },
      status: membersResult.kind === 'missing_intent_or_permissions'
        ? 'missing_intent_or_permissions'
        : 'unavailable',
      coverageNote: membersResult.message,
      intentRequirementNote:
        'Discord requires the privileged Server Members Intent (GUILD_MEMBERS) to list guild members. Intendant never fabricates member counts or missing profiles.',
      checkedAt,
      members: [],
      hasMore: false,
      nextAfter: null,
      visibleChannels,
      roles: orderedBadges,
    };
    return jsonResponse(resp);
  }

  const hydrated = membersResult.members
    .map((m) => hydrateMemberSummary(m, badgeById))
    .filter((m): m is GuildMemberSummary => m !== null);

  const hasMore = membersResult.members.length >= limit && hydrated.length > 0;
  const nextAfter = hasMore ? hydrated[hydrated.length - 1].userId : null;

  const resp: GuildMembersResponse = {
    guild: {
      id: context.guild.id,
      name: context.guild.name,
      iconHash: context.guild.icon,
    },
    status: 'available',
    coverageNote: hasMore
      ? `Showing ${hydrated.length} members in this page (Discord paginated results; total server count is not fabricated).`
      : `Loaded ${hydrated.length} ${hydrated.length === 1 ? 'member' : 'members'} returned by Discord.`,
    intentRequirementNote:
      'Live member enumeration requires the privileged Server Members Intent (GUILD_MEMBERS). User presence and biographies remain omitted unless a verified source provides them.',
    checkedAt,
    members: hydrated,
    hasMore,
    nextAfter,
    visibleChannels,
    roles: orderedBadges,
  };

  return jsonResponse(resp);
}

function evaluateTargetMemberChannelAccess(params: {
  guild: DiscordGuild;
  channel: DiscordChannel;
  member: DiscordMember;
}): MemberChannelAccessResponse {
  const { guild, channel, member } = params;
  const userId = member.user?.id ?? 'unknown';
  const displayName = member.nick ?? member.user?.global_name ?? member.user?.username ?? userId;
  const isOwner = guild.owner_id === userId;
  const roleMap = new Map(guild.roles.map((r) => [r.id, r]));

  const factors: MemberChannelAccessFactor[] = [];
  const missingInputs: string[] = [];

  const timeoutUntil = member.communication_disabled_until;
  const isTimedOut = Boolean(timeoutUntil && Date.parse(timeoutUntil) > Date.now());

  if (isOwner) {
    factors.push({
      sourceType: 'owner',
      label: 'Server Owner',
      effect: 'Always has View Channel and Send Messages across all server channels.',
    });
    return {
      guildId: guild.id,
      memberId: userId,
      memberDisplayName: displayName,
      channelId: channel.id,
      channelName: channel.name ?? channel.id,
      effectiveViewChannel: true,
      effectiveSendMessages: true,
      isServerOwner: true,
      hasAdministratorBypass: true,
      isTimedOut: false,
      contributingFactors: factors,
      missingInputs,
      recommendedReview: 'Server Owner permissions cannot be restricted by roles or channel overwrites.',
    };
  }

  let base = 0n;
  const everyoneRole = roleMap.get(guild.id);
  if (everyoneRole) {
    const eBits = parseRawBits(everyoneRole.permissions);
    base |= eBits;
    factors.push({
      sourceType: 'everyone_base',
      label: '@everyone baseline',
      effect: [
        (eBits & DISCORD_PERMISSIONS.VIEW_CHANNEL) !== 0n ? 'Grants View Channel' : 'No baseline View Channel',
        (eBits & DISCORD_PERMISSIONS.SEND_MESSAGES) !== 0n ? 'Grants Send Messages' : 'No baseline Send Messages',
      ].join(' · '),
    });
  } else {
    missingInputs.push('@everyone baseline role was missing from guild role payload.');
  }

  const memberRoles = member.roles
    .map((id) => roleMap.get(id))
    .filter((r): r is NonNullable<typeof r> => Boolean(r))
    .sort(compareRolesHighestFirst);

  for (const r of memberRoles) {
    const rBits = parseRawBits(r.permissions);
    base |= rBits;
    if ((rBits & (DISCORD_PERMISSIONS.ADMINISTRATOR | DISCORD_PERMISSIONS.VIEW_CHANNEL | DISCORD_PERMISSIONS.SEND_MESSAGES)) !== 0n) {
      const grants: string[] = [];
      if ((rBits & DISCORD_PERMISSIONS.ADMINISTRATOR) !== 0n) grants.push('Administrator');
      if ((rBits & DISCORD_PERMISSIONS.VIEW_CHANNEL) !== 0n) grants.push('View Channel');
      if ((rBits & DISCORD_PERMISSIONS.SEND_MESSAGES) !== 0n) grants.push('Send Messages');
      factors.push({
        sourceType: 'role_base',
        label: `Role: ${r.name}`,
        effect: `Grants ${grants.join(', ')} at the server level.`,
      });
    }
  }

  const hasAdmin = (base & DISCORD_PERMISSIONS.ADMINISTRATOR) !== 0n;
  if (hasAdmin) {
    factors.push({
      sourceType: 'administrator',
      label: 'Administrator bypass',
      effect: 'Administrator grants full access to all channels and bypasses channel permission denies.',
    });
    return {
      guildId: guild.id,
      memberId: userId,
      memberDisplayName: displayName,
      channelId: channel.id,
      channelName: channel.name ?? channel.id,
      effectiveViewChannel: true,
      effectiveSendMessages: !isTimedOut,
      isServerOwner: false,
      hasAdministratorBypass: true,
      isTimedOut,
      contributingFactors: factors,
      missingInputs,
      recommendedReview: 'To restrict this member from a channel, review their role holding Administrator in Server Settings -> Roles.',
    };
  }

  let perms = base;
  const overwrites = channel.permission_overwrites ?? [];

  const everyoneOw = overwrites.find((o) => o.type === 0 && o.id === guild.id);
  if (everyoneOw) {
    const allow = parseRawBits(everyoneOw.allow);
    const deny = parseRawBits(everyoneOw.deny);
    perms &= ~deny;
    perms |= allow;
    const notes: string[] = [];
    if ((allow & DISCORD_PERMISSIONS.VIEW_CHANNEL) !== 0n) notes.push('Allows View Channel');
    if ((deny & DISCORD_PERMISSIONS.VIEW_CHANNEL) !== 0n) notes.push('Denies View Channel');
    if ((allow & DISCORD_PERMISSIONS.SEND_MESSAGES) !== 0n) notes.push('Allows Send Messages');
    if ((deny & DISCORD_PERMISSIONS.SEND_MESSAGES) !== 0n) notes.push('Denies Send Messages');
    if (notes.length > 0) {
      factors.push({
        sourceType: 'everyone_overwrite',
        label: `@everyone overwrite on #${channel.name ?? channel.id}`,
        effect: notes.join(' · '),
      });
    }
  }

  let roleAllow = 0n;
  let roleDeny = 0n;
  const memberRoleSet = new Set(member.roles);
  for (const ow of overwrites) {
    if (ow.type === 0 && ow.id !== guild.id && memberRoleSet.has(ow.id)) {
      const allow = parseRawBits(ow.allow);
      const deny = parseRawBits(ow.deny);
      roleAllow |= allow;
      roleDeny |= deny;
      const roleName = roleMap.get(ow.id)?.name ?? `Role ${ow.id}`;
      const notes: string[] = [];
      if ((allow & DISCORD_PERMISSIONS.VIEW_CHANNEL) !== 0n) notes.push('Allows View Channel');
      if ((deny & DISCORD_PERMISSIONS.VIEW_CHANNEL) !== 0n) notes.push('Denies View Channel');
      if ((allow & DISCORD_PERMISSIONS.SEND_MESSAGES) !== 0n) notes.push('Allows Send Messages');
      if ((deny & DISCORD_PERMISSIONS.SEND_MESSAGES) !== 0n) notes.push('Denies Send Messages');
      if (notes.length > 0) {
        factors.push({
          sourceType: 'role_overwrite',
          label: `Role overwrite (${roleName})`,
          effect: notes.join(' · '),
        });
      }
    }
  }
  perms &= ~roleDeny;
  perms |= roleAllow;

  const memberOw = overwrites.find((o) => o.type === 1 && o.id === userId);
  if (memberOw) {
    const allow = parseRawBits(memberOw.allow);
    const deny = parseRawBits(memberOw.deny);
    perms &= ~deny;
    perms |= allow;
    const notes: string[] = [];
    if ((allow & DISCORD_PERMISSIONS.VIEW_CHANNEL) !== 0n) notes.push('Allows View Channel');
    if ((deny & DISCORD_PERMISSIONS.VIEW_CHANNEL) !== 0n) notes.push('Denies View Channel');
    if ((allow & DISCORD_PERMISSIONS.SEND_MESSAGES) !== 0n) notes.push('Allows Send Messages');
    if ((deny & DISCORD_PERMISSIONS.SEND_MESSAGES) !== 0n) notes.push('Denies Send Messages');
    if (notes.length > 0) {
      factors.push({
        sourceType: 'member_overwrite',
        label: 'Member-specific channel overwrite',
        effect: notes.join(' · '),
      });
    }
  }

  if (isTimedOut) {
    factors.push({
      sourceType: 'timeout',
      label: 'Active member timeout',
      effect: `Timed out until ${timeoutUntil}; blocks sending messages even when role overwrites allow it.`,
    });
  }

  missingInputs.push('Active private threads are not included in channel permission overwrite evaluation.');

  const effectiveView = (perms & DISCORD_PERMISSIONS.VIEW_CHANNEL) !== 0n;
  const effectiveSend = effectiveView && !isTimedOut && (perms & DISCORD_PERMISSIONS.SEND_MESSAGES) !== 0n;

  return {
    guildId: guild.id,
    memberId: userId,
    memberDisplayName: displayName,
    channelId: channel.id,
    channelName: channel.name ?? channel.id,
    effectiveViewChannel: effectiveView,
    effectiveSendMessages: effectiveSend,
    isServerOwner: false,
    hasAdministratorBypass: false,
    isTimedOut,
    contributingFactors: factors,
    missingInputs,
    recommendedReview: effectiveView
      ? `Review overwrites on #${channel.name ?? channel.id} or the roles listed above to change access.`
      : `To grant access to #${channel.name ?? channel.id}, allow View Channel on a role assigned to ${displayName} or add a channel overwrite.`,
  };
}

export async function handleGetMemberChannelAccess(
  request: Request,
  env: Env,
  guildId: string,
  memberId: string,
  fetcher: FetchLike = fetch,
): Promise<Response> {
  if (!isValidSnowflake(guildId) || !isValidSnowflake(memberId)) {
    return errorResponse(400, 'Invalid Discord identifier.', 'INVALID_ID');
  }
  const channelId = new URL(request.url).searchParams.get('channelId');
  if (!channelId || !isValidSnowflake(channelId)) {
    return errorResponse(400, 'Select a valid Discord channel ID.', 'INVALID_CHANNEL_ID');
  }

  const auth = await resolveAuthenticatedSession(request, env);
  if (!auth) {
    return errorResponse(401, 'Authentication required.', 'UNAUTHENTICATED');
  }
  const authz = await authorizeGuildLive(auth, env, guildId, fetcher);
  if (!authz.ok) return authz.response;

  const [context, targetMember] = await Promise.all([
    fetchDiscordGuildLiveContext(env, guildId, auth.session.user_id, authz.guild, fetcher),
    fetchDiscordGuildMemberById(env, guildId, memberId, fetcher),
  ]);

  if (context.status !== 'ok' || !context.guild || !context.channels) {
    return errorResponse(503, 'Could not verify server channels from Discord.', 'DISCORD_API_UNAVAILABLE');
  }
  if (!targetMember) {
    return errorResponse(404, 'Member not found on this server.', 'MEMBER_NOT_FOUND');
  }

  const channel = context.channels.find((ch) => ch.id === channelId);
  const viewerBits = parseRawBits(authz.guild.permissions);
  const canViewerEval =
    authz.guild.owner ||
    context.guild.owner_id === auth.session.user_id ||
    (viewerBits & DISCORD_PERMISSIONS.ADMINISTRATOR) !== 0n ||
    context.viewerMember !== null;

  const viewerCanSee =
    Boolean(channel) &&
    canViewerEval &&
    canViewerSeeChannel({
      channel: channel!,
      guild: context.guild,
      viewerUserId: auth.session.user_id,
      viewerMember: context.viewerMember,
      viewerIsOwnerFromOAuth: authz.guild.owner,
      viewerGuildPermsFromOAuth: viewerBits,
    });

  // Never disclose hidden channels via bot Administrator!
  // Return uniform non-disclosing 403 for both nonexistent and restricted channels.
  if (!viewerCanSee || !channel) {
    return errorResponse(
      403,
      'Channel access explanation is withheld because your account cannot view this channel.',
      'CHANNEL_ACCESS_DENIED',
    );
  }

  const evaluation = evaluateTargetMemberChannelAccess({
    guild: context.guild,
    channel,
    member: targetMember,
  });

  return jsonResponse(evaluation);
}
