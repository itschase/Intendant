import { useRef, useState } from 'react';
import type { GuildRolesResponse } from '../../shared/types';
import { RoleOrderPlan } from '@/components/RoleOrderPlan';
import { Button } from '@/components/ui/button';
import { AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle, AlertDialogTrigger } from '@/components/ui/alert-dialog';
import { currentReorderSnapshot, reorderRetryAt, ReorderRequestError, submitRoleReorder, type ReorderPlan, type ReorderResult } from '@/lib/discord-role-reorder';

type Props = {
  inventory: GuildRolesResponse | null;
  stale?: boolean;
  fixture: boolean;
  presetKey?: string | null;
  csrfToken: string | null;
  onRecheck: () => void;
  onBusyChange: (busy: boolean) => void;
  submit?: typeof submitRoleReorder;
};

export function DiscordRoleOrder(props: Props) {
  const { inventory, stale } = props;
  const baseline = inventory && !stale ? currentReorderSnapshot(inventory) : null;
  if (!inventory || !baseline) return <RoleOrderPlan inventory={inventory} stale={stale} />;
  const scope = JSON.stringify([inventory.guild.id, inventory.checkedAt, inventory.userAuthority.reason, baseline.expected]);
  return <CheckedOrder key={scope} {...props} inventory={inventory} baseline={baseline} />;
}

function CheckedOrder({ inventory, baseline, fixture, presetKey, csrfToken, onRecheck, onBusyChange, submit = submitRoleReorder }: Props & {
  inventory: GuildRolesResponse; baseline: ReorderPlan;
}) {
  const owner = inventory.userAuthority.reason === 'owner';
  const [locks, setLocks] = useState<string[]>();
  const [message, setMessage] = useState('');
  const [stage, setStage] = useState<'inspect' | 'preview' | 'apply'>();
  const [result, setResult] = useState<{ key: string; value: ReorderResult; applied: boolean }>();
  const [refreshNeeded, setRefreshNeeded] = useState(false);
  const releaseAt = useRef(0);
  const busy = useRef(false);
  const verified = owner || locks !== undefined;

  async function run(mode: 'inspect' | 'preview' | 'apply', plan: ReorderPlan) {
    const key = JSON.stringify(plan.orderedIds);
    if (busy.current || refreshNeeded || (mode === 'inspect' && (owner || fixture)) ||
      (mode !== 'inspect' && !verified) || (!fixture && !csrfToken) ||
      (mode === 'apply' && (fixture || result?.key !== key || result.value.status !== 'ready' || result.applied))) return;
    if (Date.now() < releaseAt.current) {
      setMessage('Discord is still rate limiting role checks. Wait before trying again.');
      return;
    }
    busy.current = true;
    setStage(mode);
    setMessage('');
    setResult(undefined);
    onBusyChange(true);
    try {
      const value: ReorderResult = fixture
        ? { status: 'ready', detail: 'Sample preview. Discord roles are not changed in demo mode.' }
        : await submit(inventory.guild.id, csrfToken!, mode === 'inspect' ? 'preview' : mode, plan);
      if (value.retryAfterSeconds) releaseAt.current = reorderRetryAt(value.retryAfterSeconds);
      if (mode === 'inspect' && value.status === 'unchanged' && value.lockedRoleIds !== undefined) {
        setLocks(value.lockedRoleIds);
        setMessage('Your current role limits were checked.');
        return;
      }
      setResult({ key, value, applied: mode === 'apply' });
      if (mode === 'apply' || (value.status === 'blocked' && (value.retryAfterSeconds || !value.lockedRoleIds))) setRefreshNeeded(true);
    } catch (cause) {
      if (cause instanceof ReorderRequestError && cause.retryAfterSeconds) releaseAt.current = reorderRetryAt(cause.retryAfterSeconds);
      if (mode === 'apply') setRefreshNeeded(true);
      setMessage(cause instanceof ReorderRequestError ? cause.message : mode === 'apply'
        ? 'Discord did not confirm the new order. Recheck before trying again.'
        : 'Could not verify this plan. No roles were moved.');
    } finally {
      busy.current = false;
      setStage(undefined);
      onBusyChange(false);
    }
  }

  return <div className="space-y-3">
    {!verified && <section className="space-y-3 rounded-md border p-4" aria-label="Role management access">
      <p className="text-sm">To move Discord roles, managers need Manage Roles or Administrator. Only roles below both your highest role and Intendant’s can be moved.</p>
      {fixture
        ? <p className="text-sm text-muted-foreground">Manager role limits are not checked in demo mode.</p>
        : <Button type="button" variant="outline" disabled={!!stage || !csrfToken || refreshNeeded} onClick={() => void run('inspect', baseline)}>
          {stage === 'inspect' ? 'Checking role access' : 'Check my role access'}
        </Button>}
    </section>}
    {verified && <RoleOrderPlan inventory={inventory} lockedRoleIds={locks} presetKey={presetKey} busy={!!stage || refreshNeeded}
      renderApply={(plan, toolDisabled) => {
        const key = JSON.stringify(plan.orderedIds);
        const isReady = result?.key === key && result.value.status === 'ready' && !result.applied;
        return <div className="flex flex-wrap gap-2">
          <Button type="button" variant="outline"
            disabled={toolDisabled || !!stage || refreshNeeded || (!fixture && !csrfToken)}
            onClick={() => void run('preview', plan)}>{stage === 'preview' ? 'Checking proposed order' : 'Preview Discord changes'}</Button>
          {isReady && !fixture && !refreshNeeded && <AlertDialog>
            <AlertDialogTrigger asChild><Button type="button" disabled={!!stage}>Apply order to Discord</Button></AlertDialogTrigger>
            <AlertDialogContent>
              <AlertDialogHeader>
                <AlertDialogTitle>Reorder roles in {inventory.guild.name}?</AlertDialogTitle>
                <AlertDialogDescription>Role order affects who can manage other roles and members. Intendant will recheck both role limits before sending this order.</AlertDialogDescription>
              </AlertDialogHeader>
              <AlertDialogFooter>
                <AlertDialogCancel>Cancel</AlertDialogCancel>
                <AlertDialogAction onClick={() => void run('apply', plan)}>Apply reviewed order</AlertDialogAction>
              </AlertDialogFooter>
            </AlertDialogContent>
          </AlertDialog>}
          {result?.key === key && result.value.status === 'ready' && <p role="status" className="basis-full text-sm">{result.value.detail}</p>}
        </div>;
      }} />}
    {stage === 'apply' && <p role="status" className="text-sm">Applying the reviewed order. Keep this page open for confirmation.</p>}
    {message && <p role="status" className="text-sm">{message}</p>}
    {result && result.value.status !== 'ready' && <p role="status" className="text-sm">
      {result.value.status === 'applied' ? 'Order verified. ' : ''}{result.value.detail}
    </p>}
    {result?.value.auditRecorded === false && <p role="status" className="text-sm">Intendant could not save its audit entry. Check Discord’s Audit Log.</p>}
    {result?.value.retryAfterSeconds && <p role="status" className="text-sm">Discord asked us to wait at least {result.value.retryAfterSeconds} seconds. Nothing will retry automatically.</p>}
    {refreshNeeded && <Button type="button" variant="outline" disabled={!!stage} onClick={() => {
      if (Date.now() < releaseAt.current) setMessage('Discord is still rate limiting role checks. Wait before rechecking.');
      else onRecheck();
    }}>Reload Discord roles</Button>}
  </div>;
}
