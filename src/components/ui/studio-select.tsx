import { useId } from 'react';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';

export type StudioOption = {value: string; label: string; disabled?: boolean};
export function StudioSelect({label,value,options,onChange,placeholder='Choose an option',disabled,className,onCloseAutoFocus}:{
  label:string;value:string;options:readonly StudioOption[] | Record<string,string>;onChange(value:string):void;placeholder?:string;disabled?:boolean;className?:string;onCloseAutoFocus?(event:Event):void;
}) {
  const id=useId();
  const items:readonly StudioOption[]=Array.isArray(options)?options:Object.entries(options).map(([value,label])=>({value,label}));
  // Radix reserves the empty string for its placeholder. Map intentional empty choices.
  const empty='__intendant_none__';
  return <div className={'grid min-w-0 gap-1.5 '+(className??'')}>
    <label htmlFor={id} className="text-sm font-medium">{label}</label>
    <Select disabled={disabled} value={value|| (items.some(o=>o.value==='')?empty:'')} onValueChange={next=>onChange(next===empty?'':next)}>
      <SelectTrigger id={id} className="h-9 w-full" aria-label={label}><SelectValue placeholder={placeholder}/></SelectTrigger>
      <SelectContent position="popper" align="start" onCloseAutoFocus={onCloseAutoFocus} className="bg-popover data-[side=bottom]:translate-y-1">
        {items.map(o=><SelectItem key={o.value} value={o.value||empty} disabled={o.disabled}>{o.label}</SelectItem>)}
      </SelectContent>
    </Select>
  </div>;
}
