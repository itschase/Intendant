import type { CommunityEventKind } from './community-events';

export const networkLogKinds = ['member_join', 'member_leave', 'ban_add', 'ban_remove'] as const satisfies readonly CommunityEventKind[];
export type NetworkLogKind = typeof networkLogKinds[number];

export const networkLogLabels: Record<NetworkLogKind, string> = {
  member_join: 'Member joined',
  member_leave: 'Member left',
  ban_add: 'Member banned',
  ban_remove: 'Member unbanned',
};

export function isNetworkLogKind(value: unknown): value is NetworkLogKind {
  return networkLogKinds.some(kind => kind === value);
}

export type NetworkLogOutcome = 'sent' | 'blocked' | 'failed' | 'unconfirmed' | 'rate_limited';
export interface NetworkLogSetting {
  kind: NetworkLogKind;
  targetGuildId: string | null;
  channelId: string | null;
  lastAttemptAt: number | null;
  lastOutcome: NetworkLogOutcome | null;
  coalescedCount: number;
  active: 0 | 1;
  linkSuspended?: 0 | 1;
}
