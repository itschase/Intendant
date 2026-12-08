import { useId, useRef, useState } from 'react';
import type { GuildRoleItem, GuildRolesResponse } from '../../shared/types';
import { canPlanRoleDisplay, displayRoleEligible, roleDisplayLimit, roleDisplayRetryUntil, RoleDisplayThrottle, submitRoleDisplay, type DisplayOperation, type DisplayResult } from '@/lib/role-display-operations';
import { Button } from '@/components/ui/button';
import { Checkbox } from '@/components/ui/checkbox';
import { Input } from '@/components/ui/input';
import { Switch } from '@/components/ui/switch';
import { AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle, AlertDialogTrigger } from '@/components/ui/alert-dialog';

const statusLabel = {
  ready: 'Ready', unchanged: 'No change', blocked: 'Blocked', applied: 'Applied',
  failed: 'Failed', unknown: 'Not confirmed', not_attempted: 'Not attempted',
};
type Edit = { name: string; hoist: boolean };
type Props = {
  inventory: GuildRolesResponse; fixture: boolean; csrfToken: string | null; onRecheck: () => void;
  submit?: typeof submitRoleDisplay;
  onApplyPending?: (pending: boolean) => void;
};

export function RoleDisplayBatch(props: Props) {
  return <RoleDisplayEditor key={props.inventory.guild.id + ':' + props.inventory.checkedAt} {...props} />;
}

function RoleDisplayEditor({ inventory, fixture, csrfToken, onRecheck, onApplyPending, submit = submitRoleDisplay }: Props) {
  const id = useId();
  const [search, setSearch] = useState('');
  const [draft, setDraft] = useState<Record<string, Edit>>({});
  const [result, setResult] = useState<DisplayResult>();
  const [stage, setStage] = useState<'preview' | 'apply'>();
  const [notice, setNotice] = useState('');
  const [checking, setChecking] = useState(false);
  const [needsRecheck, setNeedsRecheck] = useState(false);
  const [retryUntil, setRetryUntil] = useState(0);
  const busy = useRef(false);
  const allowed = canPlanRoleDisplay(inventory);
  const roles = inventory.roles.filter(displayRoleEligible);
  const matching = roles.filter(role => role.name.toLowerCase().includes(search.trim().toLowerCase()) || role.id === search.trim());
  const selected = roles.filter(role => Object.hasOwn(draft, role.id));
  const invalid = selected.filter(role => {
    const name = draft[role.id].name.trim();
    return !name || [...name].length > 100 || /[\p{Cc}\p{Cs}\u202a-\u202e\u2066-\u2069]/u.test(name);
  });
  const changes = selected.flatMap((role): DisplayOperation[] => {
    const next = draft[role.id];
    const expected = { name: role.name, hoist: role.hoist };
    const update = {
      ...(next.name.trim() !== role.name && { name: next.name.trim() }),
      ...(next.hoist !== role.hoist && { hoist: next.hoist }),
    };
    return Object.keys(update).length ? [{ id: role.id, expected, update }] : [];
  });
  const ready = allowed && stage === 'preview' && !checking && !needsRecheck && !!result &&
    result.items.some(row => row.status === 'ready') && result.items.every(row => row.status === 'ready' || row.status === 'unchanged');

  function change(role: GuildRoleItem, next?: Edit) {
    if (busy.current || needsRecheck) return;
    setDraft(previous => {
      const copy = { ...previous };
      if (next) {
        if (!Object.hasOwn(copy, role.id) && Object.keys(copy).length >= roleDisplayLimit) return previous;
        copy[role.id] = next;
      } else delete copy[role.id];
      return copy;
    });
    setStage(undefined);
    setResult(undefined);
    setNotice('');
  }

  async function run(mode: 'preview' | 'apply') {
    if (!allowed || busy.current || needsRecheck || invalid.length || !changes.length ||
        (!fixture && !csrfToken) || (mode === 'apply' && (fixture || !ready))) return;
    busy.current = true;
    setChecking(true);
    setStage(mode);
    setNotice('');
    setResult(undefined);
    // Once a write is attempted, a fresh inventory is required before any new batch.
    if (mode === 'apply') {
      setNeedsRecheck(true);
      onApplyPending?.(true);
    }
    try {
      const next: DisplayResult = fixture
        ? { items: changes.map(change => ({ id: change.id, status: 'ready', detail: 'Sample preview. Nothing will change in Discord.' })) }
        : await submit(inventory.guild.id, csrfToken!, mode, changes);
      setResult(next);
      if (next.retryAfterSeconds) setRetryUntil(roleDisplayRetryUntil(next.retryAfterSeconds));
      if (next.retryAfterSeconds || next.items.some(row => row.status === 'blocked' || row.status === 'unknown')) setNeedsRecheck(true);
    } catch (cause) {
      // Network errors may happen after Discord accepts a write.
      if (cause instanceof RoleDisplayThrottle) {
        if (cause.retryAfterSeconds) setRetryUntil(roleDisplayRetryUntil(cause.retryAfterSeconds));
        setNeedsRecheck(true);
        setNotice(cause.message);
      } else if (mode === 'apply') setNotice('The outcome is not confirmed. Recheck these roles before trying again.');
      else setNotice(cause instanceof Error ? cause.message : 'Could not review the plan.');
    } finally {
      busy.current = false;
      setChecking(false);
      if (mode === 'apply') onApplyPending?.(false);
    }
  }

  if (!allowed) return <p role="status" className="rounded-md border p-4 text-sm text-muted-foreground">
    Bulk display edits need a verified server owner and a bot that can manage roles.
  </p>;

  return <section aria-labelledby={id + '-title'} className="space-y-4">
    <div className="flex flex-wrap items-start justify-between gap-3">
      <div>
        <h2 id={id + '-title'} className="text-lg font-semibold">Bulk role display edits</h2>
        <p className="text-sm text-muted-foreground">Rename roles or show them separately in Discord’s member list. Permissions and membership stay unchanged.</p>
      </div>
      <span className="text-sm text-muted-foreground tabular-nums">{selected.length} / {roleDisplayLimit} selected</span>
    </div>
    {!fixture && !csrfToken && <p role="status" className="text-sm text-muted-foreground">Sign in again before reviewing changes.</p>}
    <div className="grid gap-4 xl:grid-cols-[minmax(14rem,1fr)_minmax(0,2fr)]">
      <div className="min-w-0 space-y-2">
        <label htmlFor={id + '-search'} className="text-sm font-medium">Find manageable roles</label>
        <Input id={id + '-search'} type="search" value={search} maxLength={100} onChange={e => setSearch(e.target.value)} placeholder="Role name or ID" />
        {matching.length ? <ul aria-label="Manageable roles" className="max-h-72 divide-y overflow-y-auto rounded-md border">
          {matching.map(role => {
            const checked = Object.hasOwn(draft, role.id);
            return <li key={role.id}>
              <label className="flex items-center gap-2 p-2.5 text-sm">
                <Checkbox checked={checked} disabled={checking || needsRecheck || (!checked && selected.length >= roleDisplayLimit)}
                  onCheckedChange={value => change(role, value === true ? { name: role.name, hoist: role.hoist } : undefined)} />
                <span className="min-w-0 break-words">{role.name}</span>
              </label>
            </li>;
          })}
        </ul> : <p className="text-sm text-muted-foreground">No matching manageable roles.</p>}
      </div>
      <div className="min-w-0 space-y-2">
        <h3 className="text-sm font-medium">Selected roles</h3>
        {selected.length ? <ul aria-label="Selected roles" className="divide-y rounded-md border">
          {selected.map(role => <li key={role.id} className="grid gap-3 p-3 sm:grid-cols-[minmax(0,1fr)_auto]">
            <div className="min-w-0 space-y-1">
              <label htmlFor={id + '-name-' + role.id} className="text-sm font-medium break-words">Name for {role.name}</label>
              <Input id={id + '-name-' + role.id} value={draft[role.id].name} maxLength={200} disabled={checking || needsRecheck}
                aria-invalid={invalid.includes(role)} onChange={e => change(role, { ...draft[role.id], name: e.target.value })} />
            </div>
            <label className="flex items-center gap-2 self-end pb-2 text-sm">
              <Switch checked={draft[role.id].hoist} disabled={checking || needsRecheck} aria-label={'Show ' + role.name + ' separately'}
                onCheckedChange={hoist => change(role, { ...draft[role.id], hoist })} />
              Show separately
            </label>
          </li>)}
        </ul> : <p className="text-sm text-muted-foreground">Choose the exact roles to edit.</p>}
      </div>
    </div>
    {invalid.length > 0 && <p role="alert" className="text-sm text-destructive">Role names need 1 to 100 characters without control characters.</p>}
    <div className="flex flex-wrap gap-2">
      <Button type="button" variant="outline" disabled={checking || needsRecheck || !changes.length || !!invalid.length || (!fixture && !csrfToken)}
        onClick={() => void run('preview')}>{checking && stage === 'preview' ? 'Checking roles' : 'Preview changes'}</Button>
      {!fixture && ready && <AlertDialog>
        <AlertDialogTrigger asChild><Button type="button">Apply to Discord</Button></AlertDialogTrigger>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Apply changes to {inventory.guild.name}?</AlertDialogTitle>
            <AlertDialogDescription>Intendant will recheck the {changes.length} selected changes. Discord applies roles individually, so some may succeed before a failure.</AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancel</AlertDialogCancel>
            <AlertDialogAction onClick={() => void run('apply')}>Apply reviewed changes</AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>}
      {needsRecheck && <Button type="button" variant="outline" disabled={checking} onClick={() => {
        if (Date.now() >= retryUntil) onRecheck();
        else setNotice('Discord is still rate limiting this check. Wait before rechecking.');
      }}>Recheck role results</Button>}
    </div>
    {checking && stage === 'apply' && <p role="status" className="text-sm">Applying reviewed changes. Keep this workspace open for the result.</p>}
    {notice && <p role="alert" className="text-sm text-destructive">{notice}</p>}
    {result && <div className="space-y-2">
      <h3 className="text-sm font-semibold">{stage === 'preview' ? 'Review' : 'Results'}</h3>
      {result.retryAfterSeconds && <p role="status" className="text-sm">Discord asked us to wait at least {result.retryAfterSeconds} seconds. Nothing will retry automatically.</p>}
      {result.auditRecorded === false && <p role="status" className="text-sm">The Intendant audit entry could not be saved. Check Discord’s Audit Log.</p>}
      <ul className="divide-y rounded-md border" aria-label="Role batch results">
        {result.items.map(row => {
          const planned = changes.find(change => change.id === row.id);
          if (!planned) return null;
          return <li key={row.id} className="space-y-0.5 p-3 text-sm">
            <p className="break-words font-medium">{planned.expected.name}{planned.update.name ? ' → ' + planned.update.name : ''}</p>
            {planned.update.hoist !== undefined && <p>{planned.update.hoist ? 'Show separately' : 'Stop showing separately'}</p>}
            <p className="text-muted-foreground">{statusLabel[row.status]}: {row.detail}</p>
          </li>;
        })}
      </ul>
    </div>}
  </section>;
}
