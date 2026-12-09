import type {
  DiscordRolePermissionDelta,
  GuildRoleItem,
  GuildRolesResponse,
  PermissionReviewChannel,
  RoleChannelOverwriteSummary,
  RoleHierarchyRelation,
  RoleManageabilityStatus,
  RoleMeaningfulPermission,
  RolePermissionCategory,
  UserAuthorityReason,
} from '../../shared/types';
import type {
  DiscordChannel,
  DiscordGuild,
  DiscordMember,
  DiscordRole,
} from '../types';

export const FULL_DISCORD_PERMISSIONS = {
  KICK_MEMBERS: 1n << 1n,
  BAN_MEMBERS: 1n << 2n,
  ADMINISTRATOR: 1n << 3n,
  MANAGE_CHANNELS: 1n << 4n,
  MANAGE_GUILD: 1n << 5n,
  VIEW_AUDIT_LOG: 1n << 7n,
  VIEW_CHANNEL: 1n << 10n,
  SEND_MESSAGES: 1n << 11n,
  MANAGE_MESSAGES: 1n << 13n,
  EMBED_LINKS: 1n << 14n,
  READ_MESSAGE_HISTORY: 1n << 16n,
  MENTION_EVERYONE: 1n << 17n,
  CONNECT: 1n << 20n,
  SPEAK: 1n << 21n,
  MUTE_MEMBERS: 1n << 22n,
  DEAFEN_MEMBERS: 1n << 23n,
  MOVE_MEMBERS: 1n << 24n,
  MANAGE_NICKNAMES: 1n << 27n,
  MANAGE_ROLES: 1n << 28n,
  MANAGE_WEBHOOKS: 1n << 29n,
  MANAGE_THREADS: 1n << 34n,
  MODERATE_MEMBERS: 1n << 40n,
} as const;

interface PermissionMetadata {
  bit: bigint;
  key: string;
  label: string;
  category: RolePermissionCategory;
  description: string;
}

const MEANINGFUL_PERMISSIONS: PermissionMetadata[] = [
  {
    bit: FULL_DISCORD_PERMISSIONS.ADMINISTRATOR,
    key: 'administrator',
    label: 'Administrator',
    category: 'elevated',
    description:
      'Grants full server-wide control and bypasses all channel permission denies. Does not override role hierarchy above this role.',
  },
  {
    bit: FULL_DISCORD_PERMISSIONS.MANAGE_GUILD,
    key: 'manage_guild',
    label: 'Manage Server',
    category: 'management',
    description:
      'Can change server name, invites, discovery, and integration settings.',
  },
  {
    bit: FULL_DISCORD_PERMISSIONS.MANAGE_ROLES,
    key: 'manage_roles',
    label: 'Manage Roles',
    category: 'management',
    description:
      'Can create, edit, and assign roles strictly below this member’s highest role.',
  },
  {
    bit: FULL_DISCORD_PERMISSIONS.MANAGE_CHANNELS,
    key: 'manage_channels',
    label: 'Manage Channels',
    category: 'management',
    description:
      'Can create, rename, move, or delete channels and categories.',
  },
  {
    bit: FULL_DISCORD_PERMISSIONS.MANAGE_WEBHOOKS,
    key: 'manage_webhooks',
    label: 'Manage Webhooks',
    category: 'management',
    description:
      'Can create, edit, and view webhook URLs that post messages directly into channels.',
  },
  {
    bit: FULL_DISCORD_PERMISSIONS.BAN_MEMBERS,
    key: 'ban_members',
    label: 'Ban Members',
    category: 'moderation',
    description:
      'Can permanently ban members below this role’s hierarchy position.',
  },
  {
    bit: FULL_DISCORD_PERMISSIONS.KICK_MEMBERS,
    key: 'kick_members',
    label: 'Kick Members',
    category: 'moderation',
    description:
      'Can remove members below this role’s hierarchy position from the server.',
  },
  {
    bit: FULL_DISCORD_PERMISSIONS.MODERATE_MEMBERS,
    key: 'moderate_members',
    label: 'Timeout Members',
    category: 'moderation',
    description:
      'Can temporarily mute members across text and voice channels.',
  },
  {
    bit: FULL_DISCORD_PERMISSIONS.MANAGE_MESSAGES,
    key: 'manage_messages',
    label: 'Manage Messages',
    category: 'moderation',
    description:
      'Can delete other members’ messages and pin or unpin messages.',
  },
  {
    bit: FULL_DISCORD_PERMISSIONS.MANAGE_THREADS,
    key: 'manage_threads',
    label: 'Manage Threads',
    category: 'moderation',
    description:
      'Can rename, archive, delete, and view all private threads in accessible channels.',
  },
  {
    bit: FULL_DISCORD_PERMISSIONS.MENTION_EVERYONE,
    key: 'mention_everyone',
    label: 'Mention @everyone / @here',
    category: 'moderation',
    description:
      'Can trigger server-wide or online-member notifications in channels where permitted.',
  },
  {
    bit: FULL_DISCORD_PERMISSIONS.VIEW_AUDIT_LOG,
    key: 'view_audit_log',
    label: 'View Audit Log',
    category: 'management',
    description:
      'Can inspect Discord’s 45-day native server audit log.',
  },
  {
    bit: FULL_DISCORD_PERMISSIONS.VIEW_CHANNEL,
    key: 'view_channel',
    label: 'View Channels (server baseline)',
    category: 'general',
    description:
      'Allows seeing non-restricted channels by default unless overridden by a channel overwrite.',
  },
  {
    bit: FULL_DISCORD_PERMISSIONS.SEND_MESSAGES,
    key: 'send_messages',
    label: 'Send Messages (server baseline)',
    category: 'general',
    description:
      'Allows posting messages in text channels by default unless denied by a channel overwrite.',
  },
];

const OVERWRITE_LABELS: Array<{ bit: bigint; label: string }> = [
  { bit: FULL_DISCORD_PERMISSIONS.VIEW_CHANNEL, label: 'View Channel' },
  { bit: FULL_DISCORD_PERMISSIONS.SEND_MESSAGES, label: 'Send Messages' },
  { bit: FULL_DISCORD_PERMISSIONS.READ_MESSAGE_HISTORY, label: 'Read History' },
  { bit: FULL_DISCORD_PERMISSIONS.EMBED_LINKS, label: 'Embed Links' },
  { bit: FULL_DISCORD_PERMISSIONS.MANAGE_CHANNELS, label: 'Manage Channels' },
  { bit: FULL_DISCORD_PERMISSIONS.MANAGE_ROLES, label: 'Manage Permissions' },
  { bit: FULL_DISCORD_PERMISSIONS.MANAGE_MESSAGES, label: 'Manage Messages' },
  { bit: FULL_DISCORD_PERMISSIONS.MANAGE_THREADS, label: 'Manage Threads' },
  { bit: FULL_DISCORD_PERMISSIONS.MENTION_EVERYONE, label: 'Mention @everyone' },
  { bit: FULL_DISCORD_PERMISSIONS.MODERATE_MEMBERS, label: 'Timeout Members' },
  { bit: FULL_DISCORD_PERMISSIONS.CONNECT, label: 'Connect (Voice)' },
  { bit: FULL_DISCORD_PERMISSIONS.SPEAK, label: 'Speak (Voice)' },
];

export function parseRawBits(raw: string | undefined): bigint {
  if (!raw || !/^\d+$/.test(raw)) return 0n;
  return BigInt(raw);
}

export function explicitlyHidesChannelFromEveryone(channel: DiscordChannel, guildId: string): boolean {
  const overwrite = channel.permission_overwrites?.find((entry) => entry.type === 0 && entry.id === guildId);
  return !!overwrite && (parseRawBits(overwrite.deny) & FULL_DISCORD_PERMISSIONS.VIEW_CHANNEL) !== 0n &&
    (parseRawBits(overwrite.allow) & FULL_DISCORD_PERMISSIONS.VIEW_CHANNEL) === 0n;
}

/**
 * Discord orders roles descending by `position`.
 * When two roles share the same `position`, the lower snowflake ID is higher in hierarchy.
 */
export function compareRolesHighestFirst(a: DiscordRole, b: DiscordRole): number {
  if (a.position !== b.position) {
    return b.position - a.position;
  }
  const aId = parseRawBits(a.id);
  const bId = parseRawBits(b.id);
  if (aId === bId) return 0;
  return aId < bId ? -1 : 1;
}

export function isRoleStrictlyLowerThan(
  candidate: DiscordRole,
  ceiling: DiscordRole,
): boolean {
  if (candidate.position !== ceiling.position) {
    return candidate.position < ceiling.position;
  }
  return parseRawBits(candidate.id) > parseRawBits(ceiling.id);
}

export function resolveDiscordRoleColor(role: Pick<DiscordRole, 'color' | 'colors'>): {
  colorInt: number;
  colorHex: string | null;
  roleColorStyle: 'none' | 'solid' | 'gradient' | 'holographic';
} {
  const colors = role.colors;
  const primary = typeof colors?.primary_color === 'number' && Number.isFinite(colors.primary_color)
    ? colors.primary_color
    : typeof role.color === 'number' && Number.isFinite(role.color)
      ? role.color
      : 0;
  const colorInt = primary > 0 && primary <= 0xffffff ? primary : 0;
  const hasTertiary = typeof colors?.tertiary_color === 'number' && colors.tertiary_color > 0;
  const hasSecondary = typeof colors?.secondary_color === 'number' && colors.secondary_color > 0;
  const roleColorStyle: 'none' | 'solid' | 'gradient' | 'holographic' = hasTertiary
    ? 'holographic'
    : hasSecondary
      ? 'gradient'
      : colorInt > 0
        ? 'solid'
        : 'none';
  return {
    colorInt,
    colorHex: colorInt > 0 ? `#${colorInt.toString(16).padStart(6, '0')}` : null,
    roleColorStyle,
  };
}

export function formatRoleColorHex(color: number | undefined): string | null {
  if (!color || color <= 0) return null;
  return `#${color.toString(16).padStart(6, '0')}`;
}

export function describeManagedRole(role: DiscordRole): string | null {
  if (!role.managed) return null;
  if (role.tags && 'premium_subscriber' in role.tags) {
    return 'Server Booster role managed automatically by Discord.';
  }
  if (role.tags?.bot_id) {
    return 'Integration role bound automatically to a Discord bot application.';
  }
  if (role.tags?.subscription_listing_id || (role.tags && 'available_for_purchase' in role.tags)) {
    return 'Role managed by Discord server subscriptions.';
  }
  if (role.tags && 'guild_connections' in role.tags) {
    return 'Linked Connections role managed automatically by Discord.';
  }
  if (role.tags?.integration_id) {
    return 'Role managed by a Discord integration or external app.';
  }
  return 'Managed by Discord or an integration; cannot be assigned or edited manually.';
}

export function extractMeaningfulPermissions(bits: bigint): {
  hasAdministrator: boolean;
  permissions: RoleMeaningfulPermission[];
} {
  const hasAdministrator =
    (bits & FULL_DISCORD_PERMISSIONS.ADMINISTRATOR) !== 0n;

  const permissions: RoleMeaningfulPermission[] = [];
  for (const meta of MEANINGFUL_PERMISSIONS) {
    if ((bits & meta.bit) !== 0n) {
      permissions.push({
        key: meta.key,
        label: meta.label,
        category: meta.category,
        description: meta.description,
      });
    }
  }

  return { hasAdministrator, permissions };
}

// A Discord role-update audit entry may omit either value; unknown is not zero.
export function readRolePermissionDelta(actionType: number, changes: unknown): DiscordRolePermissionDelta | undefined {
  if (actionType !== 31 || !Array.isArray(changes) || changes.length > 64) return;
  const matches = changes.filter((change): change is { key: string; old_value?: unknown; new_value?: unknown } =>
    change != null && typeof change === 'object' && change.key === 'permissions');
  if (matches.length !== 1) return;
  const { old_value: before, new_value: after } = matches[0];
  const isBitset = (value: unknown): value is string => typeof value === 'string' && /^[0-9]{1,32}$/.test(value);
  if (!isBitset(before) || !isBitset(after)) return;
  const oldBits = BigInt(before), newBits = BigInt(after);
  const difference = oldBits ^ newBits;
  if (difference === 0n) return;
  const known = MEANINGFUL_PERMISSIONS.reduce((mask, perm) => mask | perm.bit, 0n);
  return {
    granted: extractMeaningfulPermissions(difference & newBits).permissions.map(permission => permission.label),
    removed: extractMeaningfulPermissions(difference & oldBits).permissions.map(permission => permission.label),
    otherBitsChanged: Boolean(difference & ~known),
  };
}

export function decodeOverwriteBitLabels(rawBits: string): string[] {
  const bits = parseRawBits(rawBits);
  if (bits === 0n) return [];
  const labels: string[] = [];
  for (const item of OVERWRITE_LABELS) {
    if ((bits & item.bit) !== 0n) {
      labels.push(item.label);
    }
  }
  if (labels.length === 0) {
    labels.push('Other channel permission');
  }
  return labels;
}

function mapChannelType(
  discordType: number,
): RoleChannelOverwriteSummary['channelType'] {
  switch (discordType) {
    case 0:
      return 'text';
    case 2:
      return 'voice';
    case 4:
      return 'category';
    case 5:
      return 'announcement';
    case 13:
      return 'stage';
    case 15:
      return 'forum';
    default:
      return 'other';
  }
}

export function canViewerSeeChannel(params: {
  channel: DiscordChannel;
  guild: DiscordGuild;
  viewerUserId: string;
  viewerMember: DiscordMember | null;
  viewerIsOwnerFromOAuth: boolean;
  viewerGuildPermsFromOAuth: bigint;
}): boolean {
  const {
    channel,
    guild,
    viewerUserId,
    viewerMember,
    viewerIsOwnerFromOAuth,
    viewerGuildPermsFromOAuth,
  } = params;

  if (viewerIsOwnerFromOAuth || guild.owner_id === viewerUserId) {
    return true;
  }

  // Only trust live guild member roles if available
  if (!viewerMember) {
    return (
      (viewerGuildPermsFromOAuth & FULL_DISCORD_PERMISSIONS.ADMINISTRATOR) !== 0n
    );
  }

  const roleMap = new Map(guild.roles.map((r) => [r.id, r]));
  let base = 0n;
  const everyone = roleMap.get(guild.id);
  if (everyone) {
    base |= parseRawBits(everyone.permissions);
  }
  for (const rId of viewerMember.roles) {
    const r = roleMap.get(rId);
    if (r) {
      base |= parseRawBits(r.permissions);
    }
  }

  if ((base & FULL_DISCORD_PERMISSIONS.ADMINISTRATOR) !== 0n) {
    return true;
  }

  const overwrites = channel.permission_overwrites ?? [];
  let perms = base;

  const everyoneOw = overwrites.find((ow) => ow.id === guild.id && ow.type === 0);
  if (everyoneOw) {
    perms &= ~parseRawBits(everyoneOw.deny);
    perms |= parseRawBits(everyoneOw.allow);
  }

  let roleAllow = 0n;
  let roleDeny = 0n;
  const viewerRoleSet = new Set(viewerMember.roles);
  for (const ow of overwrites) {
    if (ow.type === 0 && ow.id !== guild.id && viewerRoleSet.has(ow.id)) {
      roleAllow |= parseRawBits(ow.allow);
      roleDeny |= parseRawBits(ow.deny);
    }
  }
  perms &= ~roleDeny;
  perms |= roleAllow;

  const memberOw = overwrites.find(
    (ow) => ow.type === 1 && ow.id === viewerUserId,
  );
  if (memberOw) {
    perms &= ~parseRawBits(memberOw.deny);
    perms |= parseRawBits(memberOw.allow);
  }

  return (perms & FULL_DISCORD_PERMISSIONS.VIEW_CHANNEL) !== 0n;
}

export function buildGuildRolesInspection(params: {
  guild: DiscordGuild;
  botMember: DiscordMember;
  channels: DiscordChannel[] | null;
  channelsErrorReason: string | null;
  viewerUserId: string;
  viewerAuthorityReason: UserAuthorityReason;
  viewerMember: DiscordMember | null;
  viewerIsOwnerFromOAuth: boolean;
  viewerGuildPermsFromOAuth: bigint;
  checkedAt: string;
  lastSuccessfulCheckAt: string | null;
  inspectDeliveryChannel?: (channel: DiscordChannel, guildBits: bigint, assignedRoles: ReadonlySet<string>) => Omit<PermissionReviewChannel, 'id' | 'name' | 'type' | 'categoryName'>;
}): GuildRolesResponse {
  const {
    guild,
    botMember,
    channels,
    channelsErrorReason,
    viewerUserId,
    viewerAuthorityReason,
    viewerMember,
    viewerIsOwnerFromOAuth,
    viewerGuildPermsFromOAuth,
    checkedAt,
    lastSuccessfulCheckAt,
    inspectDeliveryChannel,
  } = params;

  const sortedRoles = [...guild.roles].sort(compareRolesHighestFirst);
  const roleMap = new Map(sortedRoles.map((r) => [r.id, r]));
  const botRoleSet = new Set(botMember.roles);

  // Bot guild-level effective permission bits
  let botEffectiveBits = 0n;
  const everyoneRole = roleMap.get(guild.id);
  if (everyoneRole) {
    botEffectiveBits |= parseRawBits(everyoneRole.permissions);
  }
  for (const rId of botMember.roles) {
    const r = roleMap.get(rId);
    if (r) {
      botEffectiveBits |= parseRawBits(r.permissions);
    }
  }
  if (botMember.permissions) {
    botEffectiveBits |= parseRawBits(botMember.permissions);
  }

  const botHasAdministrator =
    (botEffectiveBits & FULL_DISCORD_PERMISSIONS.ADMINISTRATOR) !== 0n;
  const botHasManageRoles =
    botHasAdministrator ||
    (botEffectiveBits & FULL_DISCORD_PERMISSIONS.MANAGE_ROLES) !== 0n;
  const botHasViewChannel =
    botHasAdministrator ||
    (botEffectiveBits & FULL_DISCORD_PERMISSIONS.VIEW_CHANNEL) !== 0n;

  // Bot's highest non-@everyone role (or @everyone if no extra roles exist)
  const botAssignedRoles = sortedRoles.filter((r) => botRoleSet.has(r.id));
  const botHighestRole = botAssignedRoles[0] ?? everyoneRole ?? null;

  // Filter channels strictly to those the human viewer is verified allowed to see
  const visibleOverwritesByRole = new Map<string, RoleChannelOverwriteSummary[]>();
  let checkedVisibleChannels = 0;
  const deliveryChannels: PermissionReviewChannel[] = [];
  const visibleCategoryNames = new Map<string,string>();
  const deliveryParentIds = new Map<string,string>();

  const viewerIsVerifiedOwnerOrAdmin =
    viewerIsOwnerFromOAuth ||
    guild.owner_id === viewerUserId ||
    (viewerGuildPermsFromOAuth & FULL_DISCORD_PERMISSIONS.ADMINISTRATOR) !== 0n;

  const canEvaluateVisibleChannels =
    channels !== null &&
    (viewerIsVerifiedOwnerOrAdmin || viewerMember !== null);

  if (canEvaluateVisibleChannels && channels) {
    for (const ch of channels) {
      const visible = canViewerSeeChannel({
        channel: ch,
        guild,
        viewerUserId,
        viewerMember,
        viewerIsOwnerFromOAuth,
        viewerGuildPermsFromOAuth,
      });
      if (!visible) continue;
      checkedVisibleChannels += 1;
      if(inspectDeliveryChannel && ch.type===4 && ch.name) visibleCategoryNames.set(ch.id,ch.name);
      if (inspectDeliveryChannel && (ch.type === 0 || ch.type === 5)) {
        if(ch.parent_id)deliveryParentIds.set(ch.id,ch.parent_id);
        deliveryChannels.push({
          id: ch.id,
          name: ch.name ?? 'Channel ' + ch.id,
          type: ch.type === 5 ? 'announcement' : 'text',
          ...inspectDeliveryChannel(ch, botEffectiveBits, botRoleSet),
        });
      }

      for (const ow of ch.permission_overwrites ?? []) {
        if (ow.type !== 0) continue;
        const allowedLabels = decodeOverwriteBitLabels(ow.allow);
        const deniedLabels = decodeOverwriteBitLabels(ow.deny);
        if (allowedLabels.length === 0 && deniedLabels.length === 0) continue;

        const existing = visibleOverwritesByRole.get(ow.id) ?? [];
        existing.push({
          channelId: ch.id,
          channelName: ch.name ?? `Channel ${ch.id}`,
          channelType: mapChannelType(ch.type),
          allowedLabels,
          deniedLabels,
        });
        visibleOverwritesByRole.set(ow.id, existing);
      }
    }
  }

  const unverifiedScopes: string[] = [
    'Active and private threads are not included in server channel lists.',
    'Member-specific channel overrides and member timeouts can change individual access.',
  ];
  if (!canEvaluateVisibleChannels) {
    unverifiedScopes.unshift(
      channelsErrorReason ??
        'Channel overwrites could not be checked for your account and are marked Unknown.',
    );
  } else {
    unverifiedScopes.push(
      'Channels you cannot view in Discord are excluded and never disclosed here.',
    );
  }

  const channelCoverage: GuildRolesResponse['channelCoverage'] = canEvaluateVisibleChannels
    ? {
        status: 'partial_verified',
        checkedVisibleChannels,
        summary: `Checked overwrites across ${checkedVisibleChannels} visible server ${checkedVisibleChannels === 1 ? 'channel' : 'channels'}. Role permissions alone never prove a member’s effective channel access.`,
        unverifiedScopes,
      }
    : {
        status: 'unknown',
        checkedVisibleChannels: 0,
        summary:
          channelsErrorReason ??
          'Channel overwrite coverage is Unknown because channel or viewer membership details could not be verified.',
        unverifiedScopes,
      };

  const roles: GuildRoleItem[] = sortedRoles.map((role) => {
    const isEveryone = role.id === guild.id;
    const managed = role.managed === true;
    const managedReason = describeManagedRole(role);
    const botHoldsRole = isEveryone || botRoleSet.has(role.id);
    const isBotHighestRole = botHighestRole?.id === role.id;

    let hierarchyRelation: RoleHierarchyRelation;
    let hierarchyExplanation: string;

    if (isEveryone) {
      hierarchyRelation = 'everyone';
      hierarchyExplanation =
        '@everyone is the default baseline role at position 0 and applies to all server members.';
    } else if (!botHighestRole) {
      hierarchyRelation = 'unknown';
      hierarchyExplanation =
        'Intendant has no active role position reference in this server.';
    } else if (isBotHighestRole) {
      hierarchyRelation = 'bot_highest';
      hierarchyExplanation = `This is Intendant’s own highest role (position ${role.position}). Discord does not allow a bot to modify its own highest role.`;
    } else if (isRoleStrictlyLowerThan(role, botHighestRole)) {
      hierarchyRelation = 'below_bot';
      hierarchyExplanation = `Position ${role.position} sits below Intendant’s highest role (${botHighestRole.name}, position ${botHighestRole.position}).`;
    } else {
      hierarchyRelation = 'above_bot';
      hierarchyExplanation = `Position ${role.position} sits above Intendant’s highest role (${botHighestRole.name}, position ${botHighestRole.position}). Discord blocks all bot changes at or above its own top role.`;
    }

    let manageability: RoleManageabilityStatus;
    let manageabilityExplanation: string;

    if (isEveryone) {
      manageability = 'blocked_everyone';
      manageabilityExplanation =
        '@everyone cannot be assigned or deleted. Only its permissions or channel overwrites can differ.';
    } else if (managed) {
      manageability = 'blocked_managed';
      manageabilityExplanation =
        managedReason ??
        'Managed by Discord or an integration; Discord prevents bots from assigning or editing managed roles.';
    } else if (hierarchyRelation === 'above_bot') {
      manageability = 'blocked_hierarchy';
      manageabilityExplanation = `Blocked by role hierarchy: move Intendant’s role (${botHighestRole?.name ?? 'Bot role'}) above ${role.name} in Server Settings → Roles.`;
    } else if (hierarchyRelation === 'bot_highest') {
      manageability = 'blocked_bot_highest';
      manageabilityExplanation =
        'Discord prevents a bot from modifying or reassigning its own highest role.';
    } else if (!botHasManageRoles) {
      manageability = 'blocked_missing_permission';
      manageabilityExplanation =
        'Position is below Intendant’s highest role, but Intendant currently lacks Manage Roles in Discord.';
    } else if (hierarchyRelation === 'below_bot') {
      manageability = 'manageable';
      manageabilityExplanation =
        'Below Intendant’s highest role and Intendant holds Manage Roles (this page is read-only).';
    } else {
      manageability = 'unknown';
      manageabilityExplanation =
        'Bot role hierarchy could not be verified.';
    }

    const bits = parseRawBits(role.permissions);
    const { hasAdministrator, permissions } = extractMeaningfulPermissions(bits);
    const resolvedColor = resolveDiscordRoleColor(role);

    return {
      id: role.id,
      name: role.name,
      position: role.position,
      colorHex: resolvedColor.colorHex,
      ...(resolvedColor.roleColorStyle !== 'solid' && resolvedColor.roleColorStyle !== 'none'
        ? { roleColorStyle: resolvedColor.roleColorStyle }
        : {}),
      hoist: Boolean(role.hoist),
      mentionable: Boolean(role.mentionable),
      isEveryone,
      managed,
      managedReason,
      botHoldsRole,
      isBotHighestRole,
      hierarchyRelation,
      hierarchyExplanation,
      manageability,
      manageabilityExplanation,
      rawPermissions: bits.toString(),
      meaningfulPermissions: permissions,
      hasAdministrator,
      channelOverwrites: visibleOverwritesByRole.get(role.id) ?? [],
    };
  });

  const statusMessage = botHasManageRoles
    ? `Loaded ${roles.length} roles. Intendant’s ceiling is ${botHighestRole?.name ?? 'unknown'} (position ${botHighestRole?.position ?? 0}).`
    : `Loaded ${roles.length} roles. Intendant does not hold Manage Roles, so role edits are blocked regardless of role position.`;

  return {
    guild: {
      id: guild.id,
      name: guild.name,
      iconHash: guild.icon,
    },
    checkedAt,
    lastSuccessfulCheckAt,
    userAuthority: {
      authorized: true,
      reason: viewerAuthorityReason,
      checkedAt,
    },
    installationStatus: 'installed',
    rateLimited: false,
    retryAfterSeconds: null,
    statusMessage,
    botRoleContext: {
      botHasAdministrator,
      botHasManageRoles,
      botHasViewChannel,
      botHighestRoleId: botHighestRole?.id ?? null,
      botHighestRoleName: botHighestRole?.name ?? null,
      botHighestRolePosition: botHighestRole?.position ?? null,
      botRoleIds: botMember.roles,
    },
    channelCoverage,
    deliveryChannels: canEvaluateVisibleChannels && inspectDeliveryChannel ? deliveryChannels.map(channel=>{
      const categoryName=visibleCategoryNames.get(deliveryParentIds.get(channel.id) ?? '');
      return categoryName?{...channel,categoryName}:channel;
    }) : undefined,
    roles,
  };
}
