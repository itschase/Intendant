import { useId, useState } from 'react';
import { buildRolePanelMessage, rolePanelOptionPrerequisites, rolePanelSelectionLimit, type RolePanelSettings } from '../../shared/role-panels';
import { rehearseRolePanel, type RehearsalHolding } from '@/lib/role-panel-rehearsal';
import { Button } from '@/components/ui/button';
import { Checkbox } from '@/components/ui/checkbox';
import { Label } from '@/components/ui/label';
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover';
import { StudioSelect } from '@/components/ui/studio-select';

const styleClass = {
  1: 'bg-[#5865f2] text-white hover:bg-[#4752c4]',
  2: '',
  3: 'bg-[#207d44] text-white hover:bg-[#196337]',
  4: 'bg-[#b4292c] text-white hover:bg-[#992326]',
} as const;

const scenarios = [
  { value: 'none', label: 'Not held' },
  { value: 'panel', label: 'Held, grant verified for this panel' },
  { value: 'external', label: 'Held, grant not verified for this panel' },
] as const;
const blocked = {
  'required-role': 'You do not have the required role.',
  'option-required-role': 'You do not have the required role for one of your choices. No roles would change.',
  'selection-limit': 'This selection would exceed the panel’s role limit.',
  invalid: 'That selection is not valid for this panel.',
  'external-conflict': 'The existing role is not verified as granted by this panel. Ask a server moderator to switch it.',
  unverified: 'Role availability has not been verified. No change can be predicted.',
  unavailable: 'A selected role cannot be managed safely. No roles would change.',
} as const;

type Props = { settings: RolePanelSettings; roleNames: ReadonlyMap<string, string> | null; prerequisiteName?: string; prerequisiteNames?: ReadonlyMap<string, string> };

export function RolePanelRehearsal(props: Props) {
  const { settings, roleNames } = props;
  const scope = JSON.stringify([
    settings.layout, settings.mode, settings.prerequisiteRoleId, settings.allowDeselect, settings.maxSelections,
    settings.options.map(option => [option.roleId, option.prerequisiteRoleId]),
    roleNames ? settings.options.map(option => roleNames.has(option.roleId)) : null,
  ]);
  return <Rehearsal key={scope} {...props} />;
}

function Rehearsal({ settings, roleNames, prerequisiteName, prerequisiteNames }: Props) {
  const id = useId();
  const [eligible, setEligible] = useState(false);
  const [optionPrerequisites, setOptionPrerequisites] = useState<string[]>([]);
  const [holding, setHolding] = useState<Record<string, RehearsalHolding>>({});
  const [dropOpen, setDropOpen] = useState(false);
  const [values, setValues] = useState<string[]>([]);
  const [attempt, setAttempt] = useState<{ choice: string; values?: string[] }>();
  const [showScenario, setShowScenario] = useState(false);
  const payload = buildRolePanelMessage(settings, 'rehearsal', 'local');
  const controls = payload.components[0].components;
  const embed = payload.embeds[0];
  const assignable = roleNames === null ? null : new Set(roleNames.keys());
  const outcome = attempt ? rehearseRolePanel({ settings, ...attempt, holding, eligible, assignable, optionPrerequisites }) : null;
  const optionTitle = (roleId: string) => settings.options.find(option => option.roleId === roleId)?.label ?? roleId;
  const limit = rolePanelSelectionLimit(settings);
  const setChecked = (roleId: string, checked: boolean) => setValues(prior =>
    !checked ? prior.filter(value => value !== roleId) : settings.mode === 'one' ? [roleId] : [...prior, roleId]);

  return <section className="space-y-3" aria-labelledby={id + '-title'}>
    <div className="space-y-1">
      <h3 id={id + '-title'} className="text-balance text-sm font-semibold">Member rehearsal</h3>
      <p className="text-pretty text-xs text-muted-foreground">Test this draft as an example member. Nothing is posted and no roles change.</p>
    </div>
    <div className="min-w-0 space-y-3 rounded-md border bg-muted/30 p-3">
      <p className="min-w-0 break-words font-medium">{embed.title}</p>
      {embed.description && <p className="whitespace-pre-wrap break-words text-sm">{embed.description}</p>}
      {controls[0].type === 3 && 'options' in controls[0] ? (
        <Popover open={dropOpen} onOpenChange={setDropOpen}>
          <PopoverTrigger asChild><Button variant="outline" className="h-auto min-h-9 w-full justify-start text-left">
            {controls[0].placeholder}
          </Button></PopoverTrigger>
          <PopoverContent className="max-h-[min(24rem,70vh)] w-72 max-w-[calc(100vw-2rem)] space-y-2 overflow-auto" align="start" aria-label="Role options">
            <p className="text-xs text-muted-foreground">{settings.mode === 'one' ? 'Choose up to one role.'
              : settings.maxSelections !== undefined ? 'Choose up to ' + limit + ' roles.' : 'Choose the roles you want.'}</p>
            {controls[0].options.map((option, index) => <div key={option.value} className="flex min-w-0 items-start gap-2">
              <Checkbox id={id + '-option-' + index} aria-label={option.label} checked={values.includes(option.value)}
                disabled={settings.mode === 'many' && values.length >= limit && !values.includes(option.value)}
                onCheckedChange={checked => setChecked(option.value, checked === true)} />
              <Label htmlFor={id + '-option-' + index} className="min-w-0 break-words">{option.label}</Label>
            </div>)}
            <Button className="mt-1 w-full" variant="secondary" disabled={settings.allowDeselect === false && !values.length} onClick={() => {
              setAttempt({ choice: 's', values }); setDropOpen(false);
            }}>Try selection</Button>
          </PopoverContent>
        </Popover>
      ) : <div className="flex flex-wrap gap-2">
        {controls.map((control, index) => 'label' in control && <Button key={control.custom_id} variant="secondary"
          className={'h-auto min-h-9 max-w-full whitespace-normal break-words text-left ' + ('style' in control && control.style ? styleClass[control.style] : '')}
          onClick={() => setAttempt({ choice: String(index) })}>{control.label}</Button>)}
      </div>}
    </div>
    <Button variant="ghost" size="sm" aria-expanded={showScenario} aria-controls={id + '-scenario'}
      onClick={() => setShowScenario(value => !value)}>{showScenario ? 'Hide example member' : 'Set example member'}</Button>
    {showScenario && <fieldset id={id + '-scenario'} className="min-w-0 space-y-2 rounded-md border p-3">
      <legend className="px-1 text-xs font-medium">Example member</legend>
      {settings.prerequisiteRoleId && <div className="flex min-w-0 items-start gap-2">
        <Checkbox id={id + '-required'} checked={eligible} onCheckedChange={checked => setEligible(checked === true)} />
        <Label htmlFor={id + '-required'} className="min-w-0 break-words">Has required role{prerequisiteName ? ': ' + prerequisiteName : ''}</Label>
      </div>}
      {rolePanelOptionPrerequisites(settings).filter(role => role !== settings.prerequisiteRoleId).map(role =>
        <div key={role} className="flex min-w-0 items-start gap-2">
          <Checkbox id={id + '-role-' + role} checked={optionPrerequisites.includes(role)} onCheckedChange={checked =>
            setOptionPrerequisites(prior => checked === true ? [...prior, role] : prior.filter(value => value !== role))} />
          <Label htmlFor={id + '-role-' + role} className="min-w-0 break-words">Has choice requirement: {prerequisiteNames?.get(role) ?? role}</Label>
        </div>)}
      {settings.options.map(({ roleId, label }) => <div key={roleId} className="grid min-w-0 gap-1">
        <StudioSelect label={label + ' holding'} value={holding[roleId] ?? 'none'}
          onChange={value => setHolding(previous => ({ ...previous, [roleId]: value as RehearsalHolding }))} options={[...scenarios]} />
        {roleNames && !roleNames.has(roleId) && <p className="text-xs text-muted-foreground">This role is not currently assignable.</p>}
      </div>)}
    </fieldset>}
    <div role="status" aria-atomic="true" className="space-y-1 text-sm">
      {outcome?.status === 'blocked' ? <p>{blocked[outcome.reason]}</p> : outcome &&
        (outcome.add.length || outcome.remove.length || outcome.keep.length ? <dl className="space-y-1">
          {([{ label: 'Would add', ids: outcome.add }, { label: 'Would remove', ids: outcome.remove },
            { label: 'Would keep (grant not verified)', ids: outcome.keep }]).filter(row => row.ids.length).map(row =>
            <div key={row.label} className="min-w-0"><dt className="font-medium">{row.label}</dt>
              <dd className="break-words text-muted-foreground">{row.ids.map(optionTitle).join(', ')}</dd></div>)}
        </dl> : <p>No role changes.</p>)}
    </div>
  </section>;
}
