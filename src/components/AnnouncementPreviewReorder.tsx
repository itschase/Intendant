import { useEffect, useLayoutEffect, useRef, useState, type PointerEvent as ReactPointerEvent, type ReactNode } from 'react';
import { IconArrowDown, IconArrowUp, IconGripVertical } from '@tabler/icons-react';
import type { ComponentsV2Block as Block } from '../../shared/types';
import { blockLabels } from '@/lib/studio-v2-builder';
import { Button } from '@/components/ui/button';

type Edge = 'before' | 'after';
export type WrapAnnouncementBlock = (path:readonly string[], block:Block, content:ReactNode)=>ReactNode;
type PreviewDrop = {path:readonly string[];edge:Edge};
const blockSelector='[data-announcement-preview-block]';
const pathKey=(path:readonly string[])=>JSON.stringify(path);
const sameGroup=(a:readonly string[],b:readonly string[])=>a.length===b.length&&a.slice(0,-1).every((id,i)=>id===b[i]);

function siblingList(blocks:Block[],path:readonly string[]):Block[]|undefined {
  if(path.length===1)return blocks;
  if(path.length!==2)return;
  const parent=blocks.find(block=>block.id===path[0]);
  if(parent?.type==='container')return parent.blocks;
}

function moveSibling(blocks:Block[],from:readonly string[],{path:to,edge}:PreviewDrop) {
  if(!sameGroup(from,to))return blocks;
  const items=siblingList(blocks,from);
  if(!items)return blocks;
  const source=items.findIndex(block=>block.id===from.at(-1));
  const target=items.findIndex(block=>block.id===to.at(-1));
  if(source<0||target<0||source===target)return blocks;
  const rawIndex=target+Number(edge==='after');
  const index=rawIndex-Number(source<rawIndex);
  if(index===source)return blocks;
  const next=items.slice(),[block]=next.splice(source,1);
  next.splice(index,0,block);
  return from.length===1?next:blocks.map(parent=>
    parent.id===from[0]&&parent.type==='container'?{...parent,blocks:next}:parent);
}

export function AnnouncementPreviewReorder({enabled,blocks,onChange,children}:{
  enabled:boolean;blocks:Block[];onChange:(blocks:Block[])=>void;children:(wrap?:WrapAnnouncementBlock)=>ReactNode;
}) {
  const scope=useRef<HTMLDivElement>(null);
  const gesture=useRef<AbortController|null>(null);
  const current=useRef({blocks,enabled});
  const suppressClick=useRef<string|null>(null);
  const [moving,setMoving]=useState<string>();
  const [drop,setDrop]=useState<PreviewDrop|null>(null);
  const [status,setStatus]=useState('');
  useEffect(()=>()=>gesture.current?.abort(),[]);
  useLayoutEffect(()=>{current.current={blocks,enabled};},[blocks,enabled]);

  function apply(from:readonly string[],destination:PreviewDrop) {
    const next=moveSibling(blocks,from,destination);
    if(next===blocks)return;
    const list=siblingList(next,from)??[];
    const index=list.findIndex(block=>block.id===from.at(-1));
    setStatus((list[index]?blockLabels[list[index].type]:'Block')+' moved to position '+(index+1)+' of '+list.length+'.');
    onChange(next);
  }

  function locate(doc:Document,x:number,y:number,source:readonly string[]):PreviewDrop|null {
    for(let hit=doc.elementFromPoint(x,y)?.closest<HTMLElement>(blockSelector);
        hit&&scope.current?.contains(hit);
        hit=hit.parentElement?.closest<HTMLElement>(blockSelector)) {
      const path=JSON.parse(hit.dataset.announcementPreviewBlock??'[]') as string[];
      if(!sameGroup(source,path))continue;
      const rect=hit.getBoundingClientRect();
      const candidate:PreviewDrop={path,edge:y<rect.top+rect.height/2?'before':'after'};
      return moveSibling(blocks,source,candidate)!==blocks?candidate:null;
    }
    return null;
  }

  function grab(event:ReactPointerEvent<HTMLButtonElement>,path:readonly string[]) {
    if(!event.isPrimary||event.button!==0)return;
    gesture.current?.abort();
    suppressClick.current=null;
    const handle=event.currentTarget,{ownerDocument:doc}=handle;
    const {pointerId,clientX,clientY}=event;
    const controller=new AbortController();
    gesture.current=controller;
    const options={capture:true,signal:controller.signal};
    let moved=false;
    const finish=()=>{
      controller.abort();gesture.current=null;setMoving(undefined);setDrop(null);
      if(moved)suppressClick.current=pathKey(path);
    };
    doc.addEventListener('pointermove',next=>{
      if(next.pointerId!==pointerId)return;
      if(!current.current.enabled||current.current.blocks!==blocks){finish();return;}
      if(!moved&&Math.hypot(next.clientX-clientX,next.clientY-clientY)<5)return;
      if(!moved){moved=true;setMoving(pathKey(path));setStatus('');}
      const candidate=locate(doc,next.clientX,next.clientY,path);
      setDrop(previous=>previous?.edge===candidate?.edge&&pathKey(previous?.path??[])===pathKey(candidate?.path??[])?previous:candidate);
    },options);
    doc.addEventListener('pointerup',next=>{
      if(next.pointerId!==pointerId)return;
      const destination=moved&&current.current.enabled&&current.current.blocks===blocks?locate(doc,next.clientX,next.clientY,path):null;
      finish();
      if(destination)apply(path,destination);
    },options);
    doc.addEventListener('pointercancel',next=>{if(next.pointerId===pointerId)finish();},options);
    doc.addEventListener('keydown',next=>{if(next.key==='Escape')finish();},options);
    // Window blur cancels an interrupted drag. Do not capture ordinary field blur when the grip gains focus.
    doc.defaultView?.addEventListener('blur',finish,{signal:controller.signal});
    handle.setPointerCapture?.(pointerId);
  }

  const wrap:WrapAnnouncementBlock=(path,block,content)=>{
    const list=siblingList(blocks,path)??[];
    if(list.length<2)return content;
    const index=list.findIndex(item=>item.id===block.id);
    if(index<0)return content;
    const key=pathKey(path),label=blockLabels[block.type].toLowerCase()+' '+(index+1);
    const edge=drop&&pathKey(drop.path)===key?drop.edge:undefined;
    function step(direction:-1|1,element:HTMLElement) {
      const neighbor=list[index+direction];
      if(!neighbor)return;
      element.closest(blockSelector)?.querySelector<HTMLElement>('[data-announcement-preview-grip]')?.focus({preventScroll:true});
      apply(path,{path:[...path.slice(0,-1),neighbor.id],edge:direction<0?'before':'after'});
    }
    return <div data-announcement-preview-block={key} data-moving={moving===key||undefined} data-drop-edge={edge}
      className="relative min-w-0 rounded-md border border-zinc-700/70 px-1.5 pb-1.5 data-[moving=true]:opacity-55">
      {edge&&<span className={'pointer-events-none absolute inset-x-0 z-20 h-0.5 bg-zinc-100 '+(edge==='before'?'-top-0.5':'-bottom-0.5')} aria-hidden="true"/>}
      <div className="flex justify-end gap-0.5">
        <Button variant="ghost" size="icon-sm" type="button" data-announcement-preview-grip
          className="touch-none cursor-grab text-zinc-300 hover:bg-zinc-800 hover:text-white active:cursor-grabbing"
          title={'Drag '+label+' or use arrow keys'} aria-label={'Reorder '+label} aria-keyshortcuts="ArrowUp ArrowDown"
          onPointerDown={event=>grab(event,path)}
          onClick={event=>{
            if(event.detail!==0&&suppressClick.current===key){suppressClick.current=null;return;}
            setStatus('Use the Up and Down arrow keys to move '+label+'.');
          }}
          onKeyDown={event=>{
            if(event.key!=='ArrowUp'&&event.key!=='ArrowDown')return;
            event.preventDefault();step(event.key==='ArrowUp'?-1:1,event.currentTarget);
          }}><IconGripVertical/></Button>
        <Button type="button" variant="ghost" size="icon-sm" className="text-zinc-300 hover:bg-zinc-800 hover:text-white"
          title={'Move '+label+' up in preview'} aria-label={'Move '+label+' up in preview'} disabled={index===0}
          onClick={event=>step(-1,event.currentTarget)}><IconArrowUp/></Button>
        <Button type="button" variant="ghost" size="icon-sm" className="text-zinc-300 hover:bg-zinc-800 hover:text-white"
          title={'Move '+label+' down in preview'} aria-label={'Move '+label+' down in preview'} disabled={index===list.length-1}
          onClick={event=>step(1,event.currentTarget)}><IconArrowDown/></Button>
      </div>
      {content}
    </div>;
  };

  return <div ref={scope} className="min-w-0">
    {enabled&&<p className="mb-2 text-xs text-muted-foreground">Drag a grip or use the arrows to reorder blocks within the same group.</p>}
    {enabled&&<span className="sr-only" role="status">{status}</span>}
    {children(enabled?wrap:undefined)}
  </div>;
}
