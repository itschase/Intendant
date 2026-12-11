import { useState } from 'react';
import {
  needsRoleCount, rehearseNetworkRoleRules, rolePredicates, type NetworkRoleRehearsalRule, type RoleCondition, type RolePredicate,
} from '../../shared/network-role-rehearsal';
import type { NetworkRoleMapping } from '../../shared/network-role-sync';
import { DiscordMultiRolePicker, SearchableOptionPicker, type DiscordRoleChoice } from './DiscordRolePicker';
import { Button } from './ui/button';
import { Input } from './ui/input';
import { Label } from './ui/label';
import { Switch } from './ui/switch';

const predicateChoices = rolePredicates.map(({ id, label }) => ({ id, name: label }));
const errorText = {
  invalid_rule: 'Complete each condition and choose one or more actions.',
  unavailable_role: 'One of the selected roles is outside the verified inventory. Check the role choices.',
  conflicting_actions: 'A rule cannot add and remove the same role.',
  cycle: 'These rules and approved classic mappings form a cycle. Remove a dependency before rehearsing.',
} as const;
const statusText = { matched: 'Matched', not_matched: 'Did not match', unknown: 'Roles unknown', disabled: 'Disabled' } as const;
const conditionFor = (guildId: string): RoleCondition => ({ guildId, roleIds: [], predicate: 'any', count: 1 });

export function NetworkRoleRulesRehearsal({ guildId, targetId, source, target, mappings }: {
  guildId: string; targetId: string; source: DiscordRoleChoice[]; target: DiscordRoleChoice[]; mappings: NetworkRoleMapping[];
}) {
  const [rules, setRules] = useState<NetworkRoleRehearsalRule[]>([]);
  const [holding, setHolding] = useState<string[]>([]);
  const [sourceKnown, setSourceKnown] = useState(true);
  const [result, setResult] = useState<ReturnType<typeof rehearseNetworkRoleRules> | null>(null);
  const catalog = new Map([[guildId, new Set(source.map(role => role.id))], [targetId, new Set(target.map(role => role.id))]]);
  const pair = new Set([guildId, targetId]);
  const classic = mappings.filter(mapping => mapping.approved && pair.has(mapping.sourceGuildId) && pair.has(mapping.targetGuildId));
  const available = classic.filter(mapping => catalog.get(mapping.sourceGuildId)?.has(mapping.sourceRoleId) &&
    catalog.get(mapping.targetGuildId)?.has(mapping.targetRoleId));
  const legacyRules = available.map((mapping): NetworkRoleRehearsalRule => ({
    version: 1, id: mapping.id, name: 'Classic mapping', enabled: true, priority: 0,
    conditions: [{ guildId: mapping.sourceGuildId, roleIds: [mapping.sourceRoleId], predicate: 'all', count: 1 }],
    actions: [{ guildId: mapping.targetGuildId, roleId: mapping.targetRoleId, operation: 'add' }],
  }));
  const names = new Map([...source, ...target].map(role => [role.id, role.name]));
  const ruleNames = new Map([...rules, ...legacyRules].map(rule => [rule.id, rule.name]));

  function change(next: NetworkRoleRehearsalRule[]) { setRules(next); setResult(null); }

  return <details className="rounded-lg border p-3">
    <summary className="cursor-pointer font-semibold">Role rule rehearsal</summary>
    <div className="mt-3 space-y-4">
      <p className="text-sm text-muted-foreground">Try draft rules and approved classic mappings with example roles. This preview uses the checked role lists and makes no Discord changes.</p>
      {available.length !== classic.length && <p className="text-sm text-muted-foreground">
        {classic.length - available.length} approved mappings use roles missing from the checked lists and are excluded.
      </p>}
      {rules.map((rule, index) => {
        const id = rule.id;
        const update = (fields: Partial<NetworkRoleRehearsalRule>) => change(rules.map(item => item.id === id ? { ...rule, ...fields } : item));
        return <fieldset className="min-w-0 space-y-3 rounded-md border p-3" key={id}>
          <legend className="px-1 text-sm font-semibold">Draft rule {index + 1}</legend>
          <div className="grid gap-3 sm:grid-cols-[minmax(0,2fr)_minmax(0,1fr)]">
            <div className="space-y-1">
              <Label htmlFor={id + '-name'}>Rule name</Label>
              <Input id={id + '-name'} maxLength={80} value={rule.name} onChange={event => update({ name: event.target.value })} />
            </div>
            <div className="space-y-1">
              <Label htmlFor={id + '-priority'}>Priority</Label>
              <Input id={id + '-priority'} type="number" min={0} max={1000} value={rule.priority}
                onChange={event => update({ priority: Number(event.target.value) })} />
            </div>
          </div>
          <div className="flex items-center gap-2">
            <Switch id={id + '-enabled'} checked={rule.enabled} onCheckedChange={enabled => update({ enabled })} />
            <Label htmlFor={id + '-enabled'}>Include in rehearsal</Label>
          </div>
          <p className="text-xs text-muted-foreground">All conditions must match. Higher priority wins. Opposite actions tied at the highest priority are blocked.</p>
          {rule.conditions.map((condition, position) => {
            const patch = (fields: Partial<RoleCondition>) => update({ conditions: rule.conditions.map((entry, at) =>
              at === position ? { ...entry, ...fields } : entry) });
            return <fieldset key={position} className="min-w-0 space-y-2 rounded-md bg-muted/30 p-2">
              <legend className="px-1 text-xs font-medium">Condition {position + 1}</legend>
              <SearchableOptionPicker label="Role requirement" choices={predicateChoices} value={condition.predicate}
                onChange={value => patch({ predicate: value as RolePredicate })} />
              {needsRoleCount(condition.predicate) && <div className="space-y-1">
                <Label htmlFor={id + '-count-' + position}>Role count</Label>
                <Input type="number" id={id + '-count-' + position} min={0} max={10} value={condition.count}
                  onChange={event => patch({ count: Number(event.target.value) })} />
              </div>}
              <DiscordMultiRolePicker label="Condition roles from this server" roles={source} selectedIds={condition.roleIds}
                onChange={roleIds => patch({ roleIds })} maxSelected={10} compact />
              {rule.conditions.length > 1 && <Button type="button" variant="ghost" size="sm"
                onClick={() => update({ conditions: rule.conditions.filter((_, at) => at !== position) })}>Remove condition</Button>}
            </fieldset>;
          })}
          <Button type="button" variant="outline" size="sm" disabled={rule.conditions.length >= 4}
            onClick={() => update({ conditions: [...rule.conditions, conditionFor(guildId)] })}>Add condition</Button>
          {(['add', 'remove'] as const).map(operation => <DiscordMultiRolePicker key={operation}
            label={operation === 'add' ? 'Target roles to add' : 'Target roles to remove'} roles={target}
            selectedIds={rule.actions.filter(action => action.operation === operation).map(action => action.roleId)}
            onChange={ids => update({ actions: [...rule.actions.filter(action => action.operation !== operation),
              ...ids.map(roleId => ({ guildId: targetId, roleId, operation }))] })} maxSelected={4} compact />)}
          <Button type="button" variant="ghost" size="sm" onClick={() => change(rules.filter(item => item.id !== id))}>Remove draft rule</Button>
        </fieldset>;
      })}
      <Button type="button" variant="outline" size="sm" disabled={rules.length >= 4} onClick={() => change([...rules, {
        id: crypto.randomUUID(), version: 1, name: 'New rule', enabled: true, priority: 100, conditions: [conditionFor(guildId)], actions: [],
      }])}>Add draft rule</Button>
      <div className="flex items-center gap-2">
        <Switch id="role-rule-sample-known" checked={sourceKnown} onCheckedChange={known => { setSourceKnown(known); setResult(null); }} />
        <Label htmlFor="role-rule-sample-known">Source roles are known</Label>
      </div>
      {sourceKnown && <DiscordMultiRolePicker label="Example member’s source roles" roles={source} selectedIds={holding}
        onChange={ids => { setHolding(ids); setResult(null); }} compact />}
      <Button type="button" disabled={!rules.length && !legacyRules.length} onClick={() => setResult(rehearseNetworkRoleRules(
        [...rules, ...legacyRules], catalog, sourceKnown ? new Map([[guildId, new Set(holding)]]) : new Map(),
      ))}>Run rehearsal</Button>
      {result && <div role="status" aria-live="polite" className="space-y-2 text-sm">
        {!result.ok ? <p>{result.ruleId ? (ruleNames.get(result.ruleId) ?? result.ruleId) + '. ' : ''}{errorText[result.error]}</p>
          : <>
            <ul className="space-y-1">
              {result.outcomes.map(item => <li className="break-words" key={item.id}>
                {ruleNames.get(item.id)} · {statusText[item.status]} · {item.conditions.map((condition, index) =>
                  'Condition ' + (index + 1) + ' ' + (condition === null ? 'unknown' : condition ? 'matched' : 'did not match')).join(', ')}
              </li>)}
            </ul>
            {result.decisions.length ? <ul className="divide-y rounded-md border">
              {result.decisions.map(item => <li className="break-words px-3 py-2" key={item.roleId}>
                {item.operation === 'unknown' ? 'Role evidence needed for ' : item.operation === 'conflict' ? 'Conflicting actions for '
                  : item.operation === 'add' ? 'Would request adding ' : 'Would request a verified removal of '}
                <span className="font-semibold">{names.get(item.roleId) ?? item.roleId}</span> · Priority {item.priority}
                <div className="text-xs text-muted-foreground">{item.matchingRules.map(id => ruleNames.get(id) ?? id).join(', ')}</div>
              </li>)}
            </ul> : <p>No proposed changes.</p>}
          </>}
      </div>}
    </div>
  </details>;
}
