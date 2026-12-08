import type { GuildRolesResponse } from '../../shared/types';

export type ReorderPlan = { expected: { id: string; position: number }[]; orderedIds: string[] };
const statuses = ['ready', 'applied', 'unchanged', 'blocked', 'unknown'] as const;
type Status = typeof statuses[number];
export type ReorderResult = {
  status: Status;
  detail: string;
  lockedRoleIds?: string[];
  retryAfterSeconds?: number;
  auditRecorded?: boolean;
};

const ids = /^\d{17,20}$/;
export function currentReorderSnapshot(inventory: GuildRolesResponse): ReorderPlan | null {
  const roleIds = new Set(inventory.roles.map(role => role.id));
  if (!inventory.userAuthority.authorized || inventory.installationStatus !== 'installed' || inventory.rateLimited ||
      !inventory.lastSuccessfulCheckAt || inventory.lastSuccessfulCheckAt !== inventory.checkedAt ||
      roleIds.size !== inventory.roles.length || !roleIds.has(inventory.guild.id) || inventory.roles.length > 300 ||
      inventory.roles.some(role => !ids.test(role.id) || !Number.isSafeInteger(role.position) || role.position < 0)) return null;
  const expected = inventory.roles.map(role => ({ id: role.id, position: role.position })).sort((a, b) =>
    a.id === inventory.guild.id ? 1 : b.id === inventory.guild.id ? -1 : b.position - a.position || (BigInt(a.id) < BigInt(b.id) ? -1 : 1));
  return { expected, orderedIds: expected.map(role => role.id) };
}

function positiveSeconds(value: unknown): number | undefined {
  return typeof value === 'number' && Number.isFinite(value) && value > 0 ? Math.ceil(value) : undefined;
}

export function readReorderResult(value: unknown, plan: ReorderPlan): ReorderResult {
  if (!value || typeof value !== 'object' ||
      !('status' in value) || !statuses.some(status => status === value.status) ||
      !('detail' in value) || typeof value.detail !== 'string') throw new Error('Intendant did not return a verified result.');
  const ids = new Set(plan.expected.map(role => role.id));
  let lockedRoleIds: string[] | undefined;
  if ('lockedRoleIds' in value) {
    const list = value.lockedRoleIds;
    if (!Array.isArray(list) || list.length > ids.size || !list.every((id: unknown) => typeof id === 'string' && ids.has(id))) {
      throw new Error('Intendant did not return verified role limits.');
    }
    lockedRoleIds = [...new Set(list)];
  }
  return {
    status: value.status as Status, detail: value.detail.slice(0, 260), lockedRoleIds,
    retryAfterSeconds: 'retryAfterSeconds' in value ? positiveSeconds(value.retryAfterSeconds) : undefined,
    auditRecorded: 'auditRecorded' in value && value.auditRecorded === false ? false : undefined,
  };
}

export class ReorderRequestError extends Error {
  constructor(message: string, readonly retryAfterSeconds?: number) { super(message); }
}

export async function submitRoleReorder(
  guildId: string, token: string, mode: 'preview' | 'apply', plan: ReorderPlan,
): Promise<ReorderResult> {
  const response = await fetch('/api/guilds/' + encodeURIComponent(guildId) + '/roles/reorder', {
    method: 'POST', credentials: 'same-origin',
    headers: { 'Content-Type': 'application/json', 'X-CSRF-Token': token },
    body: JSON.stringify({ mode, expected: plan.expected, orderedIds: plan.orderedIds }),
  });
  if (!response.ok) {
    const delay = positiveSeconds(Number(response.headers.get('Retry-After')));
    if (response.status === 429 || delay) throw new ReorderRequestError('Discord asked us to wait. Nothing will retry automatically.', delay);
    if (response.status === 401) throw new ReorderRequestError('Discord could not verify your sign-in. Sign in again.');
    if (response.status === 403) throw new ReorderRequestError('Discord could not verify your permission to manage roles on this server.');
    throw new Error('Intendant did not confirm this request.');
  }
  return readReorderResult(await response.json(), plan);
}

export const reorderRetryAt = (seconds: number, now = Date.now()) => now + seconds * 1000;
