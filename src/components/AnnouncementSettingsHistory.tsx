import { useEffect, useRef, useState } from 'react';
import type { AnnouncementArtworkSettings } from '../../shared/announcement-artwork';
import type { BannerEvent } from '../../shared/announcement-design';
import type { AnnouncementMessage } from '../../shared/announcement-message';
import { Button } from './ui/button';
import { Dialog, DialogClose, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle, DialogTrigger } from './ui/dialog';

type Version = { version:number; recorded_at:number; enabled:number; channel_id:string };
export type SavedAnnouncementVersion = { enabled:boolean;waitForScreening:boolean;dmEnabled:boolean;channelId:string;
  message:AnnouncementMessage;artwork:AnnouncementArtworkSettings|null;disabledArtwork:AnnouncementArtworkSettings|null };

const date = new Intl.DateTimeFormat(undefined, { dateStyle:'medium',timeStyle:'short' });

export function AnnouncementSettingsHistory({path,kind,event,channels,disabled,dirty,onRestore,onAccessDenied}:{
  path:string;kind:BannerEvent;event:string;channels?:readonly {id:string;name:string}[];disabled:boolean;dirty:boolean;
  onRestore:(snapshot:SavedAnnouncementVersion)=>void;onAccessDenied:(status:401|403)=>void;
}) {
  const [open,setOpen]=useState(false),[busy,setBusy]=useState(false),[error,setError]=useState('');
  const [rows,setRows]=useState<Version[]|null>(null);
  const active=useRef<AbortController|null>(null);
  useEffect(()=>()=>active.current?.abort(),[]);

  function close() { active.current?.abort();active.current=null;setOpen(false);setBusy(false); }
  async function load(version?:number) {
    active.current?.abort();
    const request=new AbortController();
    active.current=request;
    setBusy(true);setError('');
    try {
      const reply=await fetch(path+'?settingsHistory='+kind+(version===undefined?'':'&version='+version),{
        credentials:'same-origin',signal:request.signal,
      });
      if(request.signal.aborted)return;
      if(reply.status===401||reply.status===403){onAccessDenied(reply.status);return;}
      if(!reply.ok) {
        const failure=await reply.json().catch(()=>null) as {code?:string}|null;
        throw new Error(failure?.code==='SETTINGS_HISTORY_UNAVAILABLE'?'Version history is not available yet.'
          :reply.status===404?'This version is no longer available.':'Could not load saved versions.');
      }
      const data=await reply.json() as {versions?:Version[];settings?:SavedAnnouncementVersion};
      if(request.signal.aborted)return;
      if(version!==undefined&&data.settings) {onRestore(data.settings);close();}
      else if(Array.isArray(data.versions))setRows(data.versions);
      else throw new Error('Could not load saved versions.');
    }catch(e){if(!request.signal.aborted)setError(e instanceof Error ? e.message : 'Could not load saved versions.');}
    finally{if(active.current===request){active.current=null;setBusy(false);}}
  }

  return <Dialog open={open} onOpenChange={next=>{if(next){setOpen(true);setRows(null);void load();}else close();}}>
    <DialogTrigger asChild><Button type="button" size="sm" variant="outline" disabled={disabled}>Version history</Button></DialogTrigger>
    <DialogContent className="max-h-[min(40rem,calc(100dvh-2rem))] grid-rows-[auto_minmax(0,1fr)_auto] gap-4 sm:max-w-lg">
      <DialogHeader className="pr-8">
        <DialogTitle>{event} version history</DialogTitle>
        <DialogDescription>Up to 10 saves since history was enabled. Loading a version {dirty?'replaces this event’s unsaved edits':'opens it in this event’s draft'}. Nothing is published.</DialogDescription>
      </DialogHeader>
      <div aria-busy={busy} className="min-h-0 overflow-y-auto">
        {error&&<p role="alert" className="mb-2 text-destructive">{error}</p>}
        {rows===null&&!error&&<p role="status" className="text-muted-foreground">Loading saved versions…</p>}
        {rows===null&&error&&<Button type="button" variant="outline" onClick={()=>void load()}>Retry</Button>}
        {rows?.length===0&&<p className="text-muted-foreground">No versions yet. Your next save will appear here.</p>}
        {!!rows?.length&&<ol className="divide-y rounded-md border">
          {rows.map(row=>{
            const channel=channels?.find(item=>item.id===row.channel_id);
            return <li key={row.version} className="flex min-w-0 flex-wrap items-center justify-between gap-2 p-3">
              <div className="min-w-0">
                <p className="font-medium">{date.format(row.recorded_at)}</p>
                <p className="break-words text-xs text-muted-foreground">{row.enabled?'Enabled':'Disabled'} · {channel?'#'+channel.name:'Channel '+row.channel_id}</p>
              </div>
              <Button size="sm" type="button" variant="outline" disabled={busy||disabled}
                aria-label={'Load version '+row.version+' into draft'} onClick={()=>void load(row.version)}>Load into draft</Button>
            </li>;
          })}
        </ol>}
      </div>
      <DialogFooter><DialogClose asChild><Button type="button" variant="outline">Done</Button></DialogClose></DialogFooter>
    </DialogContent>
  </Dialog>;
}
