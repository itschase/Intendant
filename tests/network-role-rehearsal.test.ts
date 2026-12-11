import { expect, it } from 'vitest';
import { rehearseNetworkRoleRules, type NetworkRoleRehearsalRule, type RolePredicate } from '../shared/network-role-rehearsal';

const source = 'source';
const target = 'target';
const catalog = new Map([[source, new Set(['first', 'second'])], [target, new Set(['reward', 'other'])]]);
const observe = (...roles: string[]) => new Map([[source, new Set(roles)]]);
const rule = (predicate: RolePredicate, count = 1): NetworkRoleRehearsalRule => ({
  version: 1, id: 'rule', name: 'Test rule', enabled: true, priority: 100,
  conditions: [{ guildId: source, roleIds: ['first', 'second'], predicate, count }],
  actions: [{ guildId: target, roleId: 'reward', operation: 'add' }],
});

it.each([
  ['any', 0, false, true, true], ['all', 0, false, false, true],
  ['missing_any', 0, true, true, false], ['none', 0, true, false, false],
  ['exactly', 1, false, true, false], ['at_least', 1, false, true, true],
  ['at_most', 1, true, true, false], ['more_than', 1, false, false, true],
  ['fewer_than', 1, true, false, false], ['exactly', 0, true, false, false],
] satisfies [RolePredicate, number, boolean, boolean, boolean][])(
  '%s applies count %i independently of an empty observation',
  (predicate, count, zero, one, two) => {
    for (const [roles, matched] of [[[], zero], [['first'], one], [['first', 'second'], two]] as const) {
      const result = rehearseNetworkRoleRules([rule(predicate, count)], catalog, observe(...roles));
      expect(result).toMatchObject({ ok: true, outcomes: [{ conditions: [matched], status: matched ? 'matched' : 'not_matched' }] });
    }
  },
);

it('blocks tied opposites and waits when unknown evidence could change a winning decision', () => {
  const lower = { ...rule('any'), priority: 0, id: 'classic' };
  const remove = { ...rule('any'), actions: [{ guildId: target, roleId: 'reward', operation: 'remove' as const }] };
  expect(rehearseNetworkRoleRules([lower, remove], catalog, observe('first'))).toMatchObject({
    decisions: [{ operation: 'remove', matchingRules: ['rule'], priority: 100 }],
  });
  expect(rehearseNetworkRoleRules([{ ...lower, priority: 100 }, remove], catalog, observe('first'))).toMatchObject({
    decisions: [{ operation: 'conflict', matchingRules: ['classic', 'rule'] }],
  });
  expect(rehearseNetworkRoleRules([remove], catalog, new Map())).toMatchObject({
    outcomes: [{ status: 'unknown' }], decisions: [{ operation: 'unknown' }],
  });
  const andRule = { ...remove, conditions: [...remove.conditions, { ...remove.conditions[0], predicate: 'none' as const }] };
  expect(rehearseNetworkRoleRules([andRule], catalog, observe('first'))).toMatchObject({ decisions: [] });
});

it('rejects stale role choices, self-cancelling actions and cycles through legacy mappings', () => {
  const current = rule('any');
  expect(rehearseNetworkRoleRules([{ ...current, actions: [{ ...current.actions[0], roleId: 'missing' }] }], catalog, observe()))
    .toMatchObject({ error: 'unavailable_role' });
  expect(rehearseNetworkRoleRules([{ ...current, actions: [...current.actions, { ...current.actions[0], operation: 'remove' }] }], catalog, observe()))
    .toMatchObject({ error: 'conflicting_actions' });
  const legacy: NetworkRoleRehearsalRule = {
    ...current, id: 'legacy', priority: 0,
    conditions: [{ guildId: target, roleIds: ['reward'], predicate: 'all', count: 1 }],
    actions: [{ guildId: source, roleId: 'first', operation: 'add' }],
  };
  expect(rehearseNetworkRoleRules([current, legacy], catalog, observe('first'))).toMatchObject({ error: 'cycle' });
  expect(rehearseNetworkRoleRules([current, { ...legacy, enabled: false }], catalog, observe('first'))).toMatchObject({ ok: true });
});
