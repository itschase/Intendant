import { useId, useState } from 'react';
import type { GuildRolesResponse } from '../../shared/types';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import {
  alphabetizeRoleSegments, changedRoleRanks, createRoleOrderPlan, formatRoleOrderPlan, movePlannedRole, type PlannedRole,
} from '@/lib/role-order-plan';

type Props = { inventory: GuildRolesResponse | null; stale?: boolean };

export function RoleOrderPlan({ inventory, stale = false }: Props) {
  const id = useId();
  const original = inventory && !stale ? createRoleOrderPlan(inventory) : null;
  const scope = original && inventory
    ? JSON.stringify([inventory.guild.id, inventory.checkedAt, original.map(row => [row.role.id, row.role.name, row.role.position, row.anchor])])
    : null;

  return <section aria-labelledby={id} className="space-y-3 rounded-xl border p-4">
    <div>
      <h2 id={id} className="font-semibold text-balance">Role order plan</h2>
      <p className="mt-1 text-sm text-muted-foreground">Rehearse the Discord hierarchy without changing roles.</p>
    </div>
    {original && scope ? <DraftOrder key={scope} original={original} /> : <p className="rounded-md bg-muted p-3 text-sm">
      {stale || !inventory ? 'Check current roles before starting a plan.'
        : inventory.userAuthority.reason !== 'owner' || !inventory.userAuthority.authorized ? 'Only the server owner can plan hierarchy changes here.'
        : 'A fresh role check and verified bot hierarchy are required.'}
    </p>}
  </section>;
}

function DraftOrder({ original }: { original: PlannedRole[] }) {
  const [draft, setDraft] = useState<PlannedRole[] | null>(null);
  const [previous, setPrevious] = useState<PlannedRole[] | null>(null);
  const [message, setMessage] = useState('');
  const rows = draft ?? original;
  const changes = changedRoleRanks(original, rows);
  const hasMoves = rows.some((row, i) => !row.anchor && rows[i + 1] && !rows[i + 1].anchor);
  function change(next: PlannedRole[], feedback: string) {
    if (next.every((row, i) => row.role.id === rows[i].role.id)) {
      setMessage('No order changes.');
      return;
    }
    setPrevious(rows);
    setDraft(next);
    setMessage(feedback);
  }

  return <div className="space-y-3">
    <div className="flex flex-wrap items-center gap-2">
      <Button size="sm" type="button" variant="outline" disabled={!hasMoves}
        onClick={() => change(alphabetizeRoleSegments(rows), 'Sorted movable groups by name.')}>Sort movable groups A–Z</Button>
      <Button size="sm" type="button" variant="ghost" disabled={!previous} onClick={() => {
        setDraft(previous); setPrevious(null); setMessage('Last change undone.');
      }}>Undo</Button>
      <Button size="sm" type="button" variant="ghost" disabled={!changes.length} onClick={() => {
        setDraft(null); setPrevious(null); setMessage('Restored the current Discord order.');
      }}>Reset plan</Button>
    </div>
    <p className="text-xs text-muted-foreground">Highest role first. Fixed roles stay in place and cannot be crossed.</p>
    <p role="status" className="sr-only">{message}</p>
    <ol aria-label="Proposed role hierarchy" className="max-h-96 divide-y overflow-y-auto rounded-md border">
      {rows.map(({ role, anchor }, index) => <li key={role.id} className="flex flex-wrap items-center justify-between gap-2 p-2.5">
        <div className="flex min-w-0 items-start gap-2">
          <span className="w-8 shrink-0 text-sm tabular-nums text-muted-foreground">{index + 1}.</span>
          <div className="min-w-0">
            <p className="break-words text-sm font-medium">{role.name}</p>
            {anchor && <Badge variant="secondary" className="mt-0.5 whitespace-normal">{anchor}</Badge>}
          </div>
        </div>
        {!anchor && <div className="flex gap-1">
          {([-1, 1] as const).map(direction => {
            const neighbor = rows[index + direction];
            const blocked = !neighbor || !!neighbor.anchor;
            const label = direction < 0 ? 'Move up' : 'Move down';
            return <Button key={direction} type="button" size="sm" variant="ghost" aria-label={label + ': ' + role.name}
              aria-disabled={blocked} className="aria-disabled:opacity-45" onClick={() => {
                if (!blocked) change(movePlannedRole(rows, role.id, direction), role.name + ' moved to rank ' + (index + direction + 1) + '.');
              }}>{label}</Button>;
          })}
        </div>}
      </li>)}
    </ol>
    {!!changes.length && <div className="space-y-2 rounded-md border p-3">
      <p className="text-sm font-medium">Rank changes ({changes.length})</p>
      <ul aria-label="Role rank changes" className="max-h-40 space-y-1 overflow-y-auto text-sm">
        {changes.map(({ role, before, after }) => <li key={role.id} className="flex min-w-0 flex-wrap justify-between gap-2">
          <span className="break-words">{role.name}</span>
          <span className="whitespace-nowrap tabular-nums">{before} → {after}</span>
        </li>)}
      </ul>
      <a className="inline-flex text-sm font-medium underline underline-offset-2" download="intendant-role-order-plan.txt"
        href={'data:text/plain;charset=utf-8,' + encodeURIComponent(formatRoleOrderPlan(rows, original))}>Download plan</a>
    </div>}
  </div>;
}
