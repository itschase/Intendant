import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';

const looks=[
  {name:'Clean white',title:'#FFFFFF',subtitle:'#E2E8F0'},
  {name:'Warm gold',title:'#FFF5DB',subtitle:'#FBBF60'},
  {name:'Ice blue',title:'#F1F9FF',subtitle:'#83C9FF'},
  {name:'Rose highlight',title:'#FFF4F6',subtitle:'#FDA4AF'},
] as const;

function TextColor({label,value,onChange}:{label:string;value:string;onChange(value:string):void}){
  return <div className="grid min-w-0 gap-1.5">
    <span className="text-sm font-medium">{label}</span>
    <div className="flex min-w-0 items-center gap-2">
      <input type="color" value={value} aria-label={label} onChange={e=>onChange(e.target.value)}
        className="h-8 w-10 shrink-0 cursor-pointer rounded-md border border-input bg-transparent p-0.5"/>
      <Input key={value} aria-label={label+' hex'} className="h-8 min-w-0 font-mono uppercase"
        defaultValue={value} maxLength={7} spellCheck={false}
        onKeyDown={e=>{if(e.key==='Enter'){e.preventDefault();e.currentTarget.blur();}}}
        onBlur={e=>{
          const raw=e.currentTarget.value.trim();
          if(/^#?[a-f0-9]{6}$/i.test(raw))onChange((raw.startsWith('#')?raw:'#'+raw).toUpperCase());
          else e.currentTarget.value=value;
        }}/>
    </div>
  </div>;
}

export function BannerTextColors({title,subtitle,foreground,onChange}:{
  title?:string;subtitle?:string;foreground:string;
  onChange(colors:{titleColor?:string;subtitleColor?:string}):void;
}){
  return <section className="grid min-w-0 gap-3 rounded-md border border-border p-3" aria-label="Text colors">
    <div className="flex flex-wrap items-center justify-between gap-2">
      <h3 className="text-sm font-medium">Text colors</h3>
      <Button type="button" size="sm" variant="ghost" disabled={!title&&!subtitle}
        onClick={()=>onChange({titleColor:undefined,subtitleColor:undefined})}>Use default text color</Button>
    </div>
    <div className="grid min-w-0 gap-3 sm:grid-cols-2">
      <TextColor label="Title color" value={title??foreground} onChange={titleColor=>onChange({titleColor})}/>
      <TextColor label="Subtitle color" value={subtitle??foreground} onChange={subtitleColor=>onChange({subtitleColor})}/>
    </div>
    <div className="flex flex-wrap gap-1.5" aria-label="Text color presets">
      {looks.map(({name,title:main,subtitle:second})=><Button key={name} type="button" variant="outline" size="sm"
        aria-pressed={(title??foreground).toUpperCase()===main&&(subtitle??foreground).toUpperCase()===second}
        onClick={()=>onChange({titleColor:main,subtitleColor:second})}>
        <span aria-hidden="true" className="flex items-center -space-x-1">
          <span className="size-3 rounded-full border border-black/25" style={{backgroundColor:main}}/>
          <span className="size-3 rounded-full border border-black/25" style={{backgroundColor:second}}/>
        </span>{name}
      </Button>)}
    </div>
  </section>;
}
