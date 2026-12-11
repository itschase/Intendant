export const rolePredicates = [
  { id: 'any', label: 'Has any' }, { id: 'all', label: 'Has all' },
  { id: 'missing_any', label: 'Missing any' }, { id: 'none', label: 'Has none' },
  { id: 'exactly', label: 'Has exactly' }, { id: 'at_least', label: 'Has at least' },
  { id: 'at_most', label: 'Has at most' }, { id: 'more_than', label: 'Has more than' },
  { id: 'fewer_than', label: 'Has fewer than' },
] as const;
export type RolePredicate = (typeof rolePredicates)[number]['id'];
export type RoleCondition = { guildId: string; roleIds: string[]; predicate: RolePredicate; count: number };
type RoleAction = { guildId: string; roleId: string; operation: 'add' | 'remove' };
export type NetworkRoleRehearsalRule = {
  version: 1;
  id: string;
  name: string;
  enabled: boolean;
  priority: number;
  conditions: RoleCondition[];
  actions: RoleAction[];
};
export interface NetworkRoleRuleDraft {
  revision: string | null;
  rules: NetworkRoleRehearsalRule[];
  updatedAt: number | null;
}

export const networkRoleRuleDraftLimit = 4;

const record = (value: unknown): value is Record<string, unknown> => Boolean(value && typeof value === 'object' && !Array.isArray(value));
const snowflake = (value: unknown): value is string => typeof value === 'string' && /^[1-9]\d{16,19}$/.test(value);

export function parseNetworkRoleRuleDraft(input: unknown, source: string, target: string): NetworkRoleRehearsalRule[] | null {
  if (!Array.isArray(input) || input.length > networkRoleRuleDraftLimit) return null;
  const parsed: NetworkRoleRehearsalRule[] = [];
  for (const raw of input) {
    if (!record(raw) || raw.version !== 1 || typeof raw.id !== 'string' || !/^[a-f0-9-]{36}$/.test(raw.id) ||
        typeof raw.name !== 'string' || !raw.name.trim() || raw.name.length > 80 || typeof raw.enabled !== 'boolean' ||
        typeof raw.priority !== 'number' || !Number.isSafeInteger(raw.priority) || raw.priority < 0 || raw.priority > 1000 ||
        !Array.isArray(raw.conditions) || raw.conditions.length < 1 || raw.conditions.length > 4 ||
        !Array.isArray(raw.actions) || raw.actions.length < 1 || raw.actions.length > 8) return null;
    const conditions: RoleCondition[] = [];
    for (const item of raw.conditions) {
      if (!record(item) || item.guildId !== source || !Array.isArray(item.roleIds) || item.roleIds.length < 1 ||
          item.roleIds.length > 10 || !item.roleIds.every(snowflake) || new Set(item.roleIds).size !== item.roleIds.length ||
          typeof item.count !== 'number' || !Number.isSafeInteger(item.count) || item.count < 0 || item.count > 10) return null;
      const predicate = rolePredicates.find(option => option.id === item.predicate)?.id;
      if (!predicate || (needsRoleCount(predicate) && item.count > item.roleIds.length)) return null;
      conditions.push({ guildId: source, roleIds: item.roleIds, predicate, count: item.count });
    }
    const actions: NetworkRoleRehearsalRule['actions'] = [];
    for (const item of raw.actions) {
      if (!record(item) || item.guildId !== target || !snowflake(item.roleId) ||
          (item.operation !== 'add' && item.operation !== 'remove')) return null;
      actions.push({ guildId: target, roleId: item.roleId, operation: item.operation });
    }
    parsed.push({ version: 1, id: raw.id, name: raw.name.trim(), enabled: raw.enabled, priority: raw.priority, conditions, actions });
  }
  return new Set(parsed.map(rule => rule.id)).size === parsed.length ? parsed : null;
}
export type RoleObservation = ReadonlyMap<string, ReadonlySet<string>>;
type RuleStatus = 'matched' | 'not_matched' | 'unknown' | 'disabled';
type RuleError = 'invalid_rule' | 'unavailable_role' | 'conflicting_actions' | 'cycle';

export function needsRoleCount(predicate: RolePredicate) {
  return predicate !== 'any' && predicate !== 'all' && predicate !== 'missing_any' && predicate !== 'none';
}

function matches(condition: RoleCondition, set: ReadonlySet<string>) {
  const size = condition.roleIds.length;
  const count = condition.roleIds.filter(id => set.has(id)).length;
  switch (condition.predicate) {
    case 'any': return count > 0;
    case 'all': return count === size;
    case 'missing_any': return count < size;
    case 'none': return count === 0;
    case 'exactly': return count === condition.count;
    case 'at_least': return count >= condition.count;
    case 'at_most': return count <= condition.count;
    case 'more_than': return count > condition.count;
    case 'fewer_than': return count < condition.count;
  }
}

// Discord snowflakes are unique across guilds; the current inventory still has
// to verify that each ID belongs to the exact scope of its condition or action.
function hasRoleCycle(edges: ReadonlyMap<string, ReadonlySet<string>>) {
  const active = new Set<string>();
  const done = new Set<string>();
  function visit(role: string): boolean {
    if (active.has(role)) return true;
    if (done.has(role)) return false;
    active.add(role);
    for (const child of edges.get(role) ?? []) if (visit(child)) return true;
    active.delete(role);
    done.add(role);
    return false;
  }
  return [...edges.keys()].some(visit);
}

export function rehearseNetworkRoleRules(rules: readonly NetworkRoleRehearsalRule[], catalog: RoleObservation, observation: RoleObservation) {
  const fail = (error: RuleError, ruleId?: string) => ({ ok: false, error, ruleId } as const);
  const ids = new Set<string>();
  const edges = new Map<string, Set<string>>();
  if (rules.length > 24) return fail('invalid_rule');
  for (const rule of rules) {
    if (rule.version !== 1 || !rule.id || ids.has(rule.id) || !rule.name.trim() || rule.name.length > 80 ||
        !Number.isSafeInteger(rule.priority) || rule.priority < 0 || rule.priority > 1000 ||
        !rule.conditions.length || rule.conditions.length > 4 || !rule.actions.length || rule.actions.length > 8) {
      return fail('invalid_rule', rule.id);
    }
    ids.add(rule.id);
    const actions = new Set<string>();
    for (const action of rule.actions) {
      if (!catalog.get(action.guildId)?.has(action.roleId)) return fail('unavailable_role', rule.id);
      if (actions.has(action.roleId)) return fail('conflicting_actions', rule.id);
      actions.add(action.roleId);
    }
    for (const condition of rule.conditions) {
      if (!rolePredicates.some(predicate => predicate.id === condition.predicate) ||
          !condition.roleIds.length || condition.roleIds.length > 10 || new Set(condition.roleIds).size !== condition.roleIds.length ||
          (needsRoleCount(condition.predicate) && (!Number.isSafeInteger(condition.count) ||
            condition.count < 0 || condition.count > condition.roleIds.length))) return fail('invalid_rule', rule.id);
      for (const role of condition.roleIds) {
        if (!catalog.get(condition.guildId)?.has(role)) return fail('unavailable_role', rule.id);
        if (!rule.enabled) continue;
        const next = edges.get(role) ?? new Set<string>();
        rule.actions.forEach(action => next.add(action.roleId));
        edges.set(role, next);
      }
    }
  }
  if (hasRoleCycle(edges)) return fail('cycle');

  const outcomes: { id: string; status: RuleStatus; conditions: (boolean | null)[] }[] = [];
  const candidates = new Map<string, { action: RoleAction; by: string; priority: number; known: boolean }[]>();
  for (const rule of rules) {
    const conditions = rule.conditions.map(condition => {
      const observed = observation.get(condition.guildId);
      return observed ? matches(condition, observed) : null;
    });
    const status = !rule.enabled ? 'disabled' : conditions.includes(false) ? 'not_matched'
      : conditions.includes(null) ? 'unknown' : 'matched';
    outcomes.push({ id: rule.id, status, conditions });
    if (status !== 'matched' && status !== 'unknown') continue;
    for (const action of rule.actions) {
      const list = candidates.get(action.roleId) ?? [];
      list.push({ action, by: rule.id, priority: rule.priority, known: status === 'matched' });
      candidates.set(action.roleId, list);
    }
  }
  const decisions = Array.from(candidates.values(), candidatesForRole => {
    const priority = Math.max(...candidatesForRole.map(candidate => candidate.priority));
    const best = candidatesForRole.filter(candidate => candidate.priority === priority);
    return {
      guildId: best[0].action.guildId, roleId: best[0].action.roleId,
      operation: best.some(candidate => !candidate.known) ? 'unknown' as const
        : best.every(candidate => candidate.action.operation === best[0].action.operation)
          ? best[0].action.operation : 'conflict' as const,
      matchingRules: best.map(candidate => candidate.by), priority,
    };
  });
  return { ok: true, outcomes, decisions } as const;
}
