import { useState } from 'react';
import { reuseAnnouncementAppearance } from '../../shared/announcement-appearance';
import type { AnnouncementArtworkSettings } from '../../shared/announcement-artwork';
import type { BannerEvent } from '../../shared/announcement-design';
import { Button } from '@/components/ui/button';
import { Checkbox } from '@/components/ui/checkbox';

type Target = { event: BannerEvent; label: string; design: AnnouncementArtworkSettings };
type Update = { event: BannerEvent; design: AnnouncementArtworkSettings; previous: AnnouncementArtworkSettings };

export function AnnouncementSharedAppearance({ source, targets, onApply }: {
  source: AnnouncementArtworkSettings;
  targets: Target[];
  onApply: (updates: Update[]) => void;
}) {
  const [selected, setSelected] = useState<BannerEvent[]>([]);
  const [applied, setApplied] = useState('');
  const rows = targets.map(target => ({ ...target, appearance: reuseAnnouncementAppearance(source, target.design) }));
  const updates = rows.flatMap(({ event, design: previous, appearance }) =>
    'design' in appearance && selected.includes(event) ? [{ event, design: appearance.design, previous }] : []);
  return <details className="rounded-md border border-border p-3">
    <summary className="cursor-pointer select-none text-sm font-medium">Apply this appearance to other announcements</summary>
    <div className="mt-3 grid gap-2">
      <p className="text-xs text-muted-foreground">Copies the layout and styling. Each event keeps its wording, message, and destination. Review and save each draft separately; future edits aren't linked.</p>
      {rows.map(({event, label, appearance}) => <div className="grid gap-1" key={event}>
        <label className="flex min-h-8 items-center gap-2 text-sm">
          <Checkbox checked={selected.includes(event) && 'design' in appearance} disabled={'error' in appearance}
            aria-describedby={'error' in appearance ? 'appearance-unavailable-'+event : undefined}
            onCheckedChange={checked=>{setApplied('');setSelected(current=>checked===true?[...current,event]:current.filter(value=>value!==event));}}/>{label}
        </label>
        {'error' in appearance&&<p id={'appearance-unavailable-'+event} className="pl-6 text-xs text-muted-foreground">{appearance.error}</p>}
      </div>)}
      <Button type="button" variant="outline" size="sm" className="justify-self-start" disabled={!updates.length}
        onClick={()=>{
          onApply(updates);
          setApplied('Appearance applied to '+rows.filter(row=>updates.some(update=>update.event===row.event)).map(row=>row.label).join(', ')+'.');
          setSelected([]);
        }}>Apply to selected drafts</Button>
      {applied&&<p className="text-xs text-muted-foreground" role="status">{applied}</p>}
    </div>
  </details>;
}
