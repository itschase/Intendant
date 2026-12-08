import { useId, useRef, useState } from 'react';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle, DialogTrigger } from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { cleanRoleViewName, sameRoleViewName } from '@/lib/role-organizer';
import type { PlannedRole } from '@/lib/role-order-plan';
import { MAX_ORDER_PRESETS, readRoleOrderPresets, restoreRoleOrder, writeRoleOrderPresets, type OrderPreset } from '@/lib/role-order-presets';

type Props = { storeKey: string; current: PlannedRole[]; draft: PlannedRole[]; busy: boolean; onLoad: (rows: PlannedRole[], name: string) => void };

export function RoleOrderPresets({ storeKey, current, draft, busy, onLoad }: Props) {
  const id = useId();
  const input = useRef<HTMLInputElement>(null);
  const [open, setOpen] = useState(false);
  const [presets, setPresets] = useState<OrderPreset[]>([]);
  const [name, setName] = useState('');
  const [notice, setNotice] = useState('');
  const [error, setError] = useState('');
  const normalized = cleanRoleViewName(name);

  function changeOpen(next: boolean) {
    setOpen(next);
    if (!next) return;
    setNotice(''); setError(''); setName('');
    try { setPresets(readRoleOrderPresets(window.localStorage, storeKey)); }
    catch { setPresets([]); setError('Saved orders are unavailable in this browser.'); }
  }

  function save() {
    if (!normalized || busy) return;
    try {
      const live = readRoleOrderPresets(window.localStorage, storeKey);
      if (live.some(preset => sameRoleViewName(preset.name, normalized))) { setError('Choose a different name.'); return; }
      if (live.length >= MAX_ORDER_PRESETS) { setError('Remove a saved order first.'); return; }
      const next = [...live, { name: normalized, orderedIds: draft.map(row => row.role.id) }];
      writeRoleOrderPresets(window.localStorage, storeKey, next);
      setPresets(next); setName(''); setError(''); setNotice('Order saved.');
    } catch { setError('This browser could not save the order.'); }
  }

  function remove(preset: OrderPreset) {
    if (busy) return;
    try {
      const next = readRoleOrderPresets(window.localStorage, storeKey).filter(row => !sameRoleViewName(row.name, preset.name));
      writeRoleOrderPresets(window.localStorage, storeKey, next);
      setPresets(next); setError(''); setNotice('Saved order removed.');
      input.current?.focus();
    } catch { setError('This browser could not remove the order.'); }
  }

  return <Dialog open={open} onOpenChange={changeOpen}>
    <DialogTrigger asChild><Button type="button" size="sm" variant="outline" disabled={busy}>Saved orders</Button></DialogTrigger>
    <DialogContent className="max-h-[85dvh] overflow-y-auto">
      <DialogHeader>
        <DialogTitle>Saved orders</DialogTitle>
        <DialogDescription>Save this order in this browser. Loading one only changes the draft.</DialogDescription>
      </DialogHeader>
      <form className="space-y-2" onSubmit={event => { event.preventDefault(); save(); }}>
        <Label htmlFor={id}>Order name</Label>
        <div className="flex flex-wrap gap-2">
          <Input id={id} ref={input} className="min-w-0 flex-1" value={name} maxLength={48} disabled={busy}
            onChange={event => { setName(event.target.value); setError(''); }} />
          <Button type="submit" disabled={!normalized || busy}>Save order</Button>
        </div>
      </form>
      {presets.length ? <ul aria-label="Saved orders list" className="divide-y rounded-md border">
        {presets.map(preset => {
          const restored = restoreRoleOrder(current, preset);
          return <li key={preset.name} className="flex flex-wrap items-start justify-between gap-2 p-2">
            <div className="min-w-0">
              <p className="break-words text-sm font-medium">{preset.name}</p>
              {!restored && <p className="text-xs text-muted-foreground">Roles or limits changed. This order cannot be loaded.</p>}
            </div>
            <div className="flex flex-wrap gap-1">
              <Button type="button" size="sm" variant="outline" disabled={!restored || busy} aria-label={'Load order ' + preset.name}
                onClick={() => { if (restored && !busy) { onLoad(restored, preset.name); setOpen(false); } }}>Load draft</Button>
              <Button type="button" size="sm" variant="ghost" disabled={busy} aria-label={'Remove order ' + preset.name}
                onClick={() => remove(preset)}>Remove</Button>
            </div>
          </li>;
        })}
      </ul> : <p className="text-sm text-muted-foreground">No saved orders yet.</p>}
      {error ? <p role="alert" className="text-sm text-destructive">{error}</p> : notice && <p role="status" className="text-sm">{notice}</p>}
    </DialogContent>
  </Dialog>;
}
