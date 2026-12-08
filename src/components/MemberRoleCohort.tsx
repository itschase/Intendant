import { useId, useRef, useState } from 'react';
import type { GuildMemberSummary, GuildRoleItem, GuildRolesResponse } from '../../shared/types';
import { MemberRoleBatch } from '@/components/MemberRoleBatch';
import { Button } from '@/components/ui/button';
import { Checkbox } from '@/components/ui/checkbox';
import { Label } from '@/components/ui/label';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { cohortRoles, isCohortMember, MAX_COHORT_MEMBERS, planCohortRole, selectCohortMembers, summarizeCohortRoles } from '@/lib/member-role-cohort';

type Props = {
  guildId: string;
  roster: readonly GuildMemberSummary[];
  page: readonly GuildMemberSummary[];
  hasMore: boolean;
  fixture?: boolean;
  csrfToken?: string | null;
  onReload?: () => void;
  onLoadRoleInventory?: () => Promise<GuildRolesResponse>;
};

export function MemberRoleCohort({ guildId, roster, page, hasMore, fixture = false, csrfToken, onReload, onLoadRoleInventory }: Props) {
  const id = useId();
  const [expanded, setExpanded] = useState(false);
  const [selection, setSelection] = useState<string[]>([]);
  const [roles, setRoles] = useState<GuildRoleItem[] | null>(null);
  const [roleId, setRoleId] = useState('');
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);
  const [batchLocked, setBatchLocked] = useState(false);
  const [batchVersion, setBatchVersion] = useState(0);
  const inFlight = useRef(false);
  const retryAt = useRef(0);
  const picked = selectCohortMembers(roster, selection);
  const selected = new Set(picked.map(member => member.userId));
  const choices = page.filter(isCohortMember);
  const coverage = summarizeCohortRoles(picked);
  const role = roles?.find(item => item.id === roleId);
  const preview = role && planCohortRole(picked, role.id);

  function selectPage(filter: 'all' | 'missing' | 'assigned') {
    if (batchLocked) return;
    const matches = choices.filter(member => filter === 'all' || member.roleIds.includes(roleId) === (filter === 'assigned'));
    setSelection([...new Set([...selected, ...matches.map(member => member.userId)])].slice(0, MAX_COHORT_MEMBERS));
  }

  function toggle(userId: string) {
    if (batchLocked) return;
    if (selected.has(userId)) {
      setSelection(picked.filter(member => member.userId !== userId).map(member => member.userId));
    } else if (picked.length < MAX_COHORT_MEMBERS && choices.some(member => member.userId === userId)) {
      setSelection([...selected, userId]);
    }
  }

  async function check() {
    if (!onLoadRoleInventory || inFlight.current || batchLocked) return;
    const retrySeconds = Math.ceil((retryAt.current - Date.now()) / 1000);
    if (retrySeconds > 0) {
      setError('Discord asked us to wait. Try again in ' + retrySeconds + ' seconds.');
      return;
    }
    inFlight.current = true;
    setError('');
    setRoleId('');
    setRoles(null);
    setLoading(true);
    try {
      const response = await onLoadRoleInventory();
      if (response.rateLimited) {
        const retry = response.retryAfterSeconds;
        const seconds = retry !== null && Number.isFinite(retry) && retry > 0 ? Math.ceil(retry) : 60;
        retryAt.current = Date.now() + seconds * 1000;
        setError('Discord asked us to wait. Try again in ' + seconds + ' seconds.');
        return;
      }
      const checked = cohortRoles(response, guildId);
      if (checked === null) setError('Current role permissions could not be confirmed. Check again before planning.');
      else setRoles(checked);
    } catch {
      setError('Could not check role permissions. No changes were made.');
    } finally {
      setLoading(false);
      inFlight.current = false;
    }
  }

  return <details onToggle={event => event.currentTarget.open && setExpanded(true)} className="rounded-lg border border-border bg-card">
    <summary className="cursor-pointer select-none rounded-lg p-3 text-sm font-medium outline-none focus-visible:ring-2 focus-visible:ring-ring">
      Role coverage for selected members
    </summary>
    {expanded && <div className="space-y-4 border-t border-border p-3" aria-labelledby={id + '-scope'}>
      <p id={id + '-scope'} className="text-sm text-muted-foreground">Select up to {MAX_COHORT_MEMBERS} people from loaded pages. Bots and members still in screening are excluded. {hasMore ? 'More members are not loaded.' : 'This does not check the whole server.'}</p>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="text-sm font-medium tabular-nums" role="status">{picked.length} selected</p>
        <div className="flex flex-wrap gap-1">
          <Button type="button" size="sm" variant="ghost" disabled={batchLocked || !choices.some(member => !selected.has(member.userId)) || picked.length >= MAX_COHORT_MEMBERS}
            onClick={() => selectPage('all')}>Select page</Button>
          {picked.length > 0 && <Button type="button" size="sm" variant="ghost" disabled={batchLocked} onClick={() => setSelection([])}>Clear selection</Button>}
        </div>
      </div>
      {choices.length > 0 ? <fieldset className="space-y-1">
        <legend className="text-sm font-medium">People on this page</legend>
        <ul className="grid gap-1.5 sm:grid-cols-2 lg:grid-cols-3">
          {choices.map((member, index) => {
            const inputId = id + '-member-' + index;
            const isSelected = selected.has(member.userId);
            return <li key={member.userId} className="flex min-w-0 items-center gap-2 rounded-md border border-border px-2 py-1.5">
              <Checkbox id={inputId} checked={isSelected} aria-label={'Select @' + member.username}
                disabled={batchLocked || (!isSelected && picked.length >= MAX_COHORT_MEMBERS)} onCheckedChange={() => toggle(member.userId)} />
              <Label htmlFor={inputId} className="min-w-0 flex-col items-start gap-0">
                <span className="w-full truncate">{member.displayName}</span>
                <span className="max-w-full truncate text-xs font-normal text-muted-foreground">@{member.username}</span>
              </Label>
            </li>;
          })}
        </ul>
      </fieldset> : <p className="text-sm text-muted-foreground">No eligible people on this page.</p>}
      {picked.length > 0 && <div className="space-y-2">
        <p className="text-sm text-muted-foreground">Selected across pages: {picked.map(member => '@' + member.username).join(', ')}</p>
        <details className="rounded-md border border-border p-2">
          <summary className="cursor-pointer text-sm font-medium outline-none focus-visible:ring-2 focus-visible:ring-ring">Role counts for selected members</summary>
          {coverage.length > 0 ? <ul className="mt-2 max-h-40 space-y-1 overflow-auto text-sm text-muted-foreground">
            {coverage.map(item => <li key={item.id} className="flex items-start justify-between gap-3">
              <span className="min-w-0 break-words">{item.name}</span><span className="shrink-0 tabular-nums">{item.count} of {picked.length}</span>
            </li>)}
          </ul> : <p className="mt-2 text-sm text-muted-foreground">No assigned roles in the loaded roster.</p>}
        </details>
      </div>}
      {(choices.length > 0 || picked.length > 0) && <div className="space-y-2">
        {onLoadRoleInventory ? <Button type="button" size="sm" variant="outline" onClick={() => void check()} disabled={loading || batchLocked}>
          {loading ? 'Checking roles' : roles ? 'Recheck roles' : 'Check roles'}
        </Button> : <p className="text-sm text-muted-foreground">Live role checks are unavailable here.</p>}
        {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
        {roles?.length === 0 && <p className="text-sm text-muted-foreground">No roles matched the safety criteria for this comparison.</p>}
        {!!roles?.length && <div className="max-w-sm space-y-1.5">
          <Label htmlFor={id + '-role'}>Role to review</Label>
          <Select disabled={batchLocked} value={roleId} onValueChange={setRoleId}>
            <SelectTrigger id={id + '-role'} className="w-full"><SelectValue placeholder="Choose a role" /></SelectTrigger>
            <SelectContent>{roles.map(item => <SelectItem key={item.id} value={item.id}>{item.name}</SelectItem>)}</SelectContent>
          </Select>
        </div>}
      </div>}
      {role && <div className="flex flex-wrap gap-2">
        <Button type="button" size="sm" variant="ghost" disabled={batchLocked || !choices.some(member => !selected.has(member.userId) && !member.roleIds.includes(roleId)) || picked.length >= MAX_COHORT_MEMBERS}
          onClick={() => selectPage('missing')}>Select missing on this page</Button>
        <Button type="button" size="sm" variant="ghost" disabled={batchLocked || !choices.some(member => !selected.has(member.userId) && member.roleIds.includes(roleId)) || picked.length >= MAX_COHORT_MEMBERS}
          onClick={() => selectPage('assigned')}>Select holders on this page</Button>
      </div>}
      {preview && picked.length > 0 && <section className="grid gap-2 sm:grid-cols-2" aria-label="Role coverage result">
        {([{ label: 'Already have role', people: preview.assigned }, { label: 'Missing role', people: preview.missing }]).map(({ label, people }) =>
          <div key={label} className="space-y-1 rounded-md border border-border p-2">
            <p className="text-sm font-medium">{label} <span className="tabular-nums">({people.length})</span></p>
            {people.length > 0 ? <ul className="space-y-0.5 text-sm text-muted-foreground">
              {people.map(member => <li key={member.userId} className="break-words">{member.displayName} · @{member.username}</li>)}
            </ul> : <p className="text-sm text-muted-foreground">None</p>}
          </div>)}
        <p className="text-sm text-muted-foreground sm:col-span-2">Coverage uses the loaded roster. No changes are made by this comparison.</p>
      </section>}
      {role && picked.length > 0 && onReload && <MemberRoleBatch key={batchVersion} guildId={guildId} members={picked} role={role} fixture={fixture}
        csrfToken={csrfToken} onBusyChange={setBatchLocked} onReload={() => {
          setBatchLocked(false);
          setBatchVersion(value => value + 1);
          setSelection([]);
          setRoles(null);
          setRoleId('');
          onReload();
        }} />}
    </div>}
  </details>;
}
