import type { GuildRoleItem, GuildRolesResponse } from '../../shared/types';

export const roleDisplayLimit = 10;
export type DisplayOperation = {
  id: string;
  expected: { name: string; hoist: boolean };
  update: { name?: string; hoist?: boolean };
};
export const displayStatuses = ['ready', 'unchanged', 'blocked', 'applied', 'failed', 'unknown', 'not_attempted'] as const;
export type DisplayStatus = typeof displayStatuses[number];
export type DisplayResult = { items: { id: string; status: DisplayStatus; detail: string }[]; retryAfterSeconds?: number; auditRecorded?: boolean };

export function displayRoleEligible(role: GuildRoleItem): boolean {
  return role.manageability === 'manageable' && role.hierarchyRelation === 'below_bot' &&
    !role.managed && !role.isEveryone && !role.isBotHighestRole && !role.botHoldsRole;
}

export function canPlanRoleDisplay(inventory: GuildRolesResponse): boolean {
  return inventory.userAuthority.authorized && inventory.userAuthority.reason === 'owner' &&
    inventory.installationStatus === 'installed' && !inventory.rateLimited &&
    (inventory.botRoleContext.botHasManageRoles === true || inventory.botRoleContext.botHasAdministrator === true);
}

export function readDisplayResult(raw: unknown, changes: readonly DisplayOperation[]): DisplayResult {
  if (!raw || typeof raw !== 'object' || !('items' in raw) || !Array.isArray(raw.items) ||
      raw.items.length !== changes.length) throw new Error('Intendant did not return a complete result. Recheck Discord before trying again.');
  const remaining = new Set(changes.map(item => item.id));
  const items = raw.items.map((item: unknown) => {
    if (!item || typeof item !== 'object' || !('id' in item) || typeof item.id !== 'string' || !remaining.delete(item.id) ||
      !('status' in item) || !displayStatuses.some(status => status === item.status) ||
      !('detail' in item) || typeof item.detail !== 'string') throw new Error('Intendant could not verify the result. Recheck Discord before trying again.');
    return { id: item.id, status: item.status as DisplayStatus, detail: item.detail.slice(0, 220) };
  });
  const retry = 'retryAfterSeconds' in raw && typeof raw.retryAfterSeconds === 'number' && Number.isFinite(raw.retryAfterSeconds) &&
    raw.retryAfterSeconds > 0 ? Math.ceil(raw.retryAfterSeconds) : undefined;
  return { items, retryAfterSeconds: retry, ...('auditRecorded' in raw && raw.auditRecorded === false && { auditRecorded: false }) };
}

export function roleDisplayRetryUntil(seconds: number, now = Date.now()): number {
  return now + seconds * 1000;
}

export class RoleDisplayThrottle extends Error {
  constructor(readonly retryAfterSeconds?: number) {
    super('Discord asked us to wait. Nothing will retry automatically.');
  }
}

export async function submitRoleDisplay(
  guildId: string, csrfToken: string, mode: 'preview' | 'apply', changes: readonly DisplayOperation[],
): Promise<DisplayResult> {
  const response = await fetch('/api/guilds/' + encodeURIComponent(guildId) + '/roles/batch-display', {
    method: 'POST', credentials: 'same-origin',
    headers: { 'Content-Type': 'application/json', 'X-CSRF-Token': csrfToken },
    body: JSON.stringify({ mode, changes }),
  });
  if (!response.ok) {
    const delay = Number(response.headers.get('Retry-After'));
    if (response.status === 429 || (response.status === 503 && Number.isFinite(delay) && delay > 0)) {
      throw new RoleDisplayThrottle(Number.isFinite(delay) && delay > 0 ? Math.ceil(delay) : undefined);
    }
    if (response.status === 401 || response.status === 403) throw new Error('Current owner access could not be verified. Recheck the server.');
    throw new Error(mode === 'apply' ? 'The outcome is not confirmed. Recheck the roles before trying again.' : 'Could not check this plan. Recheck the roles and try again.');
  }
  return readDisplayResult(await response.json(), changes);
}
