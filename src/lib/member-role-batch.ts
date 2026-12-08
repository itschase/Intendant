import { memberRoleRowStates, type MemberRoleBatchRequest, type MemberRoleBatchResult } from '../../shared/member-role-batch';

const record = (value: unknown): value is Record<string, unknown> => !!value && typeof value === 'object' && !Array.isArray(value);
const positiveSeconds = (value: unknown) => typeof value === 'number' && Number.isFinite(value) && value > 0 ? Math.ceil(value) : undefined;

export function parseMemberRoleBatchResult(value: unknown, plan: MemberRoleBatchRequest): MemberRoleBatchResult {
  if (!record(value) || typeof value.detail !== 'string' || !Array.isArray(value.rows) ||
      value.rows.length !== plan.memberIds.length ||
      !value.rows.every((row, index) => record(row) && row.id === plan.memberIds[index] && typeof row.detail === 'string' &&
        memberRoleRowStates.some(status => status === row.status))) throw new Error('Intendant could not confirm this request.');
  return {
    detail: value.detail.slice(0, 250),
    rows: value.rows.map(row => ({ id: row.id, status: row.status, detail: row.detail.slice(0, 220) })),
    roleName: typeof value.roleName === 'string' ? value.roleName.slice(0, 100) : undefined,
    review: plan.mode === 'preview' && typeof value.review === 'string' && /^\d{13}\.[a-f0-9]{64}$/.test(value.review) &&
      value.rows.some(row => row.status === 'ready') && value.rows.every(row => row.status === 'ready' || row.status === 'unchanged')
      ? value.review : undefined,
    retryAfterSeconds: positiveSeconds(value.retryAfterSeconds),
    auditRecorded: value.auditRecorded === false ? false : undefined,
  };
}

export async function submitMemberRoleBatch(guildId: string, csrfToken: string, plan: MemberRoleBatchRequest) {
  const response = await fetch('/api/guilds/' + encodeURIComponent(guildId) + '/roles/member-batch', {
    credentials: 'same-origin', method: 'POST',
    headers: { 'Content-Type': 'application/json', 'X-CSRF-Token': csrfToken }, body: JSON.stringify(plan),
  });
  if (!response.ok) {
    if (response.status === 403) throw new Error('Discord could not verify your permission to manage roles.');
    if (response.status === 401) throw new Error('Sign in to Discord again.');
    throw new Error('Intendant could not confirm this request.');
  }
  return parseMemberRoleBatchResult(await response.json(), plan);
}
