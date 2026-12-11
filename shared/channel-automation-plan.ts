/**
 * Deterministic planning for an opted-in source channel. This module performs no
 * reads or writes. The signed intake and durable executor must authoritatively
 * construct the event, destination checks and persisted cursor.
 */
import { reactionEmojiKey } from './reaction-role-events';
import { channelReactionLimit } from './channel-automation-settings';

const snowflake = (id: unknown): id is string => typeof id === 'string' && /^[1-9]\d{16,19}$/.test(id);
const emojiSegment = (emoji: string) =>
  typeof emoji === 'string' && emoji.length <= 96 && /^(?:custom|unicode):/.test(reactionEmojiKey(emoji) ?? '');

export type ChannelMessageEvent = {
  guildId: string;
  channelId: string;
  messageId: string;
  author: 'human' | 'bot' | 'webhook' | 'unknown';
  kind: 'ordinary' | 'system' | 'unknown';
  observedAtMs: number;
};

export type ChannelAutomationConfig = {
  guildId: string;
  channelId: string;
  revision: number;
  active: boolean;
  reaction?: { emoji: string };
  additionalReactions?: string[];
  thread?: { name: string };
  sticky?: { content: string; everyMessages: number; minimumIntervalMs: number };
};

export type ChannelAutomationCursor = {
  lastMessageId: string;
  stickyCount: number;
  lastStickyScheduledAtMs: number | null;
};

export type ChannelAction =
  | { type: 'reaction'; emoji: string }
  | { type: 'thread'; name: string }
  | { type: 'sticky'; content: string; suppressMentions: true };

type RunAction = ChannelAction & { id: string };
type PlanResult =
  | { accepted: false; reason: 'ineligible' | 'replayed' | 'invalid_settings' }
  | { accepted: true; actions: RunAction[]; cursor: ChannelAutomationCursor };

export const MIN_STICKY_INTERVAL_MS = 30_000;

function validRules(config: ChannelAutomationConfig): boolean {
  const { reaction, additionalReactions, thread, sticky } = config;
  if (!Number.isSafeInteger(config.revision) || config.revision < 1) return false;
  if (reaction && !emojiSegment(reaction.emoji)) return false;
  if (additionalReactions?.length) {
    if (!reaction || additionalReactions.length >= channelReactionLimit || !additionalReactions.every(emojiSegment)) return false;
    const keys = [reaction.emoji, ...additionalReactions].map(reactionEmojiKey);
    if (new Set(keys).size !== keys.length) return false;
  }
  if (thread && (typeof thread.name !== 'string' || !thread.name.trim() || thread.name.trim().length > 100 || /[\r\n]/.test(thread.name))) return false;
  if (sticky && (typeof sticky.content !== 'string' || !sticky.content.trim() || sticky.content.length > 2000
    || !Number.isSafeInteger(sticky.everyMessages) || sticky.everyMessages < 1 || sticky.everyMessages > 1000
    || !Number.isSafeInteger(sticky.minimumIntervalMs) || sticky.minimumIntervalMs < MIN_STICKY_INTERVAL_MS
    || sticky.minimumIntervalMs > 7 * 86_400_000)) return false;
  return true;
}

/** Persist the reported cursor and enqueue action IDs together; never replay an uncertain send. */
export function planChannelAutomation(
  config: ChannelAutomationConfig,
  event: ChannelMessageEvent,
  cursor: ChannelAutomationCursor | null,
  capabilities: { addReaction: boolean; createThread: boolean; sendSticky: boolean },
): PlanResult {
  if (!config.active || !snowflake(event.guildId) || !snowflake(event.channelId) || !snowflake(event.messageId)
    || config.guildId !== event.guildId || config.channelId !== event.channelId
    || event.author !== 'human' || event.kind !== 'ordinary' || !Number.isSafeInteger(event.observedAtMs)
    || event.observedAtMs < 1) return { accepted: false, reason: 'ineligible' };
  if (!validRules(config)) return { accepted: false, reason: 'invalid_settings' };
  if (cursor && (!snowflake(cursor.lastMessageId) || !Number.isSafeInteger(cursor.stickyCount) || cursor.stickyCount < 0
    || (cursor.lastStickyScheduledAtMs !== null && (!Number.isSafeInteger(cursor.lastStickyScheduledAtMs) || cursor.lastStickyScheduledAtMs < 1)))) {
    return { accepted: false, reason: 'invalid_settings' };
  }
  if (cursor && BigInt(event.messageId) <= BigInt(cursor.lastMessageId)) {
    return { accepted: false, reason: 'replayed' };
  }

  const id = (type: ChannelAction['type']) => `channel-action:${event.guildId}:${event.channelId}:${event.messageId}:${type}`;
  const actions: RunAction[] = [];
  if (config.reaction && capabilities.addReaction) {
    actions.push({ type: 'reaction', emoji: config.reaction.emoji, id: id('reaction') });
    for (const emoji of config.additionalReactions ?? []) {
      actions.push({ type: 'reaction', emoji, id: id('reaction') + ':' + reactionEmojiKey(emoji) });
    }
  }
  if (config.thread && capabilities.createThread) actions.push({ type: 'thread', name: config.thread.name.trim(), id: id('thread') });
  const last = cursor?.lastStickyScheduledAtMs ?? null;
  const sticky = config.sticky;
  const count = sticky ? Math.min(sticky.everyMessages, (cursor?.stickyCount ?? 0) + 1) : 0;
  const due = sticky && capabilities.sendSticky && count >= sticky.everyMessages
    && (last === null || event.observedAtMs - last >= sticky.minimumIntervalMs);
  if (due) actions.push({ type: 'sticky', content: sticky.content, suppressMentions: true, id: id('sticky') });
  return {
    accepted: true,
    actions,
    cursor: { lastMessageId: event.messageId, stickyCount: due ? 0 : count,
      lastStickyScheduledAtMs: due ? event.observedAtMs : last },
  };
}
