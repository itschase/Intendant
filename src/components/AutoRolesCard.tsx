import { ReactionRolesCard } from './ReactionRolesCard';
import { PersistentRolesCard } from './PersistentRolesCard';
import { hasNeutralAutoRolePermissions } from '../../shared/auto-role-permissions';
import { useEffect, useState } from 'react';
import { toast } from 'sonner';
import type { GuildRoleItem } from '../../shared/types';
import { filterRoleChoices } from '@/lib/picker-filters';
import { Alert, AlertDescription } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { Card, CardHeader, CardTitle, CardDescription, CardContent } from '@/components/ui/card';
import { Checkbox } from '@/components/ui/checkbox';
import { Input } from '@/components/ui/input';

type Settings = { role_id: string; enabled: number };
type Data = { rules: Settings[]; active: boolean; recent: { role_id: string; status: string; created_at: number; readback?: 'present' | 'absent' | 'different_join' | 'unavailable' | null }[] };
const readbackLabels = {
  present: 'Role present at last check',
  absent: 'Role not present at last check',
  different_join: 'Member rejoined since this attempt',
  unavailable: 'Could not verify the member’s current roles',
};
const empty: Data = { rules: [], active: false, recent: [] };

export type AutoRoleOption = Pick<GuildRoleItem, 'id' | 'name' | 'isEveryone' | 'manageability' | 'hasAdministrator' | 'rawPermissions' | 'channelOverwrites'>;

export function AutoRolesCard({ guildId, roles, csrfToken, fixture }: {
  guildId: string; roles: AutoRoleOption[]; csrfToken: string | null; fixture: boolean;
}) {
  const path = '/api/guilds/' + encodeURIComponent(guildId) + '/community/auto-roles';
  const [data, setData] = useState<Data>();
  const [role, setRole] = useState<string>();
  const [roleQuery, setRoleQuery] = useState('');
  const [enabled, setEnabled] = useState<boolean>();
  const [member, setMember] = useState('');
  const [message, setMessage] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [reload, setReload] = useState(0);
  const storageKey = 'intendant:fixture:auto-role-rules:' + guildId;
  const selectedRole = role ?? data?.rules[0]?.role_id ?? '';
  const selectedRule = data?.rules.find(rule => rule.role_id === selectedRole);
  const activeDraft = enabled ?? (selectedRule?.enabled === 1);
  const baseline = roles.find(item => item.isEveryone)?.rawPermissions ?? '0';
  const options = roles.filter(item => item.manageability === 'manageable' && !item.hasAdministrator &&
    hasNeutralAutoRolePermissions(item.rawPermissions, baseline) && item.channelOverwrites.length === 0);
  const visibleOptions = filterRoleChoices(options, roleQuery);
  const selectionValid = options.some(item => item.id === selectedRole);

  useEffect(() => {
    let current = true;
    const load = fixture ? Promise.resolve().then((): Data => {
      try { return { ...empty, rules: JSON.parse(localStorage.getItem(storageKey) ?? '[]') as Settings[] }; }
      catch { return empty; }
    }) : fetch(path, { credentials: 'same-origin' }).then(async result => {
      if (!result.ok) throw new Error('Could not load Auto Roles.');
      return result.json() as Promise<Data>;
    });
    void load.then(value => { if (current) setData(value); }, () => { if (current) setError('Could not load Auto Roles.'); });
    return () => { current = false; };
  }, [fixture, path, reload, storageKey]);

  async function act(mode: 'save' | 'preview') {
    setBusy(true); setMessage(''); setError('');
    try {
      if (fixture) {
        if (mode === 'save') {
          const rules = [...(data?.rules ?? []).filter(rule => rule.role_id !== selectedRole), { role_id: selectedRole, enabled: Number(activeDraft) }];
          localStorage.setItem(storageKey, JSON.stringify(rules));
          setData({ ...empty, rules }); setRole(selectedRole); setEnabled(undefined);
          setMessage('Fixture settings saved. No roles changed.');
          toast.success('Fixture settings saved.');
        } else {
          setMessage('Fixture preview. No roles changed.');
        }
        return;
      }
      const result = mode === 'preview' ? await fetch(path + '?' + new URLSearchParams({ memberId: member, roleId: selectedRole }), { credentials: 'same-origin' })
        : await fetch(path, { method: 'PATCH', credentials: 'same-origin', headers: {
          'Content-Type': 'application/json', 'X-CSRF-Token': csrfToken ?? '',
        }, body: JSON.stringify({ roleId: selectedRole, enabled: activeDraft }) });
      const payload = await result.json() as { rules?: Settings[]; explanation?: string; error?: string };
      if (!result.ok) throw new Error(payload.error ?? 'Auto Roles request failed.');
      if (mode === 'save' && payload.rules) {
        const saved = payload.rules;
        setData(old => ({ ...(old ?? empty), rules: saved })); setRole(selectedRole); setEnabled(undefined);
        setMessage('Settings saved. Existing roles were not changed.');
        toast.success('Auto Role setting saved.');
      } else setMessage(payload.explanation ?? 'No Discord roles changed.');
    } catch (failure) {
      const msg = failure instanceof Error ? failure.message : 'Auto Roles request failed.';
      setError(msg);
      toast.error(msg);
    } finally { setBusy(false); }
  }

  return <><Card className="mt-4">
    <CardHeader>
      <CardTitle>Auto Roles</CardTitle>
      <CardDescription>Assign one or more participation roles to new members after screening. Existing roles are never removed.</CardDescription>
    </CardHeader>
    <CardContent className="grid gap-3">
      {error && <Alert variant="destructive"><AlertDescription>{error}
        {!data && <Button size="sm" variant="outline" onClick={() => { setError(''); setReload(v => v + 1); }}>Retry</Button>}
      </AlertDescription></Alert>}
      {!data && !error && <p role="status">Loading Auto Roles…</p>}
      {data && <>
        {!data.active && <p className="text-sm text-muted-foreground">Automatic role delivery is paused. You can configure settings without assigning any roles.</p>}
        <div className="grid max-w-sm gap-1.5 text-sm">
          {options.length > 5 && (
            <Input type="search" aria-label="Filter participation roles" placeholder="Filter eligible roles..."
              value={roleQuery} onChange={e => setRoleQuery(e.target.value)} className="h-8 text-xs" />
          )}
          <label className="grid gap-1 text-sm font-medium">Participation role
            <select className="h-9 w-full min-w-0 rounded-md border border-input bg-background px-3 py-1.5 text-sm font-normal shadow-xs" value={selectedRole}
              disabled={busy} onChange={e => { setRole(e.target.value); setEnabled(undefined); setMessage(''); }}>
              <option value="">Select a role</option>
              {data.rules.filter(rule => !options.some(option => option.id === rule.role_id)).map(rule =>
                <option key={rule.role_id} value={rule.role_id}>Unavailable role ({rule.role_id})</option>)}
              {visibleOptions.map(option => <option key={option.id} value={option.id}>{option.name}{data.rules.some(rule => rule.role_id === option.id && rule.enabled === 1) ? ' (enabled)' : ''}</option>)}
            </select>
          </label>
        </div>
        <p className="text-xs text-muted-foreground">Only ordinary roles below the bot without special channel permissions can be automated.</p>
        <label className="flex cursor-pointer items-center gap-2 text-sm">
          <Checkbox checked={activeDraft} disabled={busy} onCheckedChange={checked => setEnabled(checked === true)} />
          <span>Enable for future joins</span>
        </label>
        <Button className="justify-self-start" disabled={busy || !selectedRole || (activeDraft && !selectionValid)}
          onClick={() => void act('save')}>Save setting</Button>
        {!!data.rules.length && <ul aria-label="Saved Auto Roles" className="grid gap-1 text-sm">
          {data.rules.map(rule => <li key={rule.role_id} className="break-words">{roles.find(item => item.id === rule.role_id)?.name ?? rule.role_id}: {rule.enabled ? 'Enabled' : 'Disabled'}</li>)}
        </ul>}
        {!!selectedRule?.enabled && <div className="flex flex-wrap items-end gap-2">
          <label className="grid gap-1 text-sm">Member ID for safety preview
            <Input inputMode="numeric" value={member} maxLength={20} onChange={e => setMember(e.target.value.trim())} />
          </label>
          <Button variant="outline" disabled={busy || !/^\d{17,20}$/.test(member)} onClick={() => void act('preview')}>Preview saved setting</Button>
        </div>}
        {!!data.recent.length && <ul aria-label="Recent outcomes" className="grid gap-1 text-sm">
          {data.recent.map((item, i) => <li key={String(item.created_at) + ':' + i}>
            {new Date(item.created_at).toLocaleString()} · {roles.find(role => role.id === item.role_id)?.name ?? item.role_id} · {item.status}
            {item.readback && <span className="block text-xs text-muted-foreground">{readbackLabels[item.readback]}</span>}
          </li>)}
        </ul>}
      </>}
      {!!message && <p role="status" className="text-sm">{message}</p>}
    </CardContent>
  </Card><PersistentRolesCard key={guildId} guildId={guildId} roles={roles} csrfToken={csrfToken} fixture={fixture} />
    <ReactionRolesCard key={'reaction-' + guildId} guildId={guildId} roles={roles} csrfToken={csrfToken} fixture={fixture} /></>;
}
