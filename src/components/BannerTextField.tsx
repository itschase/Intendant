import { useRef } from 'react';
import { Textarea } from '@/components/ui/textarea';
import { BannerVariablePicker } from './BannerDesignControls';

import { insertBannerVariable } from '../../shared/banner-text-insert';

export function BannerTextField({label,value,onChange,limit=120}:{label:string;value:string;onChange(value:string):void;limit?:number}){
  const input=useRef<HTMLTextAreaElement>(null);
  const restore=useRef<{value:string;caret:number}|null>(null);
  const selection=useRef<{value:string;start:number;end:number}|null>(null);
  const remember=()=>{
    const el=input.current;
    if(el)selection.current={value:el.value,start:el.selectionStart??el.value.length,end:el.selectionEnd??el.value.length};
  };
  return <div className="grid min-w-0 gap-2">
    <label className="grid gap-1.5 text-sm font-medium">{label}
      <Textarea ref={input} rows={1} className="min-h-9 resize-y" maxLength={limit} value={value} onChange={e=>{remember();onChange(e.target.value);}} onFocus={remember}
        onSelect={remember} onKeyUp={remember} onPointerUp={remember} onBlur={remember}/>
    </label>
    <BannerVariablePicker label={'Insert a variable into '+label.toLowerCase()} onCloseAutoFocus={event=>{
      const pending=restore.current;
      if(!pending)return;
      event.preventDefault();
      restore.current=null;
      requestAnimationFrame(()=>{
        const field=input.current;
        if(field?.value===pending.value){field.focus();field.setSelectionRange(pending.caret,pending.caret);}
      });
    }} onInsert={token=>{
      const range=selection.current?.value===value?selection.current:{start:value.length,end:value.length};
      const result=insertBannerVariable(value,token,range.start,range.end,limit);
      if(!result)return;
      selection.current={value:result.value,start:result.caret,end:result.caret};
      restore.current=result;
      onChange(result.value);
    }}/>
  </div>;
}
