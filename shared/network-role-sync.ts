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
  | { action: 'sync'; mappingId: string; memberId: string };

export type NetworkRoleSyncResult = 'already_has_role' | 'applied' | 'rejected' | 'uncertain' | 'limited';
