export type ChannelAutomationAction = 'reaction' | 'thread';

export type ChannelAutomationOutcome =
  | 'pending' | 'applied' | 'already_exists' | 'blocked' | 'failed' | 'rate_limited' | 'unconfirmed' | 'changed'
  | 'emoji_unavailable' | 'message_missing';

export interface ChannelAutomationReceipt {
  messageId: string;
  action: ChannelAutomationAction;
  status: ChannelAutomationOutcome;
  attemptedAt: number;
  emoji?: string | null;
}

export interface ChannelAutomationSetting {
  channelId: string;
  reaction: string;
  threadName: string;
  enabled: boolean;
  revision: number;
  cooldownSeconds?: number;
}

export interface ChannelAutomationWorkspace {
  scopedChannelIds: string[];
  settings: ChannelAutomationSetting[];
  recent: (ChannelAutomationReceipt & { channelId: string })[];
}
import { reactionEmojiKey } from './reaction-role-events';

export const channelReactionLimit = 5;
export const defaultChannelCooldownSeconds = 30;
export const minimumReactionSetCooldownSeconds = 300;

export function parseChannelReactions(text: string): string[] | null {
  const emojis = text.trim().split(/\s+/u).filter(Boolean);
  if (emojis.length > channelReactionLimit) return null;
  const keys = emojis.map(reactionEmojiKey);
  if (keys.some((key, i) => !key || (key.startsWith('custom:') && !/^<a?:\w{2,32}:\d{17,20}>$/.test(emojis[i]))) ||
      new Set(keys).size !== keys.length) return null;
  return emojis;
}
