import { StudioSelect } from '@/components/ui/studio-select';
import { Button } from '@/components/ui/button';
import type { AnnouncementRolePickerTarget } from '../../shared/announcement-role-picker';
import type { DiscordChannelChoice } from './DiscordChannelPicker';

export type AnnouncementRolePickerLinks = {
  status:'idle'|'loading'|'ready'|'error';
  targets:readonly AnnouncementRolePickerTarget[];
  load:()=>void;
};

export function AnnouncementRolePickerLink({links,channels,selectedId,select,hasPriorLink}:{
  links:AnnouncementRolePickerLinks;
  channels:readonly DiscordChannelChoice[];
  selectedId:string;
  select:(target:AnnouncementRolePickerTarget)=>void;
  hasPriorLink:boolean;
}) {
  if(links.status==='idle'||links.status==='loading'||links.status==='error')return <div className="space-y-2 sm:col-span-2">
    {links.status==='loading'?<p role="status" className="text-xs text-muted-foreground">Loading role pickers…</p>:
      <Button type="button" variant="outline" size="sm" onClick={links.load}>{links.status==='error'?'Retry loading role pickers':'Load published role pickers'}</Button>}
    {links.status==='error'&&<p role="status" className="text-xs text-muted-foreground">Could not load published role pickers.</p>}
  </div>;
  const candidates=links.targets.flatMap(target=>{
    const channel=channels.find(item=>item.id===target.channelId);
    if(!channel)return [];
    const name=target.title+' · '+(target.kind==='colors'?'Color roles':'Role panel')+' · #'+channel.name;
    return [{target,value:target.messageId,label:name}];
  });
  return <div className="min-w-0 space-y-2 sm:col-span-2">
    {candidates.length>0?<StudioSelect label="Published role picker" value={candidates.some(item=>item.value===selectedId)?selectedId:''}
      options={candidates} placeholder="Choose a role picker" onChange={id=>{const target=candidates.find(item=>item.value===id)?.target;if(target)select(target);}}/>:
      <p role="status" className="text-xs text-muted-foreground">No published role pickers in the available channels.</p>}
    <p className="text-xs text-muted-foreground">{hasPriorLink&&!candidates.some(item=>item.value===selectedId)
      ?'The current link stays until you select a role picker.'
      :'Opens the published Discord message. Members still need access to its channel.'}</p>
    <Button type="button" size="sm" variant="ghost" onClick={links.load}>Refresh role pickers</Button>
  </div>;
}
