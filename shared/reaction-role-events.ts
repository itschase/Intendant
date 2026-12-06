const eventKinds = new Map([
  ['MESSAGE_REACTION_ADD', 'add'], ['MESSAGE_REACTION_REMOVE', 'remove'],
  ['MESSAGE_REACTION_REMOVE_ALL', 'clear'], ['MESSAGE_REACTION_REMOVE_EMOJI', 'clear_emoji'],
] as const);
type Kind = typeof eventKinds extends Map<string, infer T> ? T : never;
const identifier = (value: unknown): value is string => typeof value === 'string' && /^\d{17,20}$/.test(value);
const record = (value: unknown): Record<string, unknown> | null =>
  value && typeof value === 'object' && !Array.isArray(value) ? value as Record<string, unknown> : null;

export interface ReactionRoleEvent {
  version: 1;
  type: 'reaction_role';
  kind: Kind;
  guildId: string;
  channelId: string;
  messageId: string;
  emojiKey: string | null;
  memberId: string | null;
  observedAt: number;
  sessionId: string;
  sequence: number;
}

export function reactionEmojiKey(value: string) {
  const input = value.trim().normalize('NFC').replace(/\ufe0f/g, '');
  const custom = /^<a?:\w{2,32}:(\d{17,20})>$/.exec(input)?.[1];
  if (custom || /^\d{17,20}$/.test(input)) return 'custom:' + (custom ?? input);
  if (!input || input.length > 40 || !/^[\p{Extended_Pictographic}\p{Emoji_Component}\p{Regional_Indicator}\p{Mark}]+$/u.test(input) ||
      !/\p{Extended_Pictographic}|\p{Regional_Indicator}|[0-9#*]\u20e3/u.test(input)) return null;
  return 'unicode:' + input;
}

export function isReactionRoleEvent(value: unknown): value is ReactionRoleEvent {
  const e = record(value);
  if (!e || e.type !== 'reaction_role' || e.version !== 1 ||
      ![e.guildId, e.channelId, e.messageId].every(identifier) ||
      typeof e.observedAt !== 'number' || !Number.isSafeInteger(e.observedAt) || e.observedAt <= 0 ||
      typeof e.sequence !== 'number' || !Number.isSafeInteger(e.sequence) || e.sequence < 0 ||
      typeof e.sessionId !== 'string' || !/^[\w-]{1,128}$/.test(e.sessionId)) return false;
  if (e.kind === 'clear') return e.emojiKey === null && e.memberId === null;
  const emoji = typeof e.emojiKey === 'string' && (e.emojiKey.startsWith('custom:')
    ? reactionEmojiKey(e.emojiKey.slice(7)) : e.emojiKey.startsWith('unicode:') ? reactionEmojiKey(e.emojiKey.slice(8)) : null);
  if (!emoji || emoji !== e.emojiKey) return false;
  return e.kind === 'clear_emoji' ? e.memberId === null : (e.kind === 'add' || e.kind === 'remove') && identifier(e.memberId);
}

export function normalizeReactionRoleDispatch(frame: unknown, sessionId: string, observedAt: number): ReactionRoleEvent | null {
  const packet = record(frame);
  if (!packet || packet.op !== 0 || typeof packet.t !== 'string') return null;
  const kind = eventKinds.get(packet.t as Parameters<typeof eventKinds.get>[0]);
  const data = record(packet.d);
  if (!kind || !data || data.burst === true || (data.type !== undefined && data.type !== 0)) return null;
  const member = record(data.member);
  if (kind === 'add' && record(member?.user)?.bot === true) return null;
  const emoji = record(data.emoji);
  const payload = {
    version: 1, type: 'reaction_role', kind, guildId: data.guild_id,
    channelId: data.channel_id, messageId: data.message_id, observedAt, sessionId, sequence: packet.s,
    memberId: kind === 'add' || kind === 'remove' ? data.user_id : null,
    emojiKey: kind === 'clear' ? null : emoji ? (identifier(emoji.id) ? 'custom:' + emoji.id :
      typeof emoji.name === 'string' ? reactionEmojiKey(emoji.name) : null) : null,
  };
  return isReactionRoleEvent(payload) ? payload : null;
}
