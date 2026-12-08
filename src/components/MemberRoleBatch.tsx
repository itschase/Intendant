import { useRef, useState } from 'react';
import type { GuildMemberSummary, GuildRoleItem } from '../../shared/types';
import { MAX_MEMBER_ROLE_BATCH, type MemberRoleBatchResult, type MemberRoleOperation } from '../../shared/member-role-batch';
import { AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle, AlertDialogTrigger } from '@/components/ui/alert-dialog';
import { Button } from '@/components/ui/button';
import { submitMemberRoleBatch } from '@/lib/member-role-batch';

type Props = {
  guildId: string;
  members: readonly GuildMemberSummary[];
  role?: GuildRoleItem;
  fixture: boolean;
  csrfToken?: string | null;
  onReload: () => void;
  onBusyChange: (busy: boolean) => void;
  submit?: typeof submitMemberRoleBatch;
};
const labels = { ready: 'Will change', unchanged: 'No change', blocked: 'Blocked', applied: 'Changed',
  unknown: 'Unconfirmed', not_attempted: 'Not sent' } as const;

export function MemberRoleBatch({ guildId, members, role, fixture, csrfToken, onReload, onBusyChange, submit = submitMemberRoleBatch }: Props) {
  const [operation, setOperation] = useState<MemberRoleOperation>('add');
  const [busy, setBusy] = useState<'preview' | 'apply'>();
  const [result, setResult] = useState<{ key: string; response: MemberRoleBatchResult }>();
  const [notice, setNotice] = useState('');
  const [mustReload, setMustReload] = useState(false);
  const inFlight = useRef(false);
  const retryAt = useRef(0);
  const memberIds = members.map(member => member.userId);
  const key = JSON.stringify([guildId, role?.id, operation, memberIds]);
  const current = result?.key === key ? result.response : undefined;
  const canPreview = !!role && members.length > 0 && members.length <= MAX_MEMBER_ROLE_BATCH && (fixture || !!csrfToken);
  const count = current?.rows.filter(row => row.status === 'ready').length ?? 0;
  const verb = operation === 'add' ? 'Add' : 'Remove';

  async function run(mode: 'preview' | 'apply') {
    if (inFlight.current || !canPreview || !role || mustReload || (mode === 'apply' && (!current?.review || fixture))) return;
    if (Date.now() < retryAt.current) {
      setNotice('Discord is still rate limiting requests. Wait before trying again.');
      return;
    }
    const selectedRole = role;
    const reviewed = current?.review;
    const plan = { roleId: selectedRole.id, memberIds, operation };
    inFlight.current = true;
    setBusy(mode);
    setNotice('');
    setResult(undefined);
    onBusyChange(true);
    try {
      const response = fixture ? {
        roleName: selectedRole.name, detail: 'Sample preview. No Discord changes in demo mode.',
        rows: members.map(member => {
          const held = member.roleIds.includes(selectedRole.id);
          return { id: member.userId, status: held === (operation === 'add') ? 'unchanged' as const : 'ready' as const,
            detail: held ? 'Has this role.' : 'Does not have this role.' };
        }),
      } : await submit(guildId, csrfToken!, mode === 'apply' ? { ...plan, mode, review: reviewed! } : { ...plan, mode });
      setResult({ key, response });
      if ('retryAfterSeconds' in response && response.retryAfterSeconds) retryAt.current = Date.now() + response.retryAfterSeconds * 1000;
    } catch (error) {
      setNotice(mode === 'apply' ? 'Intendant did not confirm the batch. Reload members before trying again.'
        : error instanceof Error ? error.message : 'Could not preview this batch.');
    } finally {
      if (mode === 'apply') setMustReload(true);
      inFlight.current = false;
      setBusy(undefined);
      onBusyChange(mode === 'apply');
    }
  }

  return <section className="space-y-3 rounded-md border p-3" aria-label="Change selected members' role">
    <h3 className="text-sm font-medium">Change role membership</h3>
    <div className="flex flex-wrap gap-2" role="group" aria-label="Role change">
      <Button type="button" size="sm" variant={operation === 'add' ? 'secondary' : 'outline'} aria-pressed={operation === 'add'}
        disabled={!!busy || mustReload} onClick={() => { setOperation('add'); setResult(undefined); }}>Add role</Button>
      <Button type="button" size="sm" variant={operation === 'remove' ? 'secondary' : 'outline'} aria-pressed={operation === 'remove'}
        disabled={!!busy || mustReload} onClick={() => { setOperation('remove'); setResult(undefined); }}>Remove role</Button>
      <Button type="button" size="sm" variant="outline" disabled={!!busy || mustReload || !canPreview}
        onClick={() => void run('preview')}>{busy === 'preview' ? 'Checking Discord' : 'Preview role change'}</Button>
    </div>
    {!role && <p className="text-sm text-muted-foreground">Choose a role first.</p>}
    {members.length > MAX_MEMBER_ROLE_BATCH && <p className="text-sm text-muted-foreground">Select up to {MAX_MEMBER_ROLE_BATCH} people to apply a change.</p>}
    {busy === 'apply' && <p role="status" className="text-sm">Applying role changes…</p>}
    {notice && <p role="alert" className="text-sm text-destructive">{notice}</p>}
    {current && <div className="space-y-2">
      <p role="status" className="text-sm">{current.detail}</p>
      {current.retryAfterSeconds && <p className="text-sm text-muted-foreground">Wait at least {current.retryAfterSeconds} seconds before rechecking.</p>}
      <ul className="divide-y rounded-md border">
        {current.rows.map(row => {
          const member = members.find(item => item.userId === row.id);
          return <li key={row.id} className="flex flex-wrap justify-between gap-x-3 gap-y-1 px-2 py-1.5 text-sm">
            <span className="min-w-0 break-words">{member?.displayName ?? row.id}</span>
            <span className="text-muted-foreground">{labels[row.status]} · {row.detail}</span>
          </li>;
        })}
      </ul>
      {current.auditRecorded === false && <p role="status" className="text-sm">Check Discord’s Audit Log. Intendant could not save its entry.</p>}
      {current.review && count > 0 && !fixture && !mustReload && <AlertDialog>
        <AlertDialogTrigger asChild><Button type="button" size="sm">Apply to {count} {count === 1 ? 'member' : 'members'}</Button></AlertDialogTrigger>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>{verb} {current.roleName ?? role?.name}?</AlertDialogTitle>
            <AlertDialogDescription>{verb} this role {operation === 'add' ? 'for' : 'from'} {count} selected {count === 1 ? 'member' : 'members'} in Discord.</AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter><AlertDialogCancel>Cancel</AlertDialogCancel>
            <AlertDialogAction onClick={() => void run('apply')}>{verb} reviewed role</AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>}
    </div>}
    {mustReload && <Button type="button" variant="outline" size="sm" onClick={() => {
      if (Date.now() < retryAt.current) {
        setNotice('Discord is still rate limiting requests. Wait before reloading.');
        return;
      }
      onReload();
    }}>Reload members</Button>}
  </section>;
}
