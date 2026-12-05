import { evaluateCommunityRoleChange, type CommunityRoleDecision } from './community-role-policy';
import type { DiscordChannel, DiscordGuild, DiscordMember } from '../types';

/** All inputs must be loaded from trusted storage or verified Discord requests, never directly from a browser. */
export type CommunityRoleAction = {
  guild: DiscordGuild;
  channels: readonly DiscordChannel[] | null;
  bot: DiscordMember | null;
  member: DiscordMember | null;
  roleId: string;
  protectedRoleIds: ReadonlySet<string>;
  source:
    | { kind: 'auto'; enabled: boolean; configuredRoleIds: ReadonlySet<string>; verifiedJoin: boolean }
    | { kind: 'panel'; enabled: boolean; configuredRoleIds: ReadonlySet<string>; guildId: string;
        channelId: string; messageId: string; authorId: string; actorId: string;
        interactionGuildId: string; interactionChannelId: string; interactionMessageId: string; interactionActorId: string };
};

export type CommunityRolePreview =
  | { ok: false; reason: 'disabled' | 'invalid_source' | 'unverified_state' | Exclude<CommunityRoleDecision, { ok: true }>['reason']; explanation: string }
  | { ok: true; changeRequired: boolean; explanation: string };

const reasons: Record<Exclude<CommunityRoleDecision, { ok: true }>['reason'], string> = {
  unconfigured_role: 'This role is not enabled for this feature.',
  unverified_state: 'Discord role, member, or channel information is incomplete.',
  managed_role: 'Discord or an integration manages this role.',
  protected_role: 'The server owner has protected this role.',
  protected_member: 'The bot or server owner cannot be targeted by this automation.',
  bot_permission: 'The bot needs Manage Roles or Administrator.',
  hierarchy: 'The role or member is not below the bot’s highest role.',
  guild_privilege: 'This role grants permissions outside the permitted participation policy.',
  channel_privilege: 'This role has a channel-specific permission overwrite.',
  unowned_assignment: 'The role assignment is not known to be owned by this automation.',
};

/** Add-only by design: a historical grant cannot prove a later manual grant is safe to remove. */
export function previewCommunityRoleAction(input: CommunityRoleAction): CommunityRolePreview {
  const { source, guild, bot, member } = input;
  if (!source.enabled) return { ok: false, reason: 'disabled', explanation: 'This feature is disabled for this server.' };
  if (!bot?.user || !member?.user) return { ok: false, reason: 'unverified_state', explanation: reasons.unverified_state };
  const valid = source.kind === 'auto' ? source.verifiedJoin :
    source.guildId === guild.id && source.interactionGuildId === guild.id &&
    source.channelId === source.interactionChannelId && source.messageId === source.interactionMessageId &&
    source.authorId === bot.user.id && source.actorId === member.user.id && source.interactionActorId === member.user.id;
  if (!valid) return { ok: false, reason: 'invalid_source', explanation: 'The join or panel could not be verified for this member and server.' };
  const decision = evaluateCommunityRoleChange({
    guild, channels: input.channels, bot, member, roleId: input.roleId,
    configuredRoleIds: source.configuredRoleIds, protectedRoleIds: input.protectedRoleIds,
    ownedRoleIds: new Set(), operation: 'add',
  });
  if (!decision.ok) return { ...decision, explanation: reasons[decision.reason] };
  return { ...decision, explanation: decision.changeRequired ? 'The configured role can be added after a fresh safety check.' : 'The member already has this role; no change is needed.' };
}

/** Adapter must atomically claim a guild-scoped event and persist uncertain outcomes across retries. */
export interface CommunityRoleActionAdapter {
  claim(guildId: string, eventId: string): Promise<boolean>;
  loadCurrent(): Promise<CommunityRoleAction>;
  addRole(guildId: string, memberId: string, roleId: string): Promise<'accepted' | 'rejected' | 'uncertain'>;
  finish(guildId: string, eventId: string, outcome: 'accepted' | 'rejected' | 'uncertain' | 'skipped'): Promise<void>;
}

/** Called only after signature/intake verification. An interrupted claim must not be blindly replayed. */
export async function executeCommunityRoleAction(adapter: CommunityRoleActionAdapter, guildId: string, eventId: string) {
  if (!guildId || !eventId) throw new Error('A guild and event identifier are required.');
  if (!await adapter.claim(guildId, eventId)) return { status: 'duplicate' as const };
  let outcome: 'accepted' | 'rejected' | 'uncertain' | 'skipped' = 'skipped';
  try {
    const input = await adapter.loadCurrent();
    if (input.guild.id !== guildId) return { status: 'skipped' as const };
    const preview = previewCommunityRoleAction(input);
    if (!preview.ok || !preview.changeRequired) return { status: 'skipped' as const, preview };
    // Mark uncertain before entering the external write: even an exception can follow a successful Discord request.
    outcome = 'uncertain';
    outcome = await adapter.addRole(guildId, input.member!.user!.id, input.roleId);
    return { status: outcome, preview };
  } finally {
    await adapter.finish(guildId, eventId, outcome);
  }
}
