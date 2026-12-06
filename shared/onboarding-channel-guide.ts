// New-member channel guide helper.
//
// A small, dependency-free builder that turns an ordered list of approved
// guild channels (each already resolved for viewability and availability by
// the caller) into a compact, plain-text guide with channel links.
//
// The caller is expected to feed in the same per-channel state that the
// existing destination-visibility resolution already produces
// (see `canViewerSeeChannel` in `worker/lib/roles.ts` and the capability
// flags on `DestinationChannelOption`). This keeps every check local and
// fully mockable: the helper itself does no I/O, no Discord calls, and
// mutates nothing.

/** A single approved channel offered to a new member. */
export interface OnboardingChannelEntry {
  /** Discord snowflake for the channel. Required for a usable link. */
  channelId: string;
  /** Short human label shown next to the link, e.g. "Rules" or "Support". */
  label: string;
  /** Optional Discord channel type, preserved for consumers that need it. */
  channelType?: number;
  /**
   * Whether a new member can actually view this channel. Resolved by the
   * caller from existing destination-visibility logic. Entries here are
   * pre-approved, so this defaults to `true` when omitted.
   */
  viewable?: boolean;
  /**
   * Whether the channel still exists / is resolvable. Resolved by the caller.
   * Defaults to `true` when omitted.
   */
  available?: boolean;
}

/** Why an offered channel was left out of the guide. */
export type OnboardingChannelSkipReason =
  | 'duplicate'
  | 'unviewable'
  | 'unavailable'
  | 'over_limit';

/** A channel included in the guide, in stable input order. */
export interface NewMemberGuideChannel {
  channelId: string;
  label: string;
  channelType?: number;
  /** The compact, postable channel link. */
  link: string;
  /** Zero-based position within the guide, matching input order. */
  index: number;
}

/** An offered channel that was skipped, with the reason it was omitted. */
export interface NewMemberGuideSkip {
  channelId: string;
  label: string;
  reason: OnboardingChannelSkipReason;
}

export interface NewMemberChannelGuide {
  guildId: string;
  /**
   * The compact, Discord-ready plain-text message. Empty when no channels
   * survive the filters, so callers can post nothing instead of an empty
   * guide.
   */
  text: string;
  /** Included channels, in stable input order. */
  channels: NewMemberGuideChannel[];
  /** Skipped channels, in stable input order. */
  skipped: NewMemberGuideSkip[];
}

/** Hard cap for a new-member guide: up to five channels. */
export const NEW_MEMBER_CHANNEL_GUIDE_MAX = 5;

/** Default heading when the caller does not supply one. */
export const NEW_MEMBER_CHANNEL_GUIDE_HEADING = 'Where to start in this server';

/**
 * Build the compact, in-client channel link the codebase already uses for
 * channel URLs (see `worker/lib/publisher.ts`).
 */
export function discordChannelLink(guildId: string, channelId: string): string {
  return `https://discord.com/channels/${guildId}/${channelId}`;
}

/**
 * Build a short, Discord-ready channel guide from an ordered list of approved
 * channels.
 *
 * - Stable order: entries are emitted in the order they are given; no
 *   re-sorting happens.
 * - Skips duplicates (same channel id), unavailable channels, and unviewable
 *   channels, recording each skip with its reason.
 * - Caps the guide at {@link NEW_MEMBER_CHANNEL_GUIDE_MAX} entries; extras are
 *   recorded as `over_limit` skips.
 */
export function buildNewMemberChannelGuide(params: {
  guildId: string;
  channels: OnboardingChannelEntry[];
  heading?: string;
}): NewMemberChannelGuide {
  const { guildId } = params;
  const seen = new Set<string>();
  const channels: NewMemberGuideChannel[] = [];
  const skipped: NewMemberGuideSkip[] = [];

  for (const entry of params.channels) {
    const channelId = (entry?.channelId ?? '').trim();
    const label = (entry?.label ?? '').trim() || (channelId ? 'Channel' : 'Unknown channel');

    // A channel with no usable id cannot be linked; treat it as unavailable.
    if (!channelId) {
      skipped.push({ channelId: '', label, reason: 'unavailable' });
      continue;
    }

    // A channel's own viability comes before dedup or the cap: if it is
    // unavailable or unviewable it can never be included, so report that first.
    if (entry.available === false) {
      skipped.push({ channelId, label, reason: 'unavailable' });
      continue;
    }
    if (entry.viewable === false) {
      skipped.push({ channelId, label, reason: 'unviewable' });
      continue;
    }

    // Deduplicate by channel id, keeping the first occurrence to stay stable.
    if (seen.has(channelId)) {
      skipped.push({ channelId, label, reason: 'duplicate' });
      continue;
    }

    // Enforce the cap after the channel is known to be includable.
    if (channels.length >= NEW_MEMBER_CHANNEL_GUIDE_MAX) {
      skipped.push({ channelId, label, reason: 'over_limit' });
      continue;
    }

    seen.add(channelId);
    channels.push({
      channelId,
      label,
      channelType: entry.channelType,
      link: discordChannelLink(guildId, channelId),
      index: channels.length,
    });
  }

  const text =
    channels.length > 0
      ? `${params.heading?.trim() || NEW_MEMBER_CHANNEL_GUIDE_HEADING}\n${channels
          .map((channel) => `- ${channel.label}: ${channel.link}`)
          .join('\n')}`
      : '';

  return { guildId, text, channels, skipped };
}
