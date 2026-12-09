import { useMemo, useState } from 'react';
import type { AnnouncementArtworkSettings } from '../../shared/announcement-artwork';
import type { AnnouncementMessage } from '../../shared/announcement-message';
import { Button } from './ui/button';
import { Dialog, DialogClose, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle, DialogTrigger } from './ui/dialog';

export type AnnouncementDraftSnapshot = {
  enabled: boolean; channelId: string; dmEnabled: boolean; waitForScreening?:boolean;
  message: AnnouncementMessage; artwork: boolean; design: AnnouncementArtworkSettings;
};

type Change = { path: string; saved: unknown; draft: unknown };
const labels: Record<string,string> = {
  content: 'Message text', componentsV2: 'Components V2', embeds: 'Embeds',
  linkButtons: 'Link buttons', url: 'URL', imageUrl: 'Image URL', thumbnailUrl: 'Thumbnail URL',
  width: 'Width (px)', height: 'Height (px)', canvasRadius: 'Banner corner radius (px)',
};
const formatLabels: Record<string,string> = { plain:'Plain message', classic:'Classic embed', components_v2:'Components V2' };
const textLabel = (key:string) => labels[key] ?? key
  .replace(/[A-Z]/g, c=>' '+c.toLowerCase()).replace(/^./, c=>c.toUpperCase());
const record = (value:unknown):value is Record<string,unknown> =>
  value !== null && typeof value === 'object' && !Array.isArray(value);
const join = (parent:string, child:string) => parent ? parent + ' / ' + child : child;

function compare(saved:unknown, draft:unknown, path:string, out:Change[]) {
  if (Object.is(saved,draft)) return;
  if (Array.isArray(saved) || Array.isArray(draft)) {
    const previous = Array.isArray(saved) ? saved : [];
    const next = Array.isArray(draft) ? draft : [];
    for (let i=0;i<Math.max(previous.length,next.length);i++) {
      compare(previous[i],next[i],path ? path+' '+(i+1) : String(i+1),out);
    }
    return;
  }
  if ((record(saved) || saved === undefined) && (record(draft) || draft === undefined) && (record(saved) || record(draft))) {
    const previous = record(saved) ? saved : {};
    const next = record(draft) ? draft : {};
    for (const key of new Set([...Object.keys(previous), ...Object.keys(next)])) {
      if (key !== 'id') compare(previous[key],next[key],join(path,textLabel(key)),out);
    }
    return;
  }
  out.push({path,saved,draft});
}

function display(value:unknown) {
  if (value === undefined || value === null || value === '') return 'None';
  if (typeof value === 'boolean') return value ? 'On' : 'Off';
  return typeof value === 'string' || typeof value === 'number' ? String(value) : JSON.stringify(value);
}

export function AnnouncementDraftCompare({ event, saved, draft, channels, disabled, canRestore, onRestore }: {
  event:string; saved:AnnouncementDraftSnapshot; draft:AnnouncementDraftSnapshot;
  channels?:readonly { id:string; name:string }[]; disabled:boolean; canRestore:boolean; onRestore:()=>void;
}) {
  const [open,setOpen] = useState(false);
  const groups = useMemo(() => {
    if (!open) return [];
    const destination = (id:string) => {
      const channel = channels?.find(option=>option.id===id);
      return channel ? '#'+channel.name : id;
    };
    const delivery:Change[] = [], message:Change[] = [], banner:Change[] = [];
    compare(saved.enabled,draft.enabled,'Automatic announcement',delivery);
    if (saved.channelId!==draft.channelId) {
      delivery.push({path:'Destination',saved:destination(saved.channelId),draft:destination(draft.channelId)});
    }
    compare(saved.dmEnabled,draft.dmEnabled,'Direct message',delivery);
    compare(saved.waitForScreening,draft.waitForScreening,'Wait for membership screening',delivery);
    compare(formatLabels[saved.message.mode],formatLabels[draft.message.mode],'Format',message);
    compare(saved.message.draft,draft.message.draft,'',message);
    compare(saved.artwork,draft.artwork,'Attach generated banner',banner);
    compare(saved.design,draft.design,'',banner);
    return [{label:'Delivery',changes:delivery},{label:'Message',changes:message},{label:'Banner',changes:banner}]
      .filter(group=>group.changes.length>0);
  },[open,saved,draft,channels]);

  return <Dialog open={open} onOpenChange={setOpen}>
    <DialogTrigger asChild><Button type="button" size="sm" variant="outline" disabled={disabled}>Compare draft</Button></DialogTrigger>
    <DialogContent className="max-h-[min(42rem,calc(100dvh-2rem))] grid-rows-[auto_minmax(0,1fr)_auto] gap-4 sm:max-w-2xl">
      <DialogHeader className="pr-8">
        <DialogTitle>Compare {event} announcement</DialogTitle>
        <DialogDescription>Last saved settings and the current draft. Restoring replaces this draft only.</DialogDescription>
      </DialogHeader>
      <div role="region" aria-label="Changed settings" tabIndex={0} className="min-h-0 min-w-0 space-y-4 overflow-y-auto rounded-sm focus-visible:outline-2 focus-visible:outline-ring">
        {groups.length===0 && <p className="text-sm text-muted-foreground">No changed settings.</p>}
        {groups.map(group=><section key={group.label}>
          <h3 className="mb-1.5 font-medium">{group.label}</h3>
          <dl className="divide-y rounded-lg border">
            {group.changes.map((change,index)=><div key={index} className="min-w-0 space-y-2 p-2.5">
              <dt className="break-words font-medium">{change.path}</dt>
              <dd className="grid min-w-0 gap-2 grid-cols-2">
                {([['Last saved',change.saved],['Current draft',change.draft]] as const).map(([label,value])=><div key={label} className="min-w-0 rounded-md bg-muted/50 p-2">
                  <span className="block text-xs text-muted-foreground">{label}</span>
                  <span className="block whitespace-pre-wrap [overflow-wrap:anywhere]">{display(value)}</span>
                </div>)}
              </dd>
            </div>)}
          </dl>
        </section>)}
      </div>
      <DialogFooter>
        <DialogClose asChild><Button type="button" variant="outline">Keep editing</Button></DialogClose>
        {canRestore && <Button type="button" disabled={disabled} onClick={()=>{ onRestore(); setOpen(false); }}>Restore last saved</Button>}
      </DialogFooter>
    </DialogContent>
  </Dialog>;
}
