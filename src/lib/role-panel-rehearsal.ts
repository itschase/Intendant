import { exceedsRolePanelLimit, lacksRolePanelOptionPrerequisite, planRolePanelSelection, type RolePanelSettings } from '../../shared/role-panels';

export type RehearsalHolding = 'none' | 'panel' | 'external';
export type RehearsalOutcome =
  | { status: 'blocked'; reason: 'required-role' | 'option-required-role' | 'selection-limit' | 'invalid' | 'external-conflict' | 'unverified' | 'unavailable' }
  | { status: 'planned'; add: string[]; remove: string[]; keep: string[] };

export function rehearseRolePanel({
  settings, choice, values, holding, eligible, assignable, optionPrerequisites = [],
}: {
  settings: RolePanelSettings;
  choice: string;
  values?: string[];
  holding: Record<string, RehearsalHolding>;
  eligible: boolean;
  optionPrerequisites?: readonly string[];
  assignable: ReadonlySet<string> | null;
}): RehearsalOutcome {
  const current = settings.options.filter(({ roleId }) => holding[roleId] === 'panel' || holding[roleId] === 'external')
    .map(({ roleId }) => roleId);
  if (settings.prerequisiteRoleId) {
    if (!eligible) return { status: 'blocked', reason: 'required-role' };
    current.push(settings.prerequisiteRoleId);
  }
  current.push(...optionPrerequisites);
  const plan = planRolePanelSelection(settings, choice, values, current);
  if (!plan) return { status: 'blocked', reason: 'invalid' };
  if (lacksRolePanelOptionPrerequisite(settings, plan.add, current)) return { status: 'blocked', reason: 'option-required-role' };
  const remove = plan.remove.filter(id => holding[id] === 'panel');
  const keep = plan.remove.filter(id => holding[id] !== 'panel');
  if (exceedsRolePanelLimit(settings, current, plan.add, remove)) return { status: 'blocked', reason: 'selection-limit' };
  if (keep.length && plan.add.length && settings.mode === 'one') {
    return { status: 'blocked', reason: 'external-conflict' };
  }
  if (plan.add.length || remove.length) {
    if (!assignable) return { status: 'blocked', reason: 'unverified' };
    if ([...plan.add, ...remove].some(id => !assignable.has(id))) return { status: 'blocked', reason: 'unavailable' };
  }
  return { status: 'planned', add: plan.add, remove, keep };
}
