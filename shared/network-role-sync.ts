export type NetworkRoleMapping = {
  id: string;
  sourceGuildId: string;
  targetGuildId: string;
  sourceRoleId: string;
  targetRoleId: string;
  approved: boolean;
};

export type NetworkRoleChange =
  | { action: 'propose'; ownerGuildId: string; peerGuildId: string; sourceRoleId: string; targetRoleId: string }
  | { action: 'approve' | 'remove'; mappingId: string }
  | { action: 'sync' | 'preview'; mappingId: string; memberId: string };

export const networkRoleHistoryLimit = 20;
export const networkRoleHistoryWindowMs = 24 * 60 * 60 * 1000;

export type NetworkRoleHistoryStatus = 'pending' | 'applied' | 'rejected' | 'uncertain';
export type NetworkRoleHistoryReceipt = { startedAt: number; status: NetworkRoleHistoryStatus };
export type NetworkRoleHistory = { checks: NetworkRoleHistoryReceipt[]; checkedAt: number };

export type NetworkRoleSyncResult = 'already_has_role' | 'applied' | 'rejected' | 'uncertain' | 'limited';
export type NetworkRolePreviewResult = 'would_add' | 'already_has_role' | 'rejected';
