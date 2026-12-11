import { setupGoalItems, setupGoalKeys, type SetupGoalKey } from './setup-progress';
import type { NavTab } from '../../shared/types';

export const setupGoals = [
  { key: 'announcements', title: 'Welcome and goodbye', tab: 'announcements', action: 'Open Announcements', ownerOnly: true,
    next: 'Draft a message and choose its channel. Check delivery before relying on member events.' },
  { key: 'creator', title: 'Creator Hub', tab: 'creator-hub', action: 'Open Creator Hub', ownerOnly: false,
    next: 'Add creator profiles and preview the hub. Posting it needs a Discord channel Intendant can write to.' },
  { key: 'network', title: 'Server Network', tab: 'networks', action: 'Open Server Network', ownerOnly: true,
    next: 'Choose another installed server you manage. Administrator on both servers lets you connect directly. Otherwise, an owner must review the connection.' },
  { key: 'roles', title: 'Role Panels', tab: 'role-panels', action: 'Open Role Panels', ownerOnly: true,
    next: 'Choose the roles members can claim. Intendant needs Manage Roles, and those roles must be below its highest role.' },
] as const satisfies readonly { key: SetupGoalKey; title: string; tab: NavTab; action: string; ownerOnly: boolean; next: string }[];

export type SetupPlanEvidence = {
  isOwner: boolean;
  isAdministrator?: boolean;
  installation: 'installed' | 'not_installed' | 'unverified';
  administrator: boolean | null;
  rolesAboveBot: number | undefined;
};

export type SetupPlanRow = {
  goal: (typeof setupGoals)[number];
  done: number;
  total: number;
  nextItem: string | undefined;
  status: 'owner-needed' | 'install-needed' | 'check-needed' | 'permissions-needed' | 'role-order' | 'workspace';
  requirement: string;
};

export function readSetupPlan(key: string | null): SetupGoalKey[] {
  if (!key) return [];
  try {
    const stored = window.localStorage.getItem(key);
    if (!stored || stored.length > 180) return [];
    const raw: unknown = JSON.parse(stored);
    if (!Array.isArray(raw)) return [];
    return [...new Set(raw.filter((item): item is SetupGoalKey => setupGoalKeys.some(goal => goal === item)))];
  } catch {
    return [];
  }
}

export function writeSetupPlan(key: string, order: readonly SetupGoalKey[]): boolean {
  try {
    if (order.length) window.localStorage.setItem(key, JSON.stringify(order));
    else window.localStorage.removeItem(key);
    return true;
  } catch {
    return false;
  }
}

export function moveSetupPriority(
  order: readonly SetupGoalKey[],
  goal: SetupGoalKey,
  direction: -1 | 1,
): SetupGoalKey[] {
  const index = order.indexOf(goal);
  const destination = index + direction;
  const next = [...order];
  if (index !== -1 && destination >= 0 && destination < next.length) {
    [next[index], next[destination]] = [next[destination], next[index]];
  }
  return next;
}

export function canManageSetupGoal(goal: (typeof setupGoals)[number], evidence: SetupPlanEvidence) {
  return !goal.ownerOnly || evidence.isOwner || (goal.key === 'network' && evidence.isAdministrator === true);
}

function goalState(goal: (typeof setupGoals)[number], evidence: SetupPlanEvidence): Pick<SetupPlanRow, 'status' | 'requirement'> {
  if (!canManageSetupGoal(goal, evidence)) {
    return { status: 'owner-needed', requirement: goal.key === 'network' ? 'Discord Administrator is required.' : 'Ask the server owner to set this up.' };
  }
  if (evidence.installation === 'not_installed') {
    return { status: 'install-needed', requirement: 'Install Intendant before using it in Discord.' };
  }
  if (evidence.installation === 'unverified' || evidence.administrator === null) {
    return { status: 'check-needed', requirement: 'Recheck bot access before relying on it in Discord.' };
  }
  if (!evidence.administrator) {
    return { status: 'permissions-needed', requirement: 'Restore the bot’s Administrator access.' };
  }
  if (goal.key === 'roles' && evidence.rolesAboveBot !== 0) {
    return { status: 'role-order', requirement: 'Check that the roles members can claim are below Intendant.' };
  }
  if (goal.key === 'announcements') {
    return { status: 'workspace', requirement: 'Verify the destination and test delivery in Announcements.' };
  }
  if (goal.key === 'network') {
    return { status: 'workspace', requirement: 'Check both installations before connecting servers.' };
  }
  if (goal.key === 'creator') {
    return { status: 'workspace', requirement: 'Check the publishing channel in Creator Hub.' };
  }
  return { status: 'workspace', requirement: 'Review the selected roles and channel in Role Panels.' };
}

export function buildSetupPlan(
  order: readonly SetupGoalKey[],
  checked: Partial<Record<SetupGoalKey, readonly number[]>>,
  evidence: SetupPlanEvidence,
): SetupPlanRow[] {
  return order.flatMap(key => {
    const goal = setupGoals.find(item => item.key === key);
    if (!goal) return [];
    const items: readonly string[] = setupGoalItems[key];
    const checkedItems = checked[key] ?? [];
    return [{
      goal,
      done: items.filter((_, index) => checkedItems.includes(index)).length,
      total: items.length,
      nextItem: items.find((_, index) => !checkedItems.includes(index)),
      ...goalState(goal, evidence),
    }];
  });
}

export function formatSetupPlan(rows: readonly SetupPlanRow[]): string {
  return [
    'Intendant setup plan',
    'Personal checklist only. Verify Discord access and delivery before relying on this plan.',
    '',
    ...rows.map((row, index) => {
      const progress = row.nextItem ? 'Next checklist item: ' + row.nextItem : 'Personal checklist complete.';
      return (index + 1) + '. ' + row.goal.title + (row.status === 'owner-needed' ? '' : ' (' + row.done + '/' + row.total + ' checked)') + '\n   ' +
        (row.status === 'owner-needed' ? row.requirement : progress + '\n   ' + row.requirement);
    }),
  ].join('\n');
}
