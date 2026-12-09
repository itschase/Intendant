import { useState } from 'react';
import { Button } from '@/components/ui/button';
import { StudioSelect } from '@/components/ui/studio-select';
import { Textarea } from '@/components/ui/textarea';
import { DiscordChannelPicker } from './DiscordChannelPicker';
import { emptyLayoutMappings, exportAnnouncementLayout, reviewAnnouncementLayout, type LayoutLink, type LayoutMedia } from '../../shared/announcement-layout';
import type { AnnouncementMessage } from '../../shared/announcement-message';

export function AnnouncementLayoutTransfer({guildId,value,channels,assets,variables,hasArtwork,disabled,onApply}:{
  guildId:string;value:AnnouncementMessage;channels:readonly LayoutLink[];assets:readonly LayoutMedia[];
  variables:Record<string,string>;hasArtwork:boolean;disabled?:boolean;onApply:(message:AnnouncementMessage)=>void;
}) {
  const [raw,setRaw]=useState('');
  const [reviewing,setReviewing]=useState(false);
  const [exported,setExported]=useState('');
  const [mappings,setMappings]=useState(emptyLayoutMappings);
  const [notice,setNotice]=useState('');
  const review=reviewing?reviewAnnouncementLayout(raw,guildId,channels,assets,mappings,variables,hasArtwork):undefined;
  return <details className="rounded-md border border-border p-3">
    <summary className="cursor-pointer text-sm font-medium">Import or export layout</summary>
    <div className="mt-3 grid min-w-0 gap-3">
      <p className="text-xs text-muted-foreground">Moves message text and blocks only. Banner design, delivery channel, and settings stay unchanged.</p>
      <Button type="button" variant="outline" size="sm" disabled={disabled} className="justify-self-start" onClick={()=>setExported(exportAnnouncementLayout(value,guildId,channels,assets))}>Show layout JSON</Button>
      {exported&&<label className="grid min-w-0 gap-1 text-sm">Copy layout JSON
        <Textarea rows={4} className="max-h-52 font-mono" value={exported} readOnly onFocus={event=>event.currentTarget.select()}/>
      </label>}
      <label className="grid min-w-0 gap-1 text-sm">Paste layout JSON
        <Textarea rows={4} className="max-h-52 font-mono" value={raw} maxLength={256001} disabled={disabled}
          onChange={event=>{setRaw(event.target.value);setReviewing(false);setMappings(emptyLayoutMappings);setNotice('');}}/>
      </label>
      <Button type="button" size="sm" variant="outline" className="justify-self-start" disabled={disabled||!raw.trim()} onClick={()=>setReviewing(true)}>Review import</Button>
      {review?.references.map(source=>source.type==='channel'
        ? <DiscordChannelPicker key={'channel:'+source.id} label={'Replace channel '+source.name} disabled={disabled} choices={channels}
            value={mappings.channels[source.id]??''} onChange={id=>setMappings(previous=>({...previous,channels:{...previous.channels,[source.id]:id}}))}/>
        : <StudioSelect key={'media:'+source.id} label={'Replace image '+source.name} disabled={disabled} value={mappings.media[source.id]??''}
            options={assets.map(asset=>({value:asset.id,label:asset.name}))} placeholder="Choose a server image"
            onChange={id=>setMappings(previous=>({...previous,media:{...previous.media,[source.id]:id}}))}/>)}
      {review?.hasLegacyAttachments&&<label className="flex items-start gap-2 text-sm">
        <input type="checkbox" checked={mappings.dropLegacyAttachments} disabled={disabled} onChange={event=>{
          const checked=event.target.checked;setMappings(previous=>({...previous,dropLegacyAttachments:checked}));
        }}/> Remove legacy attachments from the imported draft
      </label>}
      {review?.issue&&<p role="status" className="text-xs text-muted-foreground">{review.issue}</p>}
      {review?.draft&&<div className="grid gap-1.5 rounded-md border p-3 text-sm">
        <p>{review.draft.mode==='components_v2'?'Components V2':review.draft.mode==='classic'?'Classic embed':'Plain message'}</p>
        <p className="text-xs text-muted-foreground">{review.draft.mode==='components_v2'?review.draft.draft.componentsV2.length+' top-level blocks':review.draft.mode==='classic'?review.draft.draft.embeds.length+' embeds · '+review.draft.draft.linkButtons.length+' link buttons':'Text and banner placement'}</p>
        {review.draft.draft.content&&<p className="line-clamp-3 whitespace-pre-wrap break-words text-xs">{review.draft.draft.content}</p>}
        <p className="text-xs text-muted-foreground">Applying replaces the message draft in this tab. Nothing will be saved or sent.</p>
        <Button size="sm" type="button" className="justify-self-start" disabled={disabled} onClick={()=>{
          if(!review.draft)return;
          onApply(review.draft);setNotice('Layout applied to the message draft. Nothing was sent.');setReviewing(false);setRaw('');setMappings(emptyLayoutMappings);
        }}>Apply to message draft</Button>
      </div>}
      {notice&&<p role="status" className="text-xs text-muted-foreground">{notice}</p>}
    </div>
  </details>;
}
