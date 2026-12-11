import type { SocialAlertDeliveryRecord } from './types';

export interface NetworkSocialServer {
  id: string;
  name: string;
  networkOwnerGuildId: string;
}

export interface NetworkSocialDestination {
  guildId: string;
  channelId: string;
  channelName: string;
  roleIds: string[];
  enabled: boolean;
  ruleId?: string;
  latest?: { status: SocialAlertDeliveryRecord['status']; at: string };
}

export interface NetworkSocialWorkspace {
  servers: NetworkSocialServer[];
  destinations: NetworkSocialDestination[];
}

export interface NetworkSocialOptions {
  channels: Array<{ id: string; name: string }>;
  roles: Array<{ id: string; name: string; colorHex: string | null; position: number }>;
}

export interface NetworkSocialSave {
  enabled: boolean;
  guildId: string;
  channelId: string;
  roleIds: string[];
}
