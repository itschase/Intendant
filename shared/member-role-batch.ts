export const MAX_MEMBER_ROLE_BATCH = 10;
export type MemberRoleOperation = 'add' | 'remove';
export type MemberRoleBatchPlan = { roleId: string; operation: MemberRoleOperation; memberIds: string[] };
export type MemberRoleBatchRequest = MemberRoleBatchPlan & (
  { mode: 'preview' } | { mode: 'apply'; review: string }
);
export const memberRoleRowStates = ['ready', 'unchanged', 'blocked', 'applied', 'unknown', 'not_attempted'] as const;
export type MemberRoleBatchRow = { id: string; status: typeof memberRoleRowStates[number]; detail: string };
export type MemberRoleBatchResult = {
  rows: MemberRoleBatchRow[];
  detail: string;
  roleName?: string;
  review?: string;
  retryAfterSeconds?: number;
  auditRecorded?: boolean;
};
