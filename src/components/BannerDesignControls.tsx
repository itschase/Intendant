import { useId, useRef, useState } from 'react';
import { bannerTextDefaults, bannerVariableChoices, bannerMessageVariables, photoDefaults,
  bannerFontGroups, photoAdjustments, photoAdjustmentBounds,
  type BannerFont, type BannerPhotoAdjustments, type BannerTypography, type PhotoStyle } from '../../shared/announcement-design';
import type { AnnouncementArtworkSettings } from '../../shared/announcement-artwork';
import type { GuildMediaAsset } from '../../shared/types';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Select, SelectContent, SelectGroup, SelectItem, SelectLabel, SelectTrigger, SelectValue } from '@/components/ui/select';
import { bannerFontFamily } from '@/lib/banner-preview';

const select = 'min-h-9 w-full min-w-0 rounded-md border border-input bg-background px-3 text-sm';
const grid = 'grid gap-3 sm:grid-cols-2';
const label = 'grid min-w-0 gap-1.5 text-sm font-medium';
export function BannerNumber({name,value,min,max,onChange}:{name:string;value:number;min:number;max:number;onChange(n:number):void}){
  return <label className={label}>{name}<Input aria-label={name} type="number" min={min} max={max} value={value}
    onChange={e=>{if(Number.isFinite(e.target.valueAsNumber))onChange(Math.max(min,Math.min(max,Math.round(e.target.valueAsNumber))));}} /></label>;
}
function BannerColor({name,value,onChange}:{name:string;value:string;onChange(value:string):void}){
  return <label className={label}>{name}<span className="flex min-h-9 items-center gap-2 rounded-md border border-input px-2">
    <input type="color" className="size-6 rounded" value={value} onChange={e=>onChange(e.target.value)} /><span className="font-mono text-xs text-muted-foreground">{value.toUpperCase()}</span>
  </span></label>;
}
export function BannerVariablePicker({onInsert,message=false}:{onInsert(value:string):void;message?:boolean}) {
  return <label className={label}>Insert a variable<select className={select} value="" onChange={e=>{if(e.target.value)onInsert('{'+e.target.value+'}')}}>
    <option value="">Choose a variable</option>{(message?bannerMessageVariables:bannerVariableChoices).map(([key,name])=><option key={key} value={key}>{name} · {'{'+key+'}'}</option>)}</select></label>;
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
        return <label key={key} className="grid min-w-0 gap-1.5 text-sm">
          <span className="flex justify-between gap-3 font-medium"><span>{title}</span><span className="text-muted-foreground tabular-nums" aria-hidden="true">{amount}{unit==='px'?' ':''}{unit}</span></span>
          <input type="range" className="h-5 w-full min-w-0 accent-foreground" min={min} max={max} value={amount} aria-label={prefix+' '+title.toLowerCase()} aria-valuetext={amount+' '+(unit==='%'?'percent':'pixels')} onChange={e=>patch({[key]:e.target.valueAsNumber})}/>
        </label>;
      })}
    </div>
  </section>;
}

export function BannerPhotoControls({value,patch,prefix}:{value:PhotoStyle;patch(p:Partial<PhotoStyle>):void;prefix:string}){
  return <div className={grid}>
    <label className={label}>{prefix} fit<select className={select} value={value.fit} onChange={e=>patch({fit:e.target.value as PhotoStyle['fit']})}>
      <option value="cover">Fill and crop</option><option value="contain">Fit entire image</option><option value="stretch">Stretch to frame</option></select></label>
    <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={!value.corners}
      onChange={e=>patch({corners:e.target.checked?undefined:[value.radius,value.radius,value.radius,value.radius]})}/> Link all corners</label>
    {value.corners&&['Top left','Top right','Bottom right','Bottom left'].map((name,i)=>
      <BannerNumber key={name} name={prefix+' '+name.toLowerCase()+' radius (px)'} min={0} max={600} value={value.corners![i]}
        onChange={radius=>{const corners=[...value.corners!] as NonNullable<PhotoStyle['corners']>;corners[i]=radius;patch({corners});}}/>)}
    {!value.corners&&<BannerNumber name={prefix+' corner radius (px)'} min={0} max={600} value={value.radius} onChange={radius=>patch({radius})}/>}
    <BannerNumber name={prefix+' zoom (%)'} min={100} max={300} value={value.zoom} onChange={zoom=>patch({zoom})}/>
    <BannerNumber name={prefix+' opacity (%)'} min={0} max={100} value={value.opacity} onChange={opacity=>patch({opacity})}/>
    <BannerNumber name={prefix+' focal X (%)'} min={0} max={100} value={value.focalX} onChange={focalX=>patch({focalX})}/>
    <BannerNumber name={prefix+' focal Y (%)'} min={0} max={100} value={value.focalY} onChange={focalY=>patch({focalY})}/>
    <BannerNumber name={prefix+' rotation (°)'} min={-180} max={180} value={value.rotation} onChange={rotation=>patch({rotation})}/>
    <BannerNumber name={prefix+' border (px)'} min={0} max={32} value={value.borderWidth} onChange={borderWidth=>patch({borderWidth})}/>
    {value.borderWidth>0&&<BannerColor name={prefix+' border color'} value={value.borderColor} onChange={borderColor=>patch({borderColor})}/>}
  </div>;
}
export function BannerTypeControls({value,patch,prefix}:{value:BannerTypography;patch(p:Partial<BannerTypography>):void;prefix:string}){
  const fontId=useId();
  return <div className={grid}>
    <div className={label}>
      <label htmlFor={fontId}>{prefix} font</label>
      <Select value={value.font} onValueChange={font=>patch({font:font as BannerFont})}>
        <SelectTrigger id={fontId} className="min-h-9 w-full">
          <SelectValue placeholder="Choose a font" />
        </SelectTrigger>
        <SelectContent position="popper" align="start" className="max-h-[min(60vh,24rem)] min-w-[min(16rem,80vw)]">
          {Object.entries(bannerFontGroups).map(([group,fonts])=><SelectGroup key={group}>
            <SelectLabel>{group}</SelectLabel>
            {Object.entries(fonts).map(([id,name])=><SelectItem key={id} value={id} textValue={name} className="min-h-11">
              <span className="min-w-0 truncate" style={{fontFamily:bannerFontFamily(id as BannerFont)}}>{name}</span>
              <span aria-hidden="true" className="ml-auto shrink-0 text-base leading-none text-muted-foreground" style={{fontFamily:bannerFontFamily(id as BannerFont)}}>Aa 123</span>
            </SelectItem>)}
          </SelectGroup>)}
          {value.font==='pixel'&&<SelectItem value="pixel">Pixel (legacy)</SelectItem>}
        </SelectContent>
      </Select>
    </div>
    <BannerNumber name={prefix+' font size (px)'} min={6} max={140} value={value.fontSize} onChange={fontSize=>patch({fontSize})}/>
    <label className={label}>{prefix} weight<select className={select} value={value.fontWeight} onChange={e=>patch({fontWeight:Number(e.target.value)})}>
      <option value={400}>Regular</option><option value={600}>Semibold</option><option value={700}>Bold</option><option value={900}>Heavy</option></select></label>
    <label className={label}>{prefix} capitalization<select className={select} value={value.casing} onChange={e=>patch({casing:e.target.value as BannerTypography['casing']})}>
      <option value="none">As typed</option><option value="uppercase">Uppercase</option><option value="lowercase">Lowercase</option></select></label>
    <BannerNumber name={prefix+' letter spacing (px)'} min={-4} max={30} value={value.tracking} onChange={tracking=>patch({tracking})}/>
    <BannerNumber name={prefix+' line height (%)'} min={70} max={220} value={value.leading} onChange={leading=>patch({leading})}/>
    <label className="flex min-h-9 items-center gap-2 text-sm"><input type="checkbox" checked={value.italic} onChange={e=>patch({italic:e.target.checked})}/>{prefix} italic</label>
    <label className="flex min-h-9 items-center gap-2 text-sm"><input type="checkbox" checked={value.wrap} onChange={e=>patch({wrap:e.target.checked})}/>{prefix} wrap</label>
    <BannerNumber name={prefix+' outline thickness (px)'} min={0} max={5} value={value.outline} onChange={outline=>patch({outline})}/>
    {value.outline>0&&<BannerColor name={prefix+' outline color'} value={value.outlineColor} onChange={outlineColor=>patch({outlineColor})}/>}
    <BannerNumber name={prefix+' shadow strength (%)'} min={0} max={100} value={value.shadowOpacity} onChange={shadowOpacity=>patch({shadowOpacity})}/>
    {value.shadowOpacity>0&&<>
      <BannerColor name={prefix+' shadow color'} value={value.shadowColor} onChange={shadowColor=>patch({shadowColor})}/>
      <BannerNumber name={prefix+' shadow offset X (px)'} min={-30} max={30} value={value.shadowX} onChange={shadowX=>patch({shadowX})}/>
      <BannerNumber name={prefix+' shadow offset Y (px)'} min={-30} max={30} value={value.shadowY} onChange={shadowY=>patch({shadowY})}/>
      <BannerNumber name={prefix+' shadow blur (px)'} min={0} max={8} value={value.shadowBlur} onChange={shadowBlur=>patch({shadowBlur})}/>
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
      if(blob&&blob.size<=740000)return blob;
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
  const [added,setAdded]=useState<{id:string;name:string}[]>([]);
  const bg=value.backgroundImage;
  const setSource=(id:string)=>patch({backgroundImage:id?{...photoDefaults,overlayColor:'#000000',overlayOpacity:0,...bg,assetId:id}:undefined});
  async function setFile(input:File){
    setError('');setWaiting(true);
    try {const id=await upload(await normalizeBackground(input),input.name);setAdded(prev=>[...prev,{id,name:input.name}]);setSource(id);}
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
    <details open className="rounded-md border p-3"><summary className="cursor-pointer text-sm font-medium">Background and frame</summary>
      <div className="mt-3 grid gap-3">
        <div className={grid}>
          <label className={label}>Background image<select aria-label="Background image" className={select} value={bg?.assetId??''} onChange={e=>setSource(e.target.value)}>
            <option value="">No background image</option>
            {assets.filter(a=>a.sourceType==='uploaded'&&a.contentType==='image/png').map(a=><option key={a.id} value={a.id}>{a.name}</option>)}
            {added.filter(a=>!assets.some(x=>x.id===a.id)).map(a=><option key={a.id} value={a.id}>{a.name}</option>)}
            {bg?.assetId && !assets.some(a=>a.id===bg.assetId) && !added.some(a=>a.id===bg.assetId) && <option value={bg.assetId}>Selected upload</option>}
          </select></label>
          <BannerNumber name="Banner corner radius (px)" min={0} max={300} value={value.canvasRadius??0} onChange={canvasRadius=>patch({canvasRadius})}/>
        </div>
        <input ref={file} type="file" aria-label="Upload a background image" accept="image/png,image/jpeg,image/webp,image/gif" hidden
          onChange={e=>{const item=e.target.files?.[0];e.target.value='';if(item)void setFile(item);}}/>
        <div className="flex flex-wrap gap-2">
          <Button type="button" variant="outline" size="sm" disabled={waiting} onClick={()=>file.current?.click()}>{waiting?'Uploading…':'Upload background'}</Button>
        </div>
        <div className="flex flex-wrap items-end gap-2">
          <label className={label+' min-w-[12rem] flex-1'}>Background image URL
            <Input type="url" placeholder="https://…" value={url} onChange={e=>setUrl(e.target.value)}/>
          </label>
          <Button type="button" variant="outline" size="sm" disabled={waiting||!url.trim()} onClick={()=>void importLink()}>Import image</Button>
        </div>
        {error&&<p role="alert" className="text-sm text-destructive">{error}</p>}
        {bg&&<>
          <BannerPhotoEffects prefix="Background" value={bg} patch={next=>patch({backgroundImage:{...bg,...next}})}/>
          <details className="rounded-md border border-border/70 p-3">
            <summary className="cursor-pointer text-sm font-medium">Crop, position, and borders</summary>
            <div className="mt-3"><BannerPhotoControls prefix="Background" value={bg} patch={next=>patch({backgroundImage:{...bg,...next}})}/></div>
          </details>
          <div className={grid}><BannerColor name="Background overlay color" value={bg.overlayColor} onChange={overlayColor=>patch({backgroundImage:{...bg,overlayColor}})}/>
            <BannerNumber name="Background overlay opacity (%)" min={0} max={100} value={bg.overlayOpacity} onChange={overlayOpacity=>patch({backgroundImage:{...bg,overlayOpacity}})}/></div>
        </>}
      </div>
    </details>
    {!value.layers&&<details className="rounded-md border p-3"><summary className="cursor-pointer text-sm font-medium">Profile picture and typography</summary>
      <div className="mt-3 grid gap-4">
        <label className={label}>Member picture<select className={select} value={value.avatar&&value.badge!=='hidden'?'avatar':value.badge==='hidden'?'hidden':'initials'}
          onChange={e=>patch(e.target.value==='avatar'?{avatar:{...photoDefaults,radius:120},badge:'circle'}:
            {avatar:undefined,badge:e.target.value==='hidden'?'hidden':'circle'})}>
          <option value="avatar">Discord profile picture</option><option value="initials">Initials</option><option value="hidden">No member picture</option></select></label>
        {value.avatar&&<>
          <BannerPhotoControls prefix="Avatar" value={value.avatar} patch={next=>patch({avatar:{...value.avatar!,...next}})}/>
          <details className="rounded-md border border-border/70 p-3"><summary className="cursor-pointer text-sm font-medium">Avatar adjustments</summary><div className="mt-3">
            <BannerPhotoEffects prefix="Avatar" value={value.avatar} patch={next=>patch({avatar:{...value.avatar!,...next}})}/>
          </div></details>
        </>}
        <details className="rounded-md border p-3"><summary className="cursor-pointer text-sm font-medium">Title styling</summary><div className="mt-3">
          <BannerTypeControls prefix="Title" value={value.titleStyle??bannerTextDefaults} patch={next=>patch({titleStyle:{...bannerTextDefaults,...value.titleStyle,...next}})}/>
        </div></details>
        <details className="rounded-md border p-3"><summary className="cursor-pointer text-sm font-medium">Subtitle styling</summary><div className="mt-3">
          <BannerTypeControls prefix="Subtitle" value={value.subtitleStyle??{...bannerTextDefaults,fontSize:21}} patch={next=>patch({subtitleStyle:{...bannerTextDefaults,fontSize:21,...value.subtitleStyle,...next}})}/>
        </div></details>
      </div>
    </details>}
  </div>;
}
