import type { ComponentProps } from 'react';
import { Slider as SliderPrimitive } from 'radix-ui';
import { cn } from 'cn';

type Props=ComponentProps<typeof SliderPrimitive.Root>&{label:string;valueText?:string};
export function Slider({className,label,valueText,defaultValue,value,min=0,max=100,...props}:Props) {
  const handles=value??defaultValue??[min];
  return <SliderPrimitive.Root data-slot="slider" className={cn(
    'relative flex h-8 w-full touch-none select-none items-center data-disabled:opacity-50',
    className)} value={value} defaultValue={defaultValue} min={min} max={max} {...props}>
    <SliderPrimitive.Track data-slot="slider-track" className="relative h-1.5 w-full grow overflow-hidden rounded-full bg-muted">
      <SliderPrimitive.Range data-slot="slider-range" className="absolute h-full bg-primary"/>
    </SliderPrimitive.Track>
    {handles.map((_,i)=><SliderPrimitive.Thumb key={i} data-slot="slider-thumb"
      aria-label={handles.length>1?label+' '+(i+1):label} aria-valuetext={handles.length===1?valueText:undefined}
      className="block size-4 shrink-0 rounded-full border border-primary bg-background shadow-sm outline-none transition-shadow hover:ring-4 hover:ring-ring/25 focus-visible:ring-4 focus-visible:ring-ring/45 disabled:pointer-events-none"/>)}
  </SliderPrimitive.Root>;
}
