export type ChannelAutomationAction = 'reaction' | 'thread';

export type ChannelAutomationOutcome =
  | 'pending' | 'applied' | 'already_exists' | 'blocked' | 'failed' | 'rate_limited' | 'unconfirmed' | 'changed'
  | 'emoji_unavailable' | 'message_missing';

export interface ChannelAutomationReceipt {
  messageId: string;
  action: ChannelAutomationAction;
  status: ChannelAutomationOutcome;
  attemptedAt: number;
}

export interface ChannelAutomationSetting {
  channelId: string;
  reaction: string;
  threadName: string;
  enabled: boolean;
  revision: number;
}

export interface ChannelAutomationWorkspace {
  scopedChannelIds: string[];
  settings: ChannelAutomationSetting[];
  recent: (ChannelAutomationReceipt & { channelId: string })[];
}
