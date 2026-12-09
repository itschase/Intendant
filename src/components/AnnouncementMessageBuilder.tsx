import { createContext, useContext, useId, useLayoutEffect, useRef, useState, type ReactNode } from 'react';
import { IconArrowDown, IconArrowUp, IconCopy, IconPlus, IconTrash, IconArrowBackUp, IconArrowForwardUp } from '@tabler/icons-react';
import { bannerMessageVariables } from '../../shared/announcement-design';
import { announcementImageToken, previewAnnouncementMessage, validateAnnouncementMessage, type AnnouncementMessage } from '../../shared/announcement-message';
import { DISCORD_LIMITS } from '../../shared/embed-validation';
import type { ClassicEmbedSpec, ComponentsV2Block, EmbedLinkButtonSpec, GuildMediaAsset } from '../../shared/types';
import { EmbedPreview, type EmbedPreviewEditTarget } from './EmbedPreview';
import { AnnouncementRolePickerLink,type AnnouncementRolePickerLinks } from './AnnouncementRolePickerLink';
import { announcementDiscordMessageTarget,announcementDiscordMessageUrl,type AnnouncementRolePickerTarget } from '../../shared/announcement-role-picker';
import { AnnouncementPreviewReorder, type WrapAnnouncementBlock } from './AnnouncementPreviewReorder';
import { DiscordChannelPicker, type DiscordChannelChoice } from './DiscordChannelPicker';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from '@/components/ui/dropdown-menu';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Switch } from '@/components/ui/switch';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { Textarea } from '@/components/ui/textarea';

type MessageHistory = { current:AnnouncementMessage; past:AnnouncementMessage[]; future:AnnouncementMessage[] };
const messageHistoryLimit=40;

type Props = {
  value: AnnouncementMessage;
  onChange: (value: AnnouncementMessage) => void;
  variables: Record<string,string>;
  hasArtwork: boolean;
  mediaAssets?: GuildMediaAsset[];
  bannerPreviewUrl?: string;
  guildId?: string;
  linkChannels?: readonly DiscordChannelChoice[];
  rolePickerLinks?: AnnouncementRolePickerLinks;
};
const ServerChannelLinks = createContext<{guildId?:string; choices:readonly DiscordChannelChoice[]; rolePickerLinks?:AnnouncementRolePickerLinks}>({choices:[]});
const modes: Record<AnnouncementMessage['mode'],string> = { plain:'Plain text', classic:'Classic embed', components_v2:'Components V2' };
const blocks: Record<ComponentsV2Block['type'],string> = {
  text_display:'Text display', section:'Section', separator:'Separator', media_gallery:'Media gallery', action_row:'Button row', container:'Container',
};
const copyId = () => crypto.randomUUID();
const newEmbed = (): ClassicEmbedSpec => ({ id:copyId(), fields:[], title:'', description:'', timestampMode:'none' });
const newButton = (): EmbedLinkButtonSpec => ({ id:copyId(), label:'', url:'' });
const newMedia = () => ({ id:copyId(), url:'', description:'', spoiler:false });
function newBlock(type: ComponentsV2Block['type']): ComponentsV2Block {
  const id=copyId();
  switch(type) {
    case 'text_display': return {id,type,content:''};
    case 'section': return {id,type,texts:[''],accessory:{type:'thumbnail',url:''}};
    case 'separator': return {id,type,divider:true,spacing:1};
    case 'media_gallery': return {id,type,items:[newMedia()]};
    case 'action_row': return {id,type,buttons:[newButton()]};
    case 'container': return {id,type,blocks:[newBlock('text_display')]};
  }
}
function updateAt<T>(list: T[], i: number, next: T) {
  return list.map((item,j)=>j===i ? next : item);
}
function duplicate<T>(value:T):T {
  if(Array.isArray(value)) return value.map(duplicate) as unknown as T;
  if(value && typeof value==='object') return Object.fromEntries(Object.entries(value).map(([k,v])=>[k,k==='id'?copyId():duplicate(v)])) as T;
  return value;
}

type TextControl = HTMLInputElement | HTMLTextAreaElement;
type TokenTarget = {
  element: TextControl;
  change: (value:string)=>void;
  title: string;
  max?: number;
  range: readonly [number,number];
};
function textRange(element:TextControl): readonly [number,number] {
  const start=element.selectionStart??element.value.length;
  return [start,element.selectionEnd??start];
}
function isUsableTarget(target:TokenTarget|null): target is TokenTarget {
  return Boolean(target?.element.isConnected && !target.element.matches(':disabled') &&
    !target.element.closest('[hidden], details:not([open])'));
}
const TokenFocus=createContext<(value:TokenTarget)=>void>(()=>undefined);
function TextField({name,value,change,max,multiline,placeholder,token=true}:{
  name:string;value?:string;change:(v:string)=>void;max?:number;multiline?:boolean;placeholder?:string;token?:boolean;
}) {
  const focus=useContext(TokenFocus);
  const id=useId();
  const latestChange=useRef(change);
  useLayoutEffect(()=>{latestChange.current=change;},[change]);
  function capture(e:React.SyntheticEvent<TextControl>) {
    if(!token)return;
    const element=e.currentTarget;
    // The event picker can keep this field as its target even when other parts
    // of the draft changed after it lost focus. Never keep a stale draft setter.
    focus({element,change:next=>latestChange.current(next),title:name,max,range:textRange(element)});
  }
  const properties={id,value:value??'',maxLength:max,placeholder,
    onChange:(e:React.ChangeEvent<TextControl>)=>{capture(e);change(e.currentTarget.value);},
    onFocus:capture,onBlur:capture,onSelect:capture,onPointerUp:capture,onKeyUp:capture,
    'data-announcement-variable-field':token?'':undefined,
    'data-announcement-editor-field':name,
  };
  return <div className="grid min-w-0 gap-1.5 text-sm font-medium"><label htmlFor={id}>{name}</label>
    {multiline?<Textarea {...properties} rows={3} className="min-h-20 resize-y font-normal"/>:<Input {...properties} className="font-normal"/>}
    {multiline&&max&&<span className="text-right text-xs font-normal tabular-nums text-muted-foreground">{(value??'').length} / {max}</span>}
  </div>;
}
function Toggle({name,checked,change}:{name:string;checked:boolean;change:(value:boolean)=>void}) {
  const id=useId();
  return <div className="flex min-w-0 items-center gap-2 text-sm"><Switch id={id} checked={checked} onCheckedChange={change}/><label htmlFor={id}>{name}</label></div>;
}
function Choice<T extends string>({name,value,change,options}:{name:string;value:T;change:(value:T)=>void;options:Record<T,string>}) {
  const id=useId();
  return <div className="grid min-w-0 gap-1.5 text-sm"><label htmlFor={id} className="font-medium">{name}</label>
    <Select value={value} onValueChange={v=>change(v as T)}><SelectTrigger id={id} data-announcement-editor-field={name} className="w-full"><SelectValue/></SelectTrigger>
      <SelectContent>{Object.entries(options).map(([k,label])=><SelectItem key={k} value={k}>{String(label)}</SelectItem>)}</SelectContent>
    </Select></div>;
}
function EditorList<T extends {id:string}>({title,itemLabel,items,change,children,max,add}:{
  title:string;itemLabel:string;items:T[];change:(list:T[])=>void;children:(item:T,change:(next:T)=>void,index:number)=>ReactNode;
  max:number; add?:()=>T;
}) {
  function move(index:number,by:number) {
    const next=items.slice(),to=index+by;
    if(to<0||to>=next.length)return;
    [next[index],next[to]]=[next[to],next[index]];
    change(next);
  }
  return <div className="grid min-w-0 gap-2">
    <div className="flex flex-wrap items-center justify-between gap-2"><h4 className="text-sm font-semibold">{title} <span className="ml-1 font-normal tabular-nums text-muted-foreground">{items.length} / {max}</span></h4>
      {add&&<Button type="button" variant="outline" size="sm" disabled={items.length>=max} onClick={()=>change([...items,add()])}><IconPlus/>Add {itemLabel.toLowerCase()}</Button>}
    </div>
    {items.map((item,index)=><fieldset key={item.id} data-announcement-editor-item={item.id} className="grid min-w-0 gap-3 rounded-lg border bg-background/40 p-3">
      <legend className="max-w-full px-1 text-sm font-medium">{itemLabel} {index+1}</legend>
      <div className="flex flex-wrap justify-end gap-1">
        <Button size="icon-sm" type="button" variant="ghost" disabled={!index} aria-label={`Move ${itemLabel.toLowerCase()} ${index+1} up`} onClick={()=>move(index,-1)}><IconArrowUp/></Button>
        <Button size="icon-sm" type="button" variant="ghost" disabled={index===items.length-1} aria-label={`Move ${itemLabel.toLowerCase()} ${index+1} down`} onClick={()=>move(index,1)}><IconArrowDown/></Button>
        <Button size="icon-sm" type="button" variant="ghost" disabled={items.length>=max} aria-label={`Duplicate ${itemLabel.toLowerCase()} ${index+1}`} onClick={()=>change([...items.slice(0,index+1),duplicate(item),...items.slice(index+1)])}><IconCopy/></Button>
        <Button size="icon-sm" type="button" variant="ghost" aria-label={`Remove ${itemLabel.toLowerCase()} ${index+1}`} onClick={()=>change(items.filter((_,i)=>i!==index))}><IconTrash/></Button>
      </div>
      {children(item,next=>change(updateAt(items,index,next)),index)}
    </fieldset>)}
  </div>;
}

const channelUrl = (guildId:string, channelId:string) => 'https://discord.com/channels/'+guildId+'/'+channelId;
function sameGuildChannelId(raw:string,guildId:string|undefined) {
  const match = /^https:\/\/discord\.com\/channels\/(\d{17,20})\/(\d{17,20})\/?$/i.exec(raw.trim());
  return guildId && match?.[1]===guildId ? match[2] : '';
}
function LinkFields({item,change}:{item:EmbedLinkButtonSpec;change:(next:EmbedLinkButtonSpec)=>void}) {
  const {guildId,choices,rolePickerLinks}=useContext(ServerChannelLinks);
  const known=sameGuildChannelId(item.url,guildId);
  const knownMessage=announcementDiscordMessageTarget(item.url,guildId);
  const selected=choices.find(choice=>choice.id===(known||knownMessage?.channelId));
  const managed=knownMessage&&rolePickerLinks?.targets.find(target=>target.channelId===knownMessage.channelId&&target.messageId===knownMessage.messageId);
  const [preferred,setPreferred]=useState<'channel'|'url'|'roles'>();
  const mode=preferred??(managed?'roles':guildId&&(!item.url||known)?'channel':'url');
  const switchTarget=(target:typeof mode)=>{
    setPreferred(target);
    if(target==='roles'&&rolePickerLinks?.status==='idle')rolePickerLinks.load();
  };
  const selectRolePicker=(target:AnnouncementRolePickerTarget)=>{
    if(!guildId)return;
    const label=item.label.trim()?item.label:(target.kind==='colors'?'Choose a color':'Choose roles');
    change({...item,label,url:announcementDiscordMessageUrl(guildId,target.channelId,target.messageId)});
  };
  const selectChannel=(id:string)=>{
    const channel=choices.find(choice=>choice.id===id);
    if(!guildId||!channel)return;
    const label=item.label.trim()?item.label:('#'+channel.name.replace(/^#/,'')).slice(0,80).replace(/[\uD800-\uDBFF]$/,'');
    change({...item,label,url:channelUrl(guildId,id)});
  };
  return <div className="grid min-w-0 gap-3 sm:grid-cols-2">
    <TextField name="Button label" value={item.label} max={80} change={label=>change({...item,label})}/>
    {guildId&&(rolePickerLinks?<Choice name="Button destination" value={mode}
      options={{channel:'Server channel',roles:'Role picker',url:'Custom URL'}} change={switchTarget}/>:
      <Choice name="Button destination" value={mode==='roles'?'url':mode} options={{channel:'Server channel',url:'Custom URL'}} change={switchTarget}/>)}
    {guildId&&mode==='channel'?<div className="min-w-0 space-y-1.5 sm:col-span-2">
      <DiscordChannelPicker label="Link to channel" value={known} choices={choices} onChange={selectChannel}
        placeholder={choices.length?'Choose a server channel':'Server channels unavailable'} unavailableLabel="Linked channel unavailable"/>
      {known&&choices.length>0&&!selected&&<p role="status" className="text-xs text-muted-foreground">This channel is no longer listed. Choose another channel to replace the link.</p>}
      {!known&&item.url&&<p className="text-xs text-muted-foreground">The current link stays until you choose a channel.</p>}
    </div>:guildId&&mode==='roles'&&rolePickerLinks?<AnnouncementRolePickerLink links={rolePickerLinks} channels={choices}
      selectedId={managed?.messageId??''} select={selectRolePicker} hasPriorLink={Boolean(item.url)}/>:
      <TextField name="Button link" value={item.url} placeholder="https://" change={url=>change({...item,url})}/>}
    {selected?.defaultMemberRestricted&&<p role="status" className="text-xs text-muted-foreground sm:col-span-2">Members with only @everyone can’t open #{selected.name}. Use a public channel if new members need this link.</p>}
  </div>;
}
function ClassicFields({item,change,hasArtwork}:{item:ClassicEmbedSpec;change:(next:ClassicEmbedSpec)=>void;hasArtwork:boolean}) {
  const patch=(p:Partial<ClassicEmbedSpec>)=>change({...item,...p});
  return <div className="grid min-w-0 gap-3">
    <div className="grid gap-3 sm:grid-cols-2">
      <TextField name="Embed title" value={item.title} max={256} change={title=>patch({title})}/>
      <TextField name="Title link" placeholder="https://" value={item.url} change={url=>patch({url})}/>
    </div>
    <TextField name="Embed description" value={item.description} change={description=>patch({description})} max={4096} multiline/>
    <details className="rounded-md border p-3"><summary className="cursor-pointer select-none text-sm font-medium">Author, images, accent, footer and timestamp</summary>
      <div className="mt-3 grid gap-3 sm:grid-cols-2">
        <TextField name="Author" value={item.authorName} change={authorName=>patch({authorName})} max={256}/>
        <TextField name="Author link" value={item.authorUrl} change={authorUrl=>patch({authorUrl})}/>
        <TextField name="Author icon URL" value={item.authorIconUrl} change={authorIconUrl=>patch({authorIconUrl})}/>
        <TextField name="Accent color (hex)" value={item.colorHex} change={colorHex=>patch({colorHex})} placeholder="#6B7280" max={7} token={false}/>
        <div className="grid min-w-0 gap-1.5"><TextField name="Image URL" value={item.imageUrl} change={imageUrl=>patch({imageUrl})}/>
          {hasArtwork&&<Button type="button" variant="outline" size="sm" className="justify-self-start" aria-pressed={item.imageUrl===announcementImageToken}
            onClick={()=>patch({imageUrl:item.imageUrl===announcementImageToken?'':announcementImageToken})}>Use generated banner in this embed</Button>}</div>
        <TextField name="Thumbnail URL" value={item.thumbnailUrl} change={thumbnailUrl=>patch({thumbnailUrl})}/>
        <TextField name="Footer" value={item.footerText} max={2048} change={footerText=>patch({footerText})}/>
        <TextField name="Footer icon URL" value={item.footerIconUrl} change={footerIconUrl=>patch({footerIconUrl})}/>
        <Choice name="Timestamp" options={{none:'None',now:'When sent',event:'When event occurred',custom:'Custom UTC date'}} value={item.timestampMode??'none'} change={timestampMode=>patch({timestampMode})}/>
        {item.timestampMode==='custom'&&<TextField name="Timestamp (ISO 8601)" value={item.customTimestamp} placeholder="2026-12-06T12:00:00Z" change={customTimestamp=>patch({customTimestamp})}/>}
      </div>
    </details>
    <EditorList title="Embed fields" itemLabel="Field" items={item.fields} change={fields=>patch({fields})} max={25}
      add={()=>({id:copyId(),name:'',value:'',inline:false})}>{(field,setField)=><>
      <TextField name="Field name" value={field.name} max={256} change={name=>setField({...field,name})}/>
      <TextField name="Field value" value={field.value} max={1024} multiline change={value=>setField({...field,value})}/>
      <Toggle name="Display inline" checked={field.inline} change={inline=>setField({...field,inline})}/>
      <Choice name="When a variable is missing" options={{default:'Use available text',hide_field:'Hide field',fallback:'Use fallback'}} value={field.missingBehavior??'default'}
        change={behavior=>setField({...field,missingBehavior:behavior==='default'?undefined:behavior})}/>
      {field.missingBehavior==='fallback'&&<TextField name="Fallback text" value={field.fallback} change={fallback=>setField({...field,fallback})}/>}
    </>}</EditorList>
  </div>;
}

function V2Editor({items,change,hasArtwork,nested=false}:{items:ComponentsV2Block[];change:(next:ComponentsV2Block[])=>void;hasArtwork:boolean;nested?:boolean;}) {
  return <div className="grid min-w-0 gap-3">
    <EditorList title={nested?'Container blocks':'Message blocks'} itemLabel="Block" items={items} change={change} max={40}>{(item,setItem)=><>
      <h5 className="text-sm font-semibold">{blocks[item.type]}</h5>
      {item.type==='text_display'&&<TextField name="Text display" value={item.content} max={4000} multiline change={content=>setItem({...item,content})}/>}
      {item.type==='separator'&&<div className="grid gap-3 sm:grid-cols-2">
        <Toggle name="Show divider" checked={item.divider} change={divider=>setItem({...item,divider})}/>
        <Choice name="Spacing" options={{small:'Small',large:'Large'}} value={item.spacing===1?'small':'large'} change={spacing=>setItem({...item,spacing:spacing==='small'?1:2})}/>
      </div>}
      {item.type==='media_gallery'&&<EditorList title="Gallery images" itemLabel="Image" items={item.items} change={values=>setItem({...item,items:values})} max={10} add={newMedia}>
        {(image,update)=><><TextField name="Image URL" value={image.url} placeholder="https://" change={url=>update({...image,url})}/>
          {hasArtwork&&<Button type="button" variant="outline" size="sm" className="justify-self-start" aria-pressed={image.url===announcementImageToken}
            onClick={()=>update({...image,url:image.url===announcementImageToken?'':announcementImageToken})}>Use generated banner in this gallery</Button>}
          <TextField name="Image description" value={image.description} max={1024} change={description=>update({...image,description})}/>
          <Toggle name="Hide as spoiler" checked={Boolean(image.spoiler)} change={spoiler=>update({...image,spoiler})}/></>}
      </EditorList>}
      {item.type==='action_row'&&<EditorList title="Row buttons" itemLabel="Button" items={item.buttons} change={buttons=>setItem({...item,buttons})} max={5} add={newButton}>{(btn,edit)=><LinkFields item={btn} change={edit}/>}</EditorList>}
      {item.type==='section'&&<div className="grid gap-3">
        {item.texts.map((value,i)=><div key={i} className="grid gap-1">
          <TextField name={`Section text ${i+1}`} multiline value={value} max={4000} change={text=>setItem({...item,texts:updateAt(item.texts,i,text)})}/>
          {item.texts.length>1&&<Button type="button" size="sm" variant="ghost" className="justify-self-end" onClick={()=>setItem({...item,texts:item.texts.filter((_,j)=>j!==i)})}>Remove text {i+1}</Button>}
        </div>)}
        {item.texts.length<3&&<Button type="button" size="sm" variant="outline" className="justify-self-start" onClick={()=>setItem({...item,texts:[...item.texts,'']})}><IconPlus/>Add section text</Button>}
        <Choice name="Section accessory" value={item.accessory?.type??'thumbnail'} options={{thumbnail:'Thumbnail',link_button:'Link button'}}
          change={type=>setItem({...item,accessory:type==='thumbnail'?{type,url:''}:{type,label:'',url:''}})}/>
        {item.accessory?.type==='link_button'?<LinkFields item={{id:item.id,...item.accessory}} change={btn=>setItem({...item,accessory:{type:'link_button',label:btn.label,url:btn.url}})}/>:
          <><TextField name="Thumbnail URL" value={item.accessory?.url} change={url=>setItem({...item,accessory:{type:'thumbnail',url,description:item.accessory?.type==='thumbnail'?item.accessory.description:undefined}})}/>
          <TextField name="Thumbnail description" value={item.accessory?.type==='thumbnail'?item.accessory.description:''} max={1024}
            change={description=>setItem({...item,accessory:{type:'thumbnail',url:item.accessory?.url??'',description}})}/></>}
      </div>}
      {item.type==='container'&&<div className="grid gap-3">
        <TextField name="Container accent (hex)" value={item.accentColorHex} placeholder="#6B7280" max={7} token={false} change={accentColorHex=>setItem({...item,accentColorHex})}/>
        <Toggle name="Hide container as spoiler" checked={Boolean(item.spoiler)} change={spoiler=>setItem({...item,spoiler})}/>
        <V2Editor items={item.blocks} change={next=>setItem({...item,blocks:next})} hasArtwork={hasArtwork} nested/>
      </div>}
    </>}</EditorList>
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button type="button" variant="outline" size="sm" disabled={items.length>=40} className="justify-self-start">
          <IconPlus/>{nested?'Add container block':'Add message block'}
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="start">
        {(Object.entries(blocks) as [ComponentsV2Block['type'],string][]).filter(([type])=>!nested||type!=='container').map(([type,label])=>
          <DropdownMenuItem key={type} onSelect={()=>change([...items,newBlock(type)])}>{label}</DropdownMenuItem>)}
      </DropdownMenuContent>
    </DropdownMenu>
  </div>;
}

function hasGeneratedBanner(items: ComponentsV2Block[]): boolean {
  return items.some(block=>block.type==='media_gallery' ? block.items.some(item=>item.url===announcementImageToken) :
    block.type==='container' && hasGeneratedBanner(block.blocks));
}

export function AnnouncementMessageBuilder({value,onChange,variables,hasArtwork,mediaAssets,bannerPreviewUrl,guildId,linkChannels,rolePickerLinks}:Props) {
  const focused=useRef<TokenTarget|null>(null);
  const [focusedName,setFocusedName]=useState('');
  const [previewWidth,setPreviewWidth]=useState<'desktop'|'mobile'>('desktop');
  const [editPreview,setEditPreview]=useState(false);
  const [token,setToken]=useState('');
  const [insertNotice,setInsertNotice]=useState('');
  const mainInput=useRef<HTMLDivElement>(null);
  const draft=value.draft;
  const [messageHistory,setMessageHistory]=useState<MessageHistory>();
  const currentHistory=messageHistory?.current===value?messageHistory:undefined;
  const lastTyping=useRef<{field:HTMLElement;time:number}|undefined>(undefined);
  function commit(next:AnnouncementMessage,allowTypingGroup=false) {
    const active=document.activeElement;
    const field=allowTypingGroup && (active instanceof HTMLInputElement || active instanceof HTMLTextAreaElement) &&
      active.hasAttribute('data-announcement-editor-field') && mainInput.current?.contains(active) ? active : null;
    const time=performance.now(),previous=lastTyping.current;
    const coalesce=field && previous?.field===field && time-previous.time<700 && Boolean(currentHistory?.past.length);
    lastTyping.current=field?{field,time}:undefined;
    const past=currentHistory?.past??[];
    setMessageHistory({current:next,past:coalesce?past:[...past,value].slice(-messageHistoryLimit),future:[]});
    onChange(next);
  }
  function moveHistory(direction:'undo'|'redo') {
    if(!currentHistory)return;
    const {past,future}=currentHistory;
    const next=direction==='undo'?past.at(-1):future.at(-1);
    if(!next)return;
    lastTyping.current=undefined;
    focused.current=null;setFocusedName('');setInsertNotice('');
    setMessageHistory({current:next,
      past:direction==='undo'?past.slice(0,-1):[...past,value],
      future:direction==='undo'?[...future,value]:future.slice(0,-1)});
    onChange(next);
  }
  const update=(patch:Partial<AnnouncementMessage['draft']>)=>commit({...value,draft:{...draft,...patch}},true);
  const validation=validateAnnouncementMessage(value,variables,hasArtwork);
  function changeMode(mode:AnnouncementMessage['mode']) {
    focused.current=null; setFocusedName(''); setInsertNotice('');
    if(mode==='components_v2'&&!draft.componentsV2.length&&draft.content.trim()){
      commit({mode,draft:{...draft,componentsV2:[{id:copyId(),type:'text_display',content:draft.content}]}});
    }else commit({mode,draft});
  }
  function editFromPreview({path,field}:EmbedPreviewEditTarget) {
    const root=mainInput.current;
    if(!root)return;
    const target=Array.from(root.querySelectorAll<HTMLElement>('[data-announcement-editor-field]')).find(element=>{
      if(element.dataset.announcementEditorField!==field||element.matches(':disabled'))return false;
      const actual:string[]=[];
      for(let cursor=element.parentElement;cursor&&cursor!==root;cursor=cursor.parentElement) {
        if(cursor.dataset.announcementEditorItem!==undefined)actual.unshift(cursor.dataset.announcementEditorItem);
      }
      return actual.length===path.length&&actual.every((id,index)=>id===path[index]);
    });
    if(!target)return;
    for(let cursor=target.parentElement;cursor&&cursor!==root;cursor=cursor.parentElement) {
      if(cursor instanceof HTMLDetailsElement)cursor.open=true;
    }
    lastTyping.current=undefined;
    target.focus({preventScroll:true});
    target.scrollIntoView?.({block:'nearest',inline:'nearest'});
  }
  function renderPreview(wrapAnnouncementBlock?:WrapAnnouncementBlock) {
    return <EmbedPreview messageMode={value.mode==='components_v2'?'components_v2':'classic'} validation={previewAnnouncementMessage(validation,bannerPreviewUrl)} senderName="Intendant"
      previewWidth={previewWidth} onPreviewWidthChange={setPreviewWidth} mediaAssets={mediaAssets} timestampLocale="en-US" socialComposer enableV2PreviewLinks={!editPreview}
      onEditField={editPreview?editFromPreview:undefined} wrapAnnouncementBlock={wrapAnnouncementBlock}/>;
  }
  function insert() {
    if(!token)return;
    if(focused.current&&!isUsableTarget(focused.current)){
      setInsertNotice('Select a visible message field first.');
      return;
    }
    if(!focused.current){
      const available=Array.from(mainInput.current?.querySelectorAll<TextControl>('[data-announcement-variable-field]')??[]);
      available.find(element=>!element.matches(':disabled')&&!element.closest('[hidden], details:not([open])'))?.focus({preventScroll:true});
    }
    const anchor=focused.current;
    if(!isUsableTarget(anchor)){setInsertNotice('Select a text field first.');return;}
    const {element,change,title,max,range}=anchor;
    const marker='{'+token+'}', current=element.value;
    // Select and button interactions move the browser's focus. Use the last
    // known selection of the actual editor rather than reading the picker.
    const [rawStart,rawEnd]=document.activeElement===element?textRange(element):range;
    const start=Math.min(rawStart,current.length),end=Math.min(rawEnd,current.length);
    const next=current.slice(0,start)+marker+current.slice(end);
    if(max&&next.length>max){setInsertNotice('There is not enough room in '+title.toLowerCase()+'.');return;}
    change(next);
    requestAnimationFrame(()=>{
      if(!isUsableTarget(anchor))return;
      element.focus({preventScroll:true});
      element.setSelectionRange(start+marker.length,start+marker.length);
      focused.current={...anchor,range:textRange(element)};
    });
    setInsertNotice('Inserted '+marker+' in '+title.toLowerCase()+'.');
  }
  return <ServerChannelLinks.Provider value={{guildId,choices:linkChannels??[],rolePickerLinks}}><TokenFocus.Provider value={target=>{
      if(focused.current?.element!==target.element){setFocusedName(target.title);setInsertNotice('');}
      focused.current=target;
    }}>
    <Tabs className="min-w-0 gap-4" value={value.mode} onValueChange={mode=>changeMode(mode as AnnouncementMessage['mode'])} aria-label="Announcement message builder">
      <div className="flex min-w-0 flex-wrap items-end justify-between gap-3">
        <div><h3 className="font-semibold">Message builder</h3><p className="text-sm text-muted-foreground">Write what Intendant posts for this event.</p></div>
          <TabsList className="w-full max-w-full sm:w-fit" aria-label="Message format">
            {(Object.entries(modes) as [AnnouncementMessage['mode'],string][]).map(([id,label])=><TabsTrigger className="px-1 text-xs sm:px-2 sm:text-sm" key={id} value={id}>{label}</TabsTrigger>)}
          </TabsList>
          <div className="flex gap-1" aria-label="Message edit history">
            <Button type="button" variant="ghost" size="icon-sm" title="Undo message edit" aria-label="Undo message edit" disabled={!currentHistory?.past.length} onClick={()=>moveHistory('undo')}><IconArrowBackUp/></Button>
            <Button type="button" variant="ghost" size="icon-sm" title="Redo message edit" aria-label="Redo message edit" disabled={!currentHistory?.future.length} onClick={()=>moveHistory('redo')}><IconArrowForwardUp/></Button>
          </div>
      </div>
      <TabsContent value={value.mode} className="grid min-w-0 gap-4 xl:grid-cols-[minmax(0,1.14fr)_minmax(0,1fr)]">
        <div className="grid min-w-0 content-start gap-4" ref={mainInput}>
          <div className="rounded-lg border bg-muted/25 p-3">
            <div className="flex flex-wrap items-end gap-2">
              <div className="min-w-0 basis-48 flex-1"><Choice name="Announcement variables" value={token||'pick'} change={value=>{setToken(value==='pick'?'':value);setInsertNotice('');}}
                options={{pick:'Choose a variable',...Object.fromEntries(bannerMessageVariables.map(([k,label])=>[k,label+' ({'+k+'})']))}}/></div>
              <Button type="button" size="sm" variant="outline" disabled={!token} onClick={insert}>Insert variable</Button>
            </div>
            <p className="mt-1.5 text-xs text-muted-foreground" aria-live="polite">{insertNotice||(focusedName?'Target: '+focusedName:'Select a message field to choose where the variable goes.')}</p>
          </div>
          {value.mode!=='components_v2'?<>
            <div><TextField name="Message text" value={draft.content} change={content=>update({content})} max={DISCORD_LIMITS.CONTENT_MAX} multiline placeholder="Write a message. Discord markdown is supported."/></div>
            {value.mode==='classic'&&<>
              <EditorList title="Classic embeds" itemLabel="Embed" items={draft.embeds} change={embeds=>update({embeds})} max={10} add={newEmbed}>{(embed,change)=><ClassicFields item={embed} change={change} hasArtwork={hasArtwork}/>}</EditorList>
              <EditorList title="Message link buttons" itemLabel="Button" items={draft.linkButtons} change={linkButtons=>update({linkButtons})} max={5} add={newButton}>{(btn,change)=><LinkFields item={btn} change={change}/>}</EditorList>
            </>}
          </>:<>
            {hasArtwork&&!hasGeneratedBanner(draft.componentsV2)&&<Button type="button" variant="outline" size="sm" className="justify-self-start"
              disabled={validation.stats.componentCount>DISCORD_LIMITS.V2_TOTAL_COMPONENTS_MAX-2}
              onClick={()=>update({componentsV2:[...draft.componentsV2,{id:copyId(),type:'media_gallery',items:[{id:copyId(),url:announcementImageToken}]}]})}>
              <IconPlus/>Add wide banner
            </Button>}
            <V2Editor items={draft.componentsV2} change={componentsV2=>update({componentsV2})} hasArtwork={hasArtwork}/>
          </>}
          {draft.attachments.length>0&&<div className="flex flex-wrap items-center justify-between gap-2 rounded-md border p-3 text-sm">
            <p>This older message has attached files. Remove them to keep editing this announcement. Its banner is separate.</p>
            <Button variant="outline" type="button" onClick={()=>update({attachments:[]})}>Remove legacy attachments</Button>
          </div>}
        </div>
        <div className="min-w-0 xl:sticky xl:top-4 xl:self-start">
          <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
            <p className="text-sm font-medium">Discord preview</p>
            <div className="flex flex-wrap gap-1" aria-label="Preview controls">
              <Button type="button" size="sm" variant="ghost" aria-pressed={previewWidth==='desktop'} onClick={()=>setPreviewWidth('desktop')}>Desktop</Button>
              <Button type="button" size="sm" variant="ghost" aria-pressed={previewWidth==='mobile'} onClick={()=>setPreviewWidth('mobile')}>Mobile</Button>
              <Button type="button" size="sm" variant={editPreview?'secondary':'outline'} aria-pressed={editPreview} onClick={()=>setEditPreview(v=>!v)}>Edit from preview</Button>
            </div>
          </div>
          {editPreview&&<p className="mb-2 text-xs text-muted-foreground">Select text, an image, or a button to jump to its settings. Turn off editing to try links.</p>}
          <AnnouncementPreviewReorder enabled={editPreview&&value.mode==='components_v2'&&draft.componentsV2.length>0} blocks={draft.componentsV2}
            onChange={componentsV2=>commit({...value,draft:{...draft,componentsV2}})}>{renderPreview}</AnnouncementPreviewReorder>
          {hasArtwork&&<p className="mt-2 text-xs text-muted-foreground">Use the banner editor to render the exact artwork. Custom image positions appear here after rendering.</p>}
          <p className="mt-1 text-xs text-muted-foreground">Preview uses sample values. Member, role and everyone mentions never notify.</p>
        </div>
      </TabsContent>
    </Tabs>
  </TokenFocus.Provider></ServerChannelLinks.Provider>;
}
