import { useEffect, useState } from 'react';
import { toast } from 'sonner';
import { hasNeutralAutoRolePermissions } from '../../shared/auto-role-permissions';
import { filterRoleChoices } from '@/lib/picker-filters';
import type { AutoRoleOption } from './AutoRolesCard';
import { Alert, AlertDescription } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { Card, CardHeader, CardTitle, CardDescription, CardContent } from '@/components/ui/card';
import { Input } from '@/components/ui/input';

type Enrollment = { member_id: string; role_id: string; expires_at: number };
type Review = { member_id: string; role_id: string; status: string; created_at: number;
  readback?: 'present' | 'absent' | 'different_join' | 'unavailable' | null };
const reviewText = { present: 'Role present at last check', absent: 'Role not present at last check',
  different_join: 'Different membership since the attempt', unavailable: 'Current role could not be verified' };
type Page = { recent?: Review[]; enrollments: Enrollment[]; nextCursor: string | null; maxDays: number; active: boolean };
type Props = { guildId: string; roles: AutoRoleOption[]; csrfToken: string | null; fixture: boolean };
const orderKey = (item: Enrollment) => item.member_id + ':' + item.role_id;

export function PersistentRolesCard({ guildId, roles, csrfToken, fixture }: Props) {
  const path = '/api/guilds/' + encodeURIComponent(guildId) + '/community/persistent-roles';
  const storage = 'intendant:fixture:persistent-role-enrollments:' + guildId;
  const [cursor, setCursor] = useState('');
  const [page, setPage] = useState<Page>();
  const [revision, setRevision] = useState(0);
  const [busy, setBusy] = useState(false);
  const [memberId, setMemberId] = useState('');
  const [roleId, setRoleId] = useState('');
  const [roleQuery, setRoleQuery] = useState('');
  const [days, setDays] = useState('30');
  const [checkedAt, setCheckedAt] = useState(0);
  const [message, setMessage] = useState('');
  const [error, setError] = useState('');
  const baseline = roles.find(role => role.isEveryone)?.rawPermissions ?? '0';
  const options = roles.filter(role => role.manageability === 'manageable' && !role.hasAdministrator &&
    hasNeutralAutoRolePermissions(role.rawPermissions, baseline) && role.channelOverwrites.length === 0);
  const visibleOptions = filterRoleChoices(options, roleQuery);
  const duration = Number(days);
  const valid = /^\d{17,20}$/.test(memberId) && options.some(role => role.id === roleId) &&
    Number.isInteger(duration) && duration >= 1 && duration <= (page?.maxDays ?? 90);

  useEffect(() => {
    let current = true;
    const query = cursor ? '?' + new URLSearchParams({ after: cursor }) : '';
    const result = fixture ? Promise.resolve().then((): Page => {
      const all = (JSON.parse(localStorage.getItem(storage) ?? '[]') as Enrollment[])
        .filter(item => orderKey(item) > cursor).sort((a, b) => orderKey(a).localeCompare(orderKey(b)));
      return { enrollments: all.slice(0, 25), nextCursor: all.length > 25 ? orderKey(all[24]) : null, maxDays: 90, active: false };
    }) : fetch(path + query, { credentials: 'same-origin' }).then(async response => {
      if (!response.ok) throw new Error('Could not load Persistent Roles.');
      return response.json() as Promise<Page>;
    });
    void result.then(value => { if (current) { setPage(value); setCheckedAt(Date.now()); } }, () => { if (current) setError('Could not load Persistent Roles.'); });
    return () => { current = false; };
  }, [cursor, fixture, path, revision, storage]);

  async function save(targetMember: string, targetRole: string, forget: boolean) {
    setBusy(true); setError(''); setMessage('');
    try {
      if (fixture) {
        const old = JSON.parse(localStorage.getItem(storage) ?? '[]') as Enrollment[];
        const next = old.filter(item => item.member_id !== targetMember || item.role_id !== targetRole);
        if (!forget) next.push({ member_id: targetMember, role_id: targetRole, expires_at: Date.now() + duration * 86_400_000 });
        localStorage.setItem(storage, JSON.stringify(next));
      } else {
        const response = await fetch(path, {
          method: forget ? 'DELETE' : 'PUT', credentials: 'same-origin',
          headers: { 'Content-Type': 'application/json', 'X-CSRF-Token': csrfToken ?? '' },
          body: JSON.stringify({ memberId: targetMember, roleId: targetRole, ...(forget ? {} : { days: duration }) }),
        });
        if (!response.ok) {
          const detail = await response.json().catch(() => null) as { error?: string } | null;
          throw new Error(detail?.error ?? 'Persistent Roles request failed.');
        }
      }
      setCursor(''); setRevision(value => value + 1);
      const nextMessage = forget ? 'Enrollment removed. No Discord roles were changed.' : 'Role remembered for a future screened rejoin. No Discord roles were changed.';
      setMessage(nextMessage);
      toast.success(forget ? 'Enrollment removed.' : 'Role enrollment saved.');
    } catch (failure) {
      const msg = failure instanceof Error ? failure.message : 'Persistent Roles request failed.';
      setError(msg);
      toast.error(msg);
    } finally { setBusy(false); }
  }

  return <Card className="mt-4">
    <CardHeader>
      <CardTitle>Persistent Roles</CardTitle>
      <CardDescription>Remember a participation role a member already has. Restore it if they rejoin before the enrollment expires.</CardDescription>
    </CardHeader>
    <CardContent className="grid gap-3">
      {error && <Alert variant="destructive"><AlertDescription>{error}
        <Button size="sm" variant="outline" onClick={() => { setError(''); setRevision(value => value + 1); }}>Reload enrollments</Button>
      </AlertDescription></Alert>}
      {!page && !error && <p role="status">Loading Persistent Roles…</p>}
      {page && <>
        {!page.active && <p className="text-sm text-muted-foreground">Restoration is paused. You can still save or forget enrollments.</p>}
        <div className="grid gap-3 sm:grid-cols-2">
          <label className="grid min-w-0 gap-1 text-sm">Discord member ID
            <Input inputMode="numeric" value={memberId} maxLength={20} disabled={busy} onChange={e => setMemberId(e.target.value.trim())} />
          </label>
          <div className="grid min-w-0 gap-1.5 text-sm">
            {options.length > 5 && (
              <Input type="search" aria-label="Filter remembered roles" placeholder="Filter eligible roles..."
                value={roleQuery} onChange={e => setRoleQuery(e.target.value)} className="h-8 text-xs" />
            )}
            <label className="grid min-w-0 gap-1 text-sm">Role to remember
              <select className="h-9 w-full min-w-0 rounded-md border border-input bg-background px-3 py-1.5 text-sm shadow-xs" value={roleId}
                disabled={busy} onChange={e => setRoleId(e.target.value)}>
                <option value="">Select a role</option>
                {visibleOptions.map(role => <option key={role.id} value={role.id}>{role.name}</option>)}
              </select>
            </label>
          </div>
          <label className="grid min-w-0 gap-1 text-sm">Remember for (days)
            <Input type="number" min={1} max={page.maxDays} step={1} value={days} disabled={busy} onChange={e => setDays(e.target.value)} />
          </label>
        </div>
        <Button className="justify-self-start" disabled={busy || !valid} onClick={() => void save(memberId, roleId, false)}>Remember role</Button>
        <p className="text-xs text-muted-foreground">Only ordinary roles can be restored. Bans clear the enrollment. If you remove a role and don’t want it restored, forget it here too.</p>
        {page.enrollments.length ? <ul aria-label="Remembered roles" className="grid gap-2 text-sm">
          {page.enrollments.map(item => <li key={orderKey(item)} className="flex flex-wrap items-center justify-between gap-2 rounded-md border p-2">
            <span className="min-w-0 break-words">
              {roles.find(role => role.id === item.role_id)?.name ?? item.role_id} · <code>{item.member_id}</code>
              <span className="block text-xs text-muted-foreground">{item.expires_at <= checkedAt ? 'Expired' : 'Expires'} {new Date(item.expires_at).toLocaleDateString()}</span>
            </span>
            <Button size="sm" variant="outline" disabled={busy} aria-label={'Forget role ' + item.role_id + ' for ' + item.member_id}
              onClick={() => void save(item.member_id, item.role_id, true)}>Forget</Button>
          </li>)}
        </ul> : <p className="text-sm text-muted-foreground">No remembered roles on this page.</p>}
        {!!page.recent?.length && <ul aria-label="Recent Persistent Roles outcomes" className="grid gap-1 text-sm">
          {page.recent.map((item, i) => <li className="break-words" key={String(item.created_at) + ':' + i}>
            {roles.find(role => role.id === item.role_id)?.name ?? item.role_id} · <code>{item.member_id}</code> · {item.status}
            {item.readback && <span className="block text-xs text-muted-foreground">{reviewText[item.readback]}</span>}
          </li>)}
        </ul>}
        {(cursor || page.nextCursor) && <div className="flex flex-wrap gap-2">
          {cursor && <Button size="sm" variant="outline" disabled={busy} onClick={() => { setPage(undefined); setCursor(''); }}>First page</Button>}
          {page.nextCursor && <Button size="sm" variant="outline" disabled={busy} onClick={() => { setPage(undefined); setCursor(page.nextCursor!); }}>Next enrollments</Button>}
        </div>}
      </>}
      {message && <p role="status" className="text-sm">{message}</p>}
    </CardContent>
  </Card>;
}
