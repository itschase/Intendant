import { useId, useRef, useState } from 'react';
import { bannerVariableChoices, bannerMessageVariables, photoDefaults,
  bannerFontGroups, bannerFontLabels, bannerFontNativeWeight, bannerTextSizeMax, photoAdjustments, photoAdjustmentBounds, photoShadowDefaults, photoShadowBounds,
  type BannerFont, type BannerPhotoAdjustments, type BannerTypography, type PhotoStyle } from '../../shared/announcement-design';
import { canvasFrameDefaults, canvasFrameWidthMax, type AnnouncementArtworkSettings } from '../../shared/announcement-artwork';
import type { GuildMediaAsset } from '../../shared/types';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Select, SelectContent, SelectGroup, SelectItem, SelectLabel, SelectTrigger, SelectValue } from '@/components/ui/select';
import { backgroundEnlargement, bannerFontFamily } from '@/lib/banner-preview';
import { StudioSelect } from '@/components/ui/studio-select';
import { Slider } from '@/components/ui/slider';
import { Switch } from '@/components/ui/switch';

const grid = 'grid gap-3 sm:grid-cols-2';
const label = 'grid min-w-0 gap-1.5 text-sm font-medium';
export function BannerNumber({name,value,min,max,onChange}:{name:string;value:number;min:number;max:number;onChange(n:number):void}){
  return <label className={label}>{name}<Input aria-label={name} type="number" min={min} max={max} value={value}
    onChange={e=>{if(Number.isFinite(e.target.valueAsNumber))onChange(Math.max(min,Math.min(max,Math.round(e.target.valueAsNumber))));}} /></label>;
}
export function BannerAdjustment({name,sliderLabel,value,min,max,unit,step=1,onChange}:{
  name:string;sliderLabel?:string;value:number;min:number;max:number;unit?:string;step?:number;onChange(value:number):void;
}){
  return <div className="grid min-w-0 grid-cols-[minmax(0,1fr)_3.75rem] items-center gap-x-2 gap-y-1">
    <div className="col-span-2 text-sm font-medium">{name}</div>
    <Slider label={sliderLabel??name} valueText={value+(unit?' '+unit:'')} value={[value]} min={min} max={max} step={step}
      onValueChange={([next])=>onChange(next)}/>
    <Input aria-label={name} type="number" min={min} max={max} step={step} className="h-8 px-1.5 text-center tabular-nums"
      value={value} onChange={e=>{if(Number.isFinite(e.target.valueAsNumber))onChange(Math.max(min,Math.min(max,Math.round(e.target.valueAsNumber))));}}/>
  </div>;
}
export function BannerColor({name,value,onChange}:{name:string;value:string;onChange(value:string):void}){
  const [draft,setDraft]=useState<string | null>(null);
  const text=draft??value.toUpperCase();
  const invalid=draft!==null&&!/^#[0-9a-f]{6}$/i.test(draft);
  return <div className={label}><span>{name}</span><div className="flex min-w-0 items-center gap-2">
    <input aria-label={name} type="color" className="size-9 shrink-0 rounded border border-input bg-background" value={value}
      onChange={e=>{setDraft(null);onChange(e.target.value);}} />
    <Input aria-label={name+' hex'} aria-invalid={invalid} className="min-w-0 font-mono" value={text} maxLength={7} spellCheck={false}
      onChange={e=>{const next=e.target.value;setDraft(next);if(/^#[0-9a-f]{6}$/i.test(next))onChange(next.toLowerCase());}}
      onBlur={()=>setDraft(null)} />
  </div>{invalid&&<span className="text-xs text-destructive">Use a six-digit hex color, such as #336699.</span>}
    <details><summary className="cursor-pointer text-xs text-muted-foreground">Color presets</summary>
      <div className="mt-2 flex flex-wrap gap-1" aria-label={name+' color presets'}>
        {[['White','#ffffff'],['Charcoal','#20232b'],['Slate','#64748b'],['Blue','#3b82f6'],['Teal','#0f766e'],
          ['Green','#15803d'],['Amber','#b45309'],['Rose','#be123c']].map(([caption,color])=>
          <button key={color} type="button" aria-label={name+': '+caption+' '+color} title={caption+' '+color}
            className="size-7 rounded border border-input focus-visible:outline-2 focus-visible:outline-ring"
            style={{backgroundColor:color}} onClick={()=>{setDraft(null);onChange(color);}} />)}
      </div>
    </details></div>;
}
export function BannerVariablePicker({onInsert,message=false,label='Insert a variable',onCloseAutoFocus}:{onInsert(value:string):void;message?:boolean;label?:string;onCloseAutoFocus?(event:Event):void}) {
  return <StudioSelect label={label} onCloseAutoFocus={onCloseAutoFocus} placeholder="Choose a variable" value="" onChange={next=>{if(next)onInsert('{'+next+'}');}}
    options={(message?bannerMessageVariables:bannerVariableChoices).filter(([key])=>key!=='event.type')
      .map(([value,label])=>({value,label:label+' ('+value+')'}))}/>;
}
const adjustmentLabels: Record<keyof BannerPhotoAdjustments,[string,string]> = {
  blur:['Blur','px'], darken:['Darken','%'], exposure:['Exposure','%'], contrast:['Contrast','%'], saturation:['Saturation','%'],
};
const photoLooks: Array<[string,BannerPhotoAdjustments]> = [
  ['Original',photoAdjustments],
  ['Soft focus',{...photoAdjustments,blur:9,darken:18,contrast:94}],
  ['Cinematic',{...photoAdjustments,darken:30,contrast:120,saturation:72}],
  ['High color',{...photoAdjustments,contrast:108,saturation:145}],
  ['Monochrome',{...photoAdjustments,contrast:108,saturation:0}],
];

export function BannerPhotoEffects({value,patch,prefix}:{value:PhotoStyle;patch(p:Partial<PhotoStyle>):void;prefix:string}){
  return <section className="min-w-0 rounded-md border border-border/70 p-3" aria-label={prefix+' adjustments'}>
    <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
      <p className="text-sm font-medium">Image adjustments</p>
      <Button type="button" size="sm" variant="ghost" disabled={Object.keys(photoAdjustments).every(key=>value[key as keyof BannerPhotoAdjustments]===undefined||value[key as keyof BannerPhotoAdjustments]===photoAdjustments[key as keyof BannerPhotoAdjustments])} onClick={()=>patch({...photoAdjustments})}>Reset adjustments</Button>
    </div>
    <div className="mb-4 flex flex-wrap gap-1.5" aria-label="Image looks">
      {photoLooks.map(([name,look])=>{
        const selected=(Object.keys(look) as (keyof BannerPhotoAdjustments)[]).every(key=>(value[key]??photoAdjustments[key])===look[key]);
        return <Button key={name} type="button" size="sm" variant={selected?'secondary':'outline'} aria-pressed={selected} onClick={()=>patch({...look})}>{name}</Button>;
      })}
    </div>
    <div className={grid}>
      {(Object.keys(adjustmentLabels) as Array<keyof BannerPhotoAdjustments>).map(key=>{
        const [title,unit]=adjustmentLabels[key], [min,max]=photoAdjustmentBounds[key], amount=value[key]??photoAdjustments[key];
        return <BannerAdjustment key={key} name={title+' ('+unit+')'} sliderLabel={prefix+' '+title.toLowerCase()}
          value={amount} min={min} max={max} unit={unit==='%'?'percent':'pixels'} onChange={value=>patch({[key]:value})}/>;
      })}
    </div>
  </section>;
}

const shadowDefaults=photoShadowDefaults;
const frameDefaults=canvasFrameDefaults;
const shadowLooks=[
  ['None',shadowDefaults],
  ['Soft lift',{...shadowDefaults,opacity:42,blur:12,y:7}],
  ['Deep shadow',{...shadowDefaults,opacity:65,blur:17,spread:3,y:10}],
  ['White glow',{...shadowDefaults,color:'#ffffff',opacity:58,blur:18,spread:2,y:0}],
] as const;

export function BannerFrameControls({value,patch}:{value:AnnouncementArtworkSettings;patch(next:Partial<AnnouncementArtworkSettings>):void}){
  const frame=value.frame??frameDefaults;
  return <section className="grid min-w-0 gap-3 rounded-md border border-border p-3" aria-label="Canvas frame">
    <div>
      <h3 className="text-sm font-medium">Canvas frame</h3>
      <p className="text-xs text-muted-foreground">Draws inside the rounded edge, in place of the decorative accent.</p>
    </div>
    <div className="flex flex-wrap gap-1.5">
      {([
        ['No frame',frameDefaults],
        ['Thin light',{...frameDefaults,width:2}],
        ['Soft dark',{width:5,color:'#141414',opacity:70}],
        ['Bold light',{...frameDefaults,width:8}],
      ] as const).map(([name,next])=><Button key={name} variant="outline" type="button" size="sm"
        aria-pressed={frame.width===next.width&&frame.color===next.color&&frame.opacity===next.opacity}
        onClick={()=>patch({frame:next})}>{name}</Button>)}
    </div>
    <div className={grid}>
      <BannerAdjustment name="Frame thickness (px)" unit="pixels" min={0} max={canvasFrameWidthMax} value={frame.width} onChange={width=>patch({frame:{...frame,width}})}/>
      <BannerAdjustment name="Frame opacity (%)" unit="percent" min={0} max={100} value={frame.opacity} onChange={opacity=>patch({frame:{...frame,opacity}})}/>
      <BannerColor name="Frame color" value={frame.color} onChange={color=>patch({frame:{...frame,color}})}/>
    </div>
  </section>;
}

export function BannerPhotoShadowControls({value,patch,prefix}:{value:PhotoStyle;patch(next:Partial<PhotoStyle>):void;prefix:string}){
  const shadow=value.shadow??shadowDefaults;
  return <section className="grid min-w-0 gap-3 rounded-md border border-border/70 p-3" aria-label={prefix+' shadow controls'}>
    <div>
      <h3 className="text-sm font-medium">{prefix} shadow</h3>
      <p className="text-xs text-muted-foreground">The shadow stays inside the final banner.</p>
    </div>
    <div className="flex flex-wrap gap-1.5">
      {shadowLooks.map(([label,look])=><Button key={label} type="button" size="sm" variant="outline"
        aria-pressed={Object.entries(look).every(([key,v])=>shadow[key as keyof typeof shadow]===v)}
        onClick={()=>patch({shadow:{...look}})}>{label}</Button>)}
    </div>
    <div className={grid}>
      <BannerAdjustment name={prefix+' shadow opacity (%)'} unit="percent" min={photoShadowBounds.opacity[0]} max={photoShadowBounds.opacity[1]} value={shadow.opacity} onChange={opacity=>patch({shadow:{...shadow,opacity}})}/>
      <BannerColor name={prefix+' shadow color'} value={shadow.color} onChange={color=>patch({shadow:{...shadow,color}})}/>
      <BannerAdjustment name={prefix+' shadow blur (px)'} unit="pixels" min={photoShadowBounds.blur[0]} max={photoShadowBounds.blur[1]} value={shadow.blur} onChange={blur=>patch({shadow:{...shadow,blur}})}/>
      <BannerAdjustment name={prefix+' shadow spread (px)'} unit="pixels" min={photoShadowBounds.spread[0]} max={photoShadowBounds.spread[1]} value={shadow.spread} onChange={spread=>patch({shadow:{...shadow,spread}})}/>
      <BannerAdjustment name={prefix+' shadow horizontal offset (px)'} unit="pixels" min={photoShadowBounds.x[0]} max={photoShadowBounds.x[1]} value={shadow.x} onChange={x=>patch({shadow:{...shadow,x}})}/>
      <BannerAdjustment name={prefix+' shadow vertical offset (px)'} unit="pixels" min={photoShadowBounds.y[0]} max={photoShadowBounds.y[1]} value={shadow.y} onChange={y=>patch({shadow:{...shadow,y}})}/>
    </div>
  </section>;
}

export function BannerPhotoControls({value,patch,prefix}:{value:PhotoStyle;patch(p:Partial<PhotoStyle>):void;prefix:string}){
  return <div className={grid}>
    <StudioSelect label={prefix+' fit'} value={value.fit} onChange={fit=>patch({fit:fit as PhotoStyle['fit']})}
      options={{cover:'Fill and crop',contain:'Fit entire image',stretch:'Stretch to frame'}}/>
    <label className="flex items-center gap-2 text-sm"><Switch checked={!value.corners}
      onCheckedChange={checked=>patch({corners:checked?undefined:[value.radius,value.radius,value.radius,value.radius]})}/> Link all corners</label>
    {value.corners&&['Top left','Top right','Bottom right','Bottom left'].map((name,i)=>
      <BannerAdjustment key={name} name={prefix+' '+name.toLowerCase()+' radius (px)'} min={0} max={600} value={value.corners![i]}
        onChange={radius=>{const corners=[...value.corners!] as NonNullable<PhotoStyle['corners']>;corners[i]=radius;patch({corners});}}/>)}
    {!value.corners&&<BannerAdjustment name={prefix+' corner radius (px)'} min={0} max={600} value={value.radius} onChange={radius=>patch({radius})}/>}
    <BannerAdjustment name={prefix+' zoom (%)'} min={100} max={300} value={value.zoom} onChange={zoom=>patch({zoom})}/>
    <BannerAdjustment name={prefix+' opacity (%)'} min={0} max={100} value={value.opacity} onChange={opacity=>patch({opacity})}/>
    <BannerAdjustment name={prefix+' focal X (%)'} min={0} max={100} value={value.focalX} onChange={focalX=>patch({focalX})}/>
    <BannerAdjustment name={prefix+' focal Y (%)'} min={0} max={100} value={value.focalY} onChange={focalY=>patch({focalY})}/>
    <BannerAdjustment name={prefix+' rotation (degrees)'} min={-180} max={180} value={value.rotation} onChange={rotation=>patch({rotation})}/>
    <BannerAdjustment name={prefix+' border (px)'} min={0} max={32} value={value.borderWidth} onChange={borderWidth=>patch({borderWidth})}/>
    {value.borderWidth>0&&<>
      <BannerColor name={prefix+' border color'} value={value.borderColor} onChange={borderColor=>patch({borderColor})}/>
      <BannerAdjustment name={prefix+' border opacity (%)'} unit="percent" min={0} max={100} value={value.borderOpacity??100} onChange={borderOpacity=>patch({borderOpacity})}/>
    </>}
  </div>;
}
export function BannerTypeControls({value,patch,prefix}:{value:BannerTypography;patch(p:Partial<BannerTypography>):void;prefix:string}){
  const fontId=useId();
  const nativeWeight=bannerFontNativeWeight(value.font);
  return <div className={grid}>
    <div className={label}>
      <label htmlFor={fontId}>{prefix} font</label>
      <Select value={value.font} onValueChange={id=>{
        const font=id as BannerFont;
        patch({font,fontWeight:bannerFontNativeWeight(font)});
      }}>
        <SelectTrigger id={fontId} className="min-h-9 w-full">
          <SelectValue placeholder="Choose a font">
            <span className="truncate" style={{fontFamily:bannerFontFamily(value.font),fontWeight:nativeWeight}}>{bannerFontLabels[value.font]}</span>
          </SelectValue>
        </SelectTrigger>
        <SelectContent position="popper" align="start" className="max-h-[min(60vh,24rem)] min-w-[min(16rem,80vw)]">
          {Object.entries(bannerFontGroups).map(([group,fonts])=><SelectGroup key={group}>
            <SelectLabel>{group}</SelectLabel>
            {Object.entries(fonts).map(([id,name])=>{
              const font=id as BannerFont;
              const style={fontFamily:bannerFontFamily(font),fontWeight:bannerFontNativeWeight(font)};
              const sample=group==='Script and handwriting'?'Welcome':group==='Bold display'?'CHASE':'Aa 123';
              return <SelectItem key={id} value={id} textValue={name} className="min-h-11">
                <span className="min-w-0 truncate" style={style}>{name}</span>
                <span aria-hidden="true" className="ml-auto shrink-0 text-base leading-none text-muted-foreground" style={style}>{sample}</span>
              </SelectItem>;
            })}
          </SelectGroup>)}
          {value.font==='pixel'&&<SelectItem value="pixel">Pixel (legacy)</SelectItem>}
        </SelectContent>
      </Select>
    </div>
    <BannerAdjustment name={prefix+' font size (px)'} min={6} max={bannerTextSizeMax} value={value.fontSize} onChange={fontSize=>patch({fontSize})}/>
    <StudioSelect label={prefix+' weight'} value={String(value.fontWeight)} onChange={weight=>patch({fontWeight:Number(weight)})}
      options={[...new Set([100,200,300,400,500,600,700,800,900,value.fontWeight])].sort((a,b)=>a-b).map(weight=>({value:String(weight),label:(
        ({100:'Thin',200:'Extra light',300:'Light',400:'Regular',500:'Medium',600:'Semibold',700:'Bold',800:'Extra bold',900:'Black'} as Record<number,string>)[weight]??'Custom '+weight)
        +(weight===nativeWeight?' (font default)':'')}))}/>
    <StudioSelect label={prefix+' capitalization'} value={value.casing} onChange={casing=>patch({casing:casing as BannerTypography['casing']})}
      options={{none:'As typed',uppercase:'Uppercase',lowercase:'Lowercase'}}/>
    <BannerAdjustment name={prefix+' letter spacing (px)'} min={-4} max={30} value={value.tracking} onChange={tracking=>patch({tracking})}/>
    <BannerAdjustment name={prefix+' line height (%)'} min={70} max={220} value={value.leading} onChange={leading=>patch({leading})}/>
    <BannerAdjustment name={prefix+' text opacity (%)'} unit="percent" min={0} max={100} value={value.textOpacity??100} onChange={textOpacity=>patch({textOpacity})}/>
    <label className="flex min-h-9 items-center gap-2 text-sm"><input type="checkbox" checked={value.italic} onChange={e=>patch({italic:e.target.checked})}/>{prefix} italic</label>
    <label className="flex min-h-9 items-center gap-2 text-sm"><input type="checkbox" checked={value.wrap} onChange={e=>patch({wrap:e.target.checked})}/>{prefix} wrap</label>
    <BannerAdjustment name={prefix+' outline thickness (px)'} min={0} max={5} value={value.outline} onChange={outline=>patch({outline})}/>
    {value.outline>0&&<BannerColor name={prefix+' outline color'} value={value.outlineColor} onChange={outlineColor=>patch({outlineColor})}/>}
    <div className="sm:col-span-2">
      <p className="text-sm font-medium">Shadow and glow</p>
      <p className="text-pretty text-xs text-muted-foreground">Choose No shadow for crisp edges. A light shadow with no offset creates a glow.</p>
    </div>
    <div className="flex flex-wrap gap-1.5 sm:col-span-2" aria-label={prefix+' text shadow presets'}>
      {([
        ['No shadow',{shadowOpacity:0}],
        ['Soft shadow',{shadowOpacity:50,shadowColor:'#000000',shadowBlur:5,shadowX:0,shadowY:3}],
        ['Deep shadow',{shadowOpacity:75,shadowColor:'#000000',shadowBlur:8,shadowX:2,shadowY:5}],
        ['Light glow',{shadowOpacity:70,shadowColor:'#ffffff',shadowBlur:7,shadowX:0,shadowY:0}],
      ] as const).map(([label,style])=><Button key={label} variant="outline" type="button" size="sm" onClick={()=>patch(style)}>{label}</Button>)}
    </div>
    <BannerAdjustment name={prefix+' shadow strength (%)'} min={0} max={100} value={value.shadowOpacity} onChange={shadowOpacity=>patch({shadowOpacity})}/>
    {value.shadowOpacity>0&&<>
      <BannerColor name={prefix+' shadow color'} value={value.shadowColor} onChange={shadowColor=>patch({shadowColor})}/>
      <BannerAdjustment name={prefix+' shadow offset X (px)'} min={-30} max={30} value={value.shadowX} onChange={shadowX=>patch({shadowX})}/>
      <BannerAdjustment name={prefix+' shadow offset Y (px)'} min={-30} max={30} value={value.shadowY} onChange={shadowY=>patch({shadowY})}/>
      <BannerAdjustment name={prefix+' shadow blur (px)'} min={0} max={8} value={value.shadowBlur} onChange={shadowBlur=>patch({shadowBlur})}/>
    </>}
  </div>;
}

async function normalizeBackground(file:File){
  if(file.size>15_000_000||!/^image\/(png|jpeg|webp|gif)$/.test(file.type))throw new Error('Choose a PNG, JPEG, WebP, or GIF under 15 MB.');
  const photo=await createImageBitmap(file);
  const canvas=document.createElement('canvas');
  try{
    let scale=Math.min(1,1200/photo.width,700/photo.height,Math.sqrt(460_000/(photo.width*photo.height)));
    for(let attempt=0;attempt<5;attempt++){
      canvas.width=Math.max(1,Math.floor(photo.width*scale));canvas.height=Math.max(1,Math.floor(photo.height*scale));
      const ctx=canvas.getContext('2d');if(!ctx)throw new Error('Could not prepare this image.');
      ctx.drawImage(photo,0,0,canvas.width,canvas.height);
      const blob=await new Promise<Blob|null>(resolve=>canvas.toBlob(resolve,'image/png'));
      if(blob&&blob.size<=740000)return {blob,width:canvas.width,height:canvas.height};
      scale*=.8;
    }
    throw new Error('This image could not be reduced to a supported size.');
  }finally{photo.close();}
}

export function BannerDesignControls({value,patch,assets,upload}:{value:AnnouncementArtworkSettings;patch(p:Partial<AnnouncementArtworkSettings>):void;
  assets:GuildMediaAsset[];upload(blob:Blob,name:string):Promise<string>}){
  const file=useRef<HTMLInputElement>(null);
  const [waiting,setWaiting]=useState(false),[error,setError]=useState('');
  const [url,setUrl]=useState('');
  const [added,setAdded]=useState<{id:string;name:string;width:number;height:number}[]>([]);
  const bg=value.backgroundImage;
  const source=bg&&(added.find(a=>a.id===bg.assetId)??assets.find(a=>a.id===bg.assetId));
  const sourceWidth=source&&source.width,sourceHeight=source&&source.height;
  const enlargement=bg&&sourceWidth&&sourceHeight&&backgroundEnlargement(value.width,value.height,sourceWidth,sourceHeight,bg);
  const setSource=(id:string)=>patch({backgroundImage:id?{...photoDefaults,overlayColor:'#000000',overlayOpacity:0,...bg,assetId:id}:undefined});
  async function setFile(input:File){
    setError('');setWaiting(true);
    try {const {blob,width,height}=await normalizeBackground(input);const id=await upload(blob,input.name);setAdded(prev=>[...prev,{id,name:input.name,width,height}]);setSource(id);}
    catch(e){setError(e instanceof Error?e.message:'Could not upload this image.');}finally{setWaiting(false);}
  }
  async function importLink(){
    setError('');
    let target: URL;
    try {
      target=new URL(url.trim());
      if(target.protocol!=='https:'||target.username||target.password)throw new Error();
    }catch{setError('Enter a public HTTPS image URL.');return;}
    setWaiting(true);
    try{
      const response=await fetch(target.href,{credentials:'omit',redirect:'error',signal:AbortSignal.timeout(5000)});
      const mime=response.headers.get('content-type')?.split(';')[0]??'';
      if(!response.ok||!/^image\/(png|jpeg|webp|gif)$/.test(mime)||!response.body)throw new Error('This link does not expose a supported image.');
      const reader=response.body.getReader(),chunks:BlobPart[]=[];let length=0;
      for(;;){const data=await reader.read();if(data.done)break;length+=data.value.byteLength;
        if(length>15_000_000){await reader.cancel();throw new Error('The linked image exceeds 15 MB.');}
        chunks.push(new Uint8Array(data.value));}
      const filename=target.pathname.split('/').at(-1)?.slice(0,90)||'Imported background';
      await setFile(new File(chunks,filename,{type:mime}));setUrl('');
    }catch{setError('Could not import this link. Try downloading the image and uploading the file.');}
    finally{setWaiting(false);}
  }
  return <div className="grid gap-3 sm:col-span-2">
    <details open className="rounded-md border p-3"><summary className="cursor-pointer text-sm font-medium">Background photo</summary>
      <div className="mt-3 grid gap-3">
        <div className={grid}>
          <StudioSelect label="Background image" value={bg?.assetId??''} onChange={setSource} options={[
            {value:'',label:'No background image'},...assets.filter(a=>a.sourceType==='uploaded'&&a.contentType==='image/png').map(a=>({value:a.id,label:a.name})),
            ...added.filter(a=>!assets.some(x=>x.id===a.id)).map(a=>({value:a.id,label:a.name})),
            ...(bg?.assetId&&!assets.some(a=>a.id===bg.assetId)&&!added.some(a=>a.id===bg.assetId)?[{value:bg.assetId,label:'Selected upload'}]:[]),
          ]}/>
        </div>
        <input ref={file} type="file" aria-label="Upload a background image" accept="image/png,image/jpeg,image/webp,image/gif" hidden
          onChange={e=>{const item=e.target.files?.[0];e.target.value='';if(item)void setFile(item);}}/>
        <div className="flex flex-wrap gap-2">
          <Button type="button" variant="outline" size="sm" disabled={waiting} onClick={()=>file.current?.click()}>{waiting?'Uploading…':'Upload background'}</Button>
        </div>
        <div className="flex flex-wrap items-end gap-2">
          <label className={label+' min-w-[12rem] flex-1'}>Background image URL
            <Input type="url" placeholder="https://example.com/image.png" value={url} onChange={e=>setUrl(e.target.value)}/>
          </label>
          <Button type="button" variant="outline" size="sm" disabled={waiting||!url.trim()} onClick={()=>void importLink()}>Import image</Button>
        </div>
        {error&&<p role="alert" className="text-sm text-destructive">{error}</p>}
        {typeof enlargement==='number'&&enlargement>1.01&&
          <p role="status" className="text-xs text-muted-foreground">This {sourceWidth} × {sourceHeight} px source is enlarged in your banner. Lower the zoom or choose Fit entire image to reduce softness.</p>}
        {bg&&<>
          <BannerPhotoEffects prefix="Background" value={bg} patch={next=>patch({backgroundImage:{...bg,...next}})}/>
          <details className="rounded-md border border-border/70 p-3">
            <summary className="cursor-pointer text-sm font-medium">Photo crop, position, and border</summary>
            <div className="mt-3"><BannerPhotoControls prefix="Background" value={bg} patch={next=>patch({backgroundImage:{...bg,...next}})}/></div>
          </details>
          <details className="rounded-md border border-border/70 p-3">
            <summary className="cursor-pointer text-sm font-medium">Background shadow</summary>
            <div className="mt-3"><BannerPhotoShadowControls prefix="Background" value={bg} patch={next=>patch({backgroundImage:{...bg,...next}})}/></div>
          </details>
          <div className={grid}><BannerColor name="Background overlay color" value={bg.overlayColor} onChange={overlayColor=>patch({backgroundImage:{...bg,overlayColor}})}/>
            <BannerAdjustment name="Background overlay opacity (%)" min={0} max={100} value={bg.overlayOpacity} onChange={overlayOpacity=>patch({backgroundImage:{...bg,overlayOpacity}})}/></div>
        </>}
      </div>
    </details>
    {!value.layers&&<details open className="rounded-md border p-3"><summary className="cursor-pointer text-sm font-medium">Profile picture</summary>
      <div className="mt-3 grid gap-4">
        <StudioSelect label="Member picture" value={value.avatar&&value.badge!=='hidden'?'avatar':value.badge==='hidden'?'hidden':'initials'}
          onChange={picture=>patch(picture==='avatar'?{avatar:{...photoDefaults,radius:120},badge:'circle'}:{avatar:undefined,badge:picture==='hidden'?'hidden':'circle'})}
          options={{avatar:'Discord profile picture',initials:'Initials',hidden:'No member picture'}}/>
        {value.avatar&&<>
          <div className="flex flex-wrap gap-1.5" aria-label="Avatar shapes">
            {([['Circle',300],['Soft square',20],['Square',0]] as const).map(([title,radius])=>
              <Button key={title} type="button" variant="outline" size="sm" aria-pressed={value.avatar?.radius===radius&&!value.avatar.corners}
                onClick={()=>patch({avatar:{...value.avatar!,radius,corners:undefined}})}>{title}</Button>)}
          </div>
          <BannerPhotoControls prefix="Avatar" value={value.avatar} patch={next=>patch({avatar:{...value.avatar!,...next}})}/>
          <details className="rounded-md border border-border/70 p-3"><summary className="cursor-pointer text-sm font-medium">Avatar shadow</summary>
            <div className="mt-3"><BannerPhotoShadowControls prefix="Avatar" value={value.avatar} patch={next=>patch({avatar:{...value.avatar!,...next}})}/></div>
          </details>
          <details className="rounded-md border border-border/70 p-3"><summary className="cursor-pointer text-sm font-medium">Avatar adjustments</summary><div className="mt-3">
            <BannerPhotoEffects prefix="Avatar" value={value.avatar} patch={next=>patch({avatar:{...value.avatar!,...next}})}/>
          </div></details>
        </>}
      </div>
    </details>}
  </div>;
}
