import { type DragEvent, type ReactNode, useId, useRef, useState } from 'react';
import { IconGripVertical } from '@tabler/icons-react';
import type { GuildRolesResponse } from '../../shared/types';
import { Badge } from '@/components/ui/badge';
import { RoleOrderPresets } from '@/components/RoleOrderPresets';
import { Button } from '@/components/ui/button';
import { Checkbox } from '@/components/ui/checkbox';
import { Input } from '@/components/ui/input';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import {
  alphabetizeRoleSegments, changedRoleRanks, createRoleOrderPlan, formatRoleOrderPlan, makeRoleReorderPlan, movePlannedRoleBlock, movePlannedRoleToIndex, roleSegmentBounds, type PlannedRole, type RoleReorderPlan,
} from '@/lib/role-order-plan';

type Props = {
  inventory: GuildRolesResponse | null;
  stale?: boolean;
  lockedRoleIds?: readonly string[];
  busy?: boolean;
  presetKey?: string | null;
  renderApply?: (plan: RoleReorderPlan, toolDisabled: boolean) => ReactNode;
};

export function RoleOrderPlan({ inventory, stale = false, lockedRoleIds, busy = false, renderApply, presetKey }: Props) {
  const id = useId();
  const original = inventory && !stale ? createRoleOrderPlan(inventory, { lockedRoleIds }) : null;
  const scope = original && inventory
    ? JSON.stringify([inventory.guild.id, inventory.checkedAt, original.map(row => [row.role.id, row.role.name, row.role.position, row.anchor])])
    : null;

  return <section aria-labelledby={id} className="space-y-3 rounded-xl border p-4">
    <div>
      <h2 id={id} className="font-semibold text-balance">Role order plan</h2>
      <p className="mt-1 text-sm text-muted-foreground">Arrange role positions. Planning alone does not change Discord.</p>
    </div>
    {original && scope ? <DraftOrder key={scope} original={original} busy={busy} renderApply={renderApply} presetKey={presetKey} /> : <p className="rounded-md bg-muted p-3 text-sm">
      {stale || !inventory ? 'Check current roles before starting a plan.'
        : !inventory.userAuthority.authorized ? 'Your server access could not be verified.'
        : inventory.userAuthority.reason !== 'owner' && !lockedRoleIds ? 'Check your Manage Roles access before planning.'
        : 'A fresh role check and verified bot hierarchy are required.'}
    </p>}
  </section>;
}

function DraftOrder({ original, busy, renderApply, presetKey }: { original: PlannedRole[]; busy: boolean; renderApply?: Props['renderApply']; presetKey?: string | null }) {
  const dragRole = useRef<string | null>(null);
  const searchId = useId();
  const [search, setSearch] = useState('');
  const [selected, setSelected] = useState<ReadonlySet<string>>(new Set());
  const [destinationOpen, setDestinationOpen] = useState(false);
  const [dragOver, setDragOver] = useState<{ id: string; after: boolean } | null>(null);
  const [rankPicker, setRankPicker] = useState<string | null>(null);
  const [draft, setDraft] = useState<PlannedRole[] | null>(null);
  const [previous, setPrevious] = useState<PlannedRole[] | null>(null);
  const [message, setMessage] = useState('');
  const rows = draft ?? original;
  const visible = rows.filter(row => row.role.name.toLowerCase().includes(search.trim().toLowerCase()));
  const visibleColors = visible.filter(row => !row.anchor && row.role.colorHex && /^0+$/.test(row.role.rawPermissions));
  const changes = changedRoleRanks(original, rows);
  const hasMoves = rows.some((row, i) => !row.anchor && rows[i + 1] && !rows[i + 1].anchor);
  function change(next: PlannedRole[], feedback: string) {
    if (busy) return;
    if (next.every((row, i) => row.role.id === rows[i].role.id)) {
      setMessage('No order changes.');
      return;
    }
    setPrevious(rows);
    setDraft(next);
    setMessage(feedback);
  }

  function move(role: PlannedRole['role'], index: number) {
    change(movePlannedRoleToIndex(rows, role.id, index), role.name + ' moved to rank ' + (index + 1) + '.');
  }

  function dragIds(id: string) {
    return selected.has(id) ? selected : new Set([id]);
  }

  function dropAfter(event: DragEvent) {
    const bounds = event.currentTarget.getBoundingClientRect();
    return event.clientY > bounds.top + bounds.height / 2;
  }

  function getDragPlan(event: DragEvent, targetId: string) {
    if (busy || !dragRole.current) return rows;
    const ids = dragIds(dragRole.current);
    if (ids.size === 1 && !selected.has(dragRole.current)) {
      const originalIndex = rows.findIndex(row => row.role.id === dragRole.current);
      const targetIndex = rows.findIndex(row => row.role.id === targetId);
      const single = movePlannedRoleToIndex(rows, dragRole.current, targetIndex);
      if (single !== rows || originalIndex === targetIndex) return single;
    }
    return movePlannedRoleBlock(rows, ids, targetId, dropAfter(event));
  }

  function moveBlock(ids: ReadonlySet<string>, targetId: string, after: boolean) {
    change(movePlannedRoleBlock(rows, ids, targetId, after), ids.size + ' selected roles moved in the plan.');
  }

  function allowDrop(event: DragEvent, targetId: string) {
    if (getDragPlan(event, targetId) === rows) return;
    event.preventDefault();
    event.dataTransfer.dropEffect = 'move';
    const after = dropAfter(event);
    setDragOver(current => current?.id === targetId && current.after === after ? current : { id: targetId, after });
  }

  return <div className="space-y-3">
    <div className="flex flex-wrap items-center gap-2">
      <Button size="sm" type="button" variant="outline" disabled={busy || !hasMoves}
        onClick={() => change(alphabetizeRoleSegments(rows), 'Sorted movable groups by name.')}>Sort movable groups A–Z</Button>
      {presetKey && <RoleOrderPresets key={presetKey} storeKey={presetKey} current={original} draft={rows} busy={busy}
        onLoad={(next, name) => change(next, 'Loaded saved order: ' + name + '.')} />}
      <Button size="sm" type="button" variant="ghost" disabled={busy || !previous} onClick={() => {
        setDraft(previous); setPrevious(null); setMessage('Last change undone.');
      }}>Undo</Button>
      <Button size="sm" type="button" variant="ghost" disabled={busy || !changes.length} onClick={() => {
        setDraft(null); setPrevious(null); setMessage('Restored the current Discord order.');
      }}>Reset plan</Button>
    </div>
    <div className="flex flex-wrap items-end gap-2 rounded-md border bg-muted/25 p-2">
      <div className="min-w-40 flex-1">
        <label htmlFor={searchId} className="sr-only">Find roles by name</label>
        <Input id={searchId} value={search} onChange={event => setSearch(event.target.value)} placeholder="Find roles…" />
      </div>
      <Button size="sm" type="button" variant="ghost" disabled={busy || !visibleColors.length} onClick={() => {
        setSelected(current => new Set([...current, ...visibleColors.map(row => row.role.id)]));
      }}>Select visible colors</Button>
      {!!selected.size && <>
        <span className="text-sm font-medium tabular-nums" role="status">{selected.size} selected</span>
        <Select value="" disabled={busy} onOpenChange={setDestinationOpen} onValueChange={value => {
          const [side, targetId] = value.split(':');
          moveBlock(selected, targetId, side === 'after');
        }}>
          <SelectTrigger aria-label="Move selected roles to" size="sm"><SelectValue placeholder="Move selected to…" /></SelectTrigger>
          <SelectContent>{destinationOpen && rows.flatMap(row => ([false, true] as const).flatMap(after =>
            movePlannedRoleBlock(rows, selected, row.role.id, after) === rows ? [] : [
              <SelectItem key={String(after) + row.role.id} value={(after ? 'after:' : 'before:') + row.role.id}>
                {after ? 'Below ' : 'Above '}{row.role.name}
              </SelectItem>,
            ]))}</SelectContent>
        </Select>
        <Button size="sm" type="button" variant="ghost" disabled={busy} onClick={() => setSelected(new Set())}>Clear selection</Button>
      </>}
    </div>
    <p className="text-xs text-muted-foreground">Check roles, then drag a checked role or choose where to move the group. Changes stay in the plan until you apply them.</p>
    <p role="status" className="sr-only">{message}</p>
    <ol aria-label="Proposed role hierarchy" className="max-h-[60vh] divide-y overflow-y-auto rounded-md border">
      {visible.map(({ role, anchor }) => {
        const index = rows.findIndex(row => row.role.id === role.id);
        const bounds = roleSegmentBounds(rows, index);
        const draggable = !busy && !anchor;
        return <li key={role.id}
        className={'flex flex-wrap items-center justify-between gap-2 p-2.5' + (dragOver?.id === role.id ? (dragOver.after ? ' bg-accent border-b-2 border-b-primary' : ' bg-accent border-t-2 border-t-primary') : selected.has(role.id) ? ' bg-muted/70' : '')}
        onDragOver={event => allowDrop(event, role.id)}
        onDragLeave={event => {
          if (!(event.relatedTarget instanceof Node && event.currentTarget.contains(event.relatedTarget))) setDragOver(null);
        }}
        onDrop={event => {
          if (busy || !dragRole.current) return;
          event.preventDefault();
          const next = getDragPlan(event, role.id);
          if (next !== rows) change(next, dragIds(dragRole.current).size + ' roles moved in the plan.');
          dragRole.current = null;
          setDragOver(null);
        }}>
        <div className="flex min-w-0 items-center gap-2">
          {anchor ? <span aria-hidden="true" className="size-4 shrink-0" /> : <Checkbox aria-label={'Select ' + role.name}
            disabled={busy} checked={selected.has(role.id)} onCheckedChange={checked => setSelected(current => {
              const next = new Set(current);
              if (checked === true) next.add(role.id); else next.delete(role.id);
              return next;
            })} />}
          <span aria-hidden="true" draggable={draggable} className={"flex w-12 shrink-0 items-center gap-0.5 text-sm tabular-nums text-muted-foreground" + (draggable ? " cursor-grab active:cursor-grabbing" : "")}
            onDragStart={event => {
              if (!draggable) { event.preventDefault(); return; }
              dragRole.current = role.id;
              event.dataTransfer.effectAllowed = 'move';
              event.dataTransfer.setData('application/x-intendant-role', 'move');
            }} onDragEnd={() => {
              dragRole.current = null;
              setDragOver(null);
            }}>{draggable && <IconGripVertical className="size-4 shrink-0" />}{index + 1}.</span>
          {role.colorHex && <span aria-hidden="true" className="size-3.5 shrink-0 rounded-sm border border-border" style={{ backgroundColor: role.colorHex }} />}
          <div className="min-w-0">
            <p className="break-words text-sm font-medium"><span className="sr-only">Rank {index + 1}: </span><span>{role.name}</span></p>
            {anchor && <Badge variant="secondary" className="mt-0.5 whitespace-normal">{anchor}</Badge>}
          </div>
        </div>
        {!anchor && <div className="flex flex-wrap gap-1">
          {(() => {
            if (!bounds || bounds[0] === bounds[1]) return null;
            const ranks = rankPicker === role.id ? Array.from({ length: bounds[1] - bounds[0] + 1 }, (_, offset) => bounds[0] + offset) : [];
            return <Select value={String(index)} disabled={busy} onOpenChange={open => setRankPicker(open ? role.id : null)} onValueChange={value => move(role, Number(value))}>
              <SelectTrigger aria-label={'Move to rank: ' + role.name} size="sm"><SelectValue>Rank {index + 1}</SelectValue></SelectTrigger>
              <SelectContent>{ranks.map(rank => <SelectItem key={rank} value={String(rank)}>Rank {rank + 1}</SelectItem>)}</SelectContent>
            </Select>;
          })()}
          {([-1, 1] as const).map(direction => {
            const neighbor = rows[index + direction];
            const blocked = busy || !neighbor || !!neighbor.anchor;
            const label = direction < 0 ? 'Move up' : 'Move down';
            return <Button key={direction} type="button" size="sm" variant="ghost" aria-label={label + ': ' + role.name}
              aria-disabled={blocked} className="aria-disabled:opacity-45" onClick={() => {
                if (!blocked) move(role, index + direction);
              }}>{label}</Button>;
          })}
        </div>}
        </li>;
      })}
    </ol>
    {!visible.length && <p className="text-sm text-muted-foreground">No roles match that name.</p>}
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
    {renderApply?.(makeRoleReorderPlan(original, rows), busy || !changes.length)}
  </div>;
}
