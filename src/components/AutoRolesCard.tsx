import { useEffect, useState } from 'react';
import type { GuildRoleItem } from '../../shared/types';
import { Alert, AlertDescription } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { Card, CardHeader, CardTitle, CardDescription, CardContent } from '@/components/ui/card';
import { Input } from '@/components/ui/input';

type Settings = { role_id: string; enabled: number };
type Data = { settings: Settings | null; active: boolean; recent: { status: string; created_at: number }[] };
const empty = { settings: null, active: false, recent: [] };

export function AutoRolesCard({ guildId, roles, csrfToken, fixture }: {
  guildId: string; roles: GuildRoleItem[]; csrfToken: string | null; fixture: boolean;
}) {
  const path = '/api/guilds/' + encodeURIComponent(guildId) + '/community/auto-roles';
  const [data, setData] = useState<Data>();
  const [role, setRole] = useState<string>();
  const [enabled, setEnabled] = useState<boolean>();
  const [member, setMember] = useState('');
  const [message, setMessage] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [reload, setReload] = useState(0);
  const selectedRole = role ?? data?.settings?.role_id ?? '';
  const activeDraft = enabled ?? (data?.settings?.enabled === 1);
  const options = roles.filter(item => item.manageability === 'manageable' && !item.hasAdministrator);
  const selectionValid = options.some(item => item.id === selectedRole);

  useEffect(() => {
    let current = true;
    const load = fixture ? Promise.resolve<Data>(empty) : fetch(path, { credentials: 'same-origin' }).then(async result => {
      if (!result.ok) throw new Error('Could not load Auto Roles.');
      return result.json() as Promise<Data>;
    });
    void load.then(value => { if (current) setData(value); }, () => { if (current) setError('Could not load Auto Roles.'); });
    return () => { current = false; };
  }, [fixture, path, reload]);

  async function act(mode: 'save' | 'preview') {
    setBusy(true); setMessage(''); setError('');
    try {
      if (fixture) {
        if (mode === 'save') { setData({ ...empty, settings: { role_id: selectedRole, enabled: Number(activeDraft) } }); setMessage('Fixture settings saved. No roles changed.'); }
        else setMessage('Fixture preview. No roles changed.');
        return;
      }
      const result = mode === 'preview' ? await fetch(path + '?memberId=' + encodeURIComponent(member), { credentials: 'same-origin' })
        : await fetch(path, { method: 'PATCH', credentials: 'same-origin', headers: {
          'Content-Type': 'application/json', 'X-CSRF-Token': csrfToken ?? '',
        }, body: JSON.stringify({ roleId: selectedRole, enabled: activeDraft }) });
      const payload = await result.json() as { settings?: Settings; explanation?: string; message?: string };
      if (!result.ok) throw new Error(payload.message ?? 'Auto Roles request failed.');
      if (mode === 'save' && payload.settings) {
        const saved = payload.settings;
        setData(old => ({ ...(old ?? empty), settings: saved })); setRole(undefined); setEnabled(undefined);
        setMessage('Settings saved. Existing roles were not changed.');
      } else setMessage(payload.explanation ?? 'No Discord roles changed.');
    } catch (failure) { setError(failure instanceof Error ? failure.message : 'Auto Roles request failed.'); }
    finally { setBusy(false); }
  }

  return <Card className="mt-4">
    <CardHeader>
      <CardTitle>Auto Roles</CardTitle>
      <CardDescription>Assign a participation role to new members after screening. Existing roles are never removed.</CardDescription>
    </CardHeader>
    <CardContent className="grid gap-3">
      {error && <Alert variant="destructive"><AlertDescription>{error}
        {!data && <Button size="sm" variant="outline" onClick={() => { setError(''); setReload(v => v + 1); }}>Retry</Button>}
      </AlertDescription></Alert>}
      {!data && !error && <p role="status">Loading Auto Roles…</p>}
      {data && <>
        {!data.active && <p className="text-sm text-muted-foreground">Automatic role delivery is paused. You can configure the rule without assigning any roles.</p>}
        <label className="grid max-w-sm gap-1 text-sm">Participation role
          <select className="w-full min-w-0 rounded-md border bg-background px-2 py-1.5" value={selectedRole}
            disabled={busy} onChange={e => setRole(e.target.value)}>
            <option value="">Select a role</option>
            {selectedRole && !selectionValid && <option value={selectedRole}>Previously selected role (unavailable)</option>}
            {options.map(option => <option key={option.id} value={option.id}>{option.name}</option>)}
          </select>
        </label>
        <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={activeDraft} disabled={busy}
          onChange={e => setEnabled(e.target.checked)} />Enable for future joins</label>
        <Button className="justify-self-start" disabled={busy || !selectedRole || (activeDraft && !selectionValid)}
          onClick={() => void act('save')}>Save rule</Button>
        {!!data.settings?.enabled && <div className="flex flex-wrap items-end gap-2">
          <label className="grid gap-1 text-sm">Member ID for safety preview
            <Input inputMode="numeric" value={member} maxLength={20} onChange={e => setMember(e.target.value.trim())} />
          </label>
          <Button variant="outline" disabled={busy || !/^\d{17,20}$/.test(member)} onClick={() => void act('preview')}>Preview saved rule</Button>
        </div>}
        {!!data.recent.length && <ul aria-label="Recent outcomes" className="grid gap-1 text-sm">
          {data.recent.map((item, i) => <li key={String(item.created_at) + ':' + i}>
            {new Date(item.created_at).toLocaleString()} · {item.status}
          </li>)}
        </ul>}
      </>}
      {!!message && <p role="status" className="text-sm">{message}</p>}
    </CardContent>
  </Card>;
}
