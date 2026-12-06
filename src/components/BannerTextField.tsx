import { useRef } from 'react';
import { Input } from '@/components/ui/input';
import { BannerVariablePicker } from './BannerDesignControls';

import { insertBannerVariable } from '../../shared/banner-text-insert';

export function BannerTextField({label,value,onChange,limit=120}:{label:string;value:string;onChange(value:string):void;limit?:number}){
  const input=useRef<HTMLInputElement>(null);
  const selection=useRef<{start:number;end:number}|null>(null);
  const remember=()=>{
    const el=input.current;
    if(el)selection.current={start:el.selectionStart??el.value.length,end:el.selectionEnd??el.value.length};
  };
  return <div className="grid min-w-0 gap-2">
    <label className="grid gap-1.5 text-sm font-medium">{label}
      <Input ref={input} maxLength={limit} value={value} onChange={e=>{remember();onChange(e.target.value);}} onFocus={remember}
        onSelect={remember} onKeyUp={remember} onPointerUp={remember} onBlur={remember}/>
    </label>
    <BannerVariablePicker label={'Insert a variable into '+label.toLowerCase()} onInsert={token=>{
      const range=selection.current??{start:value.length,end:value.length};
      const result=insertBannerVariable(value,token,range.start,range.end,limit);
      if(!result)return;
      selection.current={start:result.caret,end:result.caret};
      onChange(result.value);
      requestAnimationFrame(()=>{input.current?.focus();input.current?.setSelectionRange(result.caret,result.caret);});
    }}/>
  </div>;
}
