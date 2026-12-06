import { BannerAdjustment, BannerNumber, BannerPhotoControls, BannerPhotoEffects, BannerPhotoShadowControls, BannerTypeControls } from './BannerDesignControls';
import { bannerTextDefaults, photoDefaults } from '../../shared/announcement-design';
import { useState } from 'react';
import type { GuildMediaAsset } from '../../shared/types';
import { announcementLayerMax, announcementLayerPaintBudget, newArtworkLayer, starterArtworkLayers,
  substituteArtworkVariables, type ArtworkLayer, type ArtworkVariables } from '../../shared/announcement-layers';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { StudioSelect } from '@/components/ui/studio-select';
import { Switch } from '@/components/ui/switch';
import { BannerTextField } from './BannerTextField';
import { bannerPhotoPreviewStyle, bannerPhotoShadowPreviewStyle, bannerTypePreviewStyle } from '@/lib/banner-preview';

const kinds: Record<ArtworkLayer['kind'], string> = { rectangle: 'Rectangle', ellipse: 'Ellipse', text: 'Text', initials: 'Member initials', avatar: 'Profile picture', image: 'Image', diamond:'Diamond', triangle:'Triangle' };
const controls = 'grid min-w-0 gap-1 text-sm';

export function AnnouncementLayerEditor({ layers, foreground, accent, onChange, media=[] }: {
  layers?: ArtworkLayer[]; foreground: string; accent: string; onChange(next?: ArtworkLayer[]): void; media?: GuildMediaAsset[];
}) {
  const add = (kind: ArtworkLayer['kind']) => {
    const item=newArtworkLayer(kind,foreground,accent);
    const first = media.find(a=>a.sourceType==='uploaded'&&a.contentType==='image/png');
    onChange([...(layers??[]),kind==='image'?{...item,assetId:first?.id??''}:item]);
  };
  const controlsDisabled = !layers || layers.length >= announcementLayerMax;
  const painted = (layers ?? []).reduce((sum, layer) => sum +
    ((['rectangle','ellipse','diamond','triangle','avatar','image'].includes(layer.kind)) ? layer.width * layer.height : 0), 0);
  const setLayer = (index: number, patch: Partial<ArtworkLayer>) => {
    if (!layers) return;
    onChange(layers.map((layer, i) => i !== index ? layer : { ...layer, ...patch }));
  };
  const move = (index: number, delta: number) => {
    if (!layers || !layers[index + delta]) return;
    const next = [...layers];
    [next[index], next[index + delta]] = [next[index + delta], next[index]];
    onChange(next);
  };

  return <div className="grid gap-3 rounded-md border p-3 sm:col-span-2">
    <h3 className="text-sm font-medium">Layers</h3>
    <div className="flex flex-wrap items-center gap-2">
      {layers ? <Button type="button" variant="outline" size="sm" onClick={() => onChange(undefined)}>Use preset layout</Button> :
        <Button type="button" variant="outline" size="sm" onClick={() => onChange(starterArtworkLayers(foreground, accent))}>Use custom layers</Button>}
      {layers && <span className="text-xs text-muted-foreground">{layers.length} layers · top of this list paints first</span>}
    </div>
    {layers && <>
      <p className="text-xs text-muted-foreground">Position and size use percentages of the canvas. Add shapes, text, or initials. Use Render preview to check the actual attachment.</p>
      <StudioSelect label="Add artwork layer" value="" disabled={controlsDisabled} placeholder="Choose a layer type"
        options={kinds} onChange={kind=>{if(Object.hasOwn(kinds,kind))add(kind as ArtworkLayer['kind']);}}/>
      {painted > announcementLayerPaintBudget && <p role="alert" className="text-xs text-destructive">
        Shapes cover too much of the canvas in total. Reduce their size or remove an overlapping shape before saving.
      </p>}
      <ol className="grid gap-2" aria-label="Artwork layers">
        {layers.map((layer, index) => {
          const label = 'Layer ' + (index + 1);
          const numberField = (key: 'x' | 'y' | 'width' | 'height', text: string) =>
            <label className={controls} key={key}>{text}
              <Input type="number" min={key === 'x' || key === 'y' ? 0 : 1} step={1}
                max={key === 'x' ? 100 - layer.width : key === 'y' ? 100 - layer.height : key === 'width' ? 100 - layer.x : 100 - layer.y}
                aria-label={label + ' ' + text} value={layer[key]} disabled={layer.locked} onChange={e => {
                  const low = Number(e.target.min), high = Number(e.target.max), value = e.target.valueAsNumber;
                  if (Number.isFinite(value)) setLayer(index, { [key]: Math.max(low, Math.min(high, Math.round(value))) });
                }} />
            </label>;
          return <li className="grid gap-2 rounded-md border p-2" key={label}>
            <details>
              <summary className="cursor-pointer text-sm">{label}: {kinds[layer.kind]}</summary>
              <div className="mt-2 grid gap-3">
                <div className="grid grid-cols-2 gap-2 md:grid-cols-4">
                  {numberField('x', 'Left (%)')}{numberField('y', 'Top (%)')}
                  {numberField('width', 'Width (%)')}{numberField('height', 'Height (%)')}
                </div>
                <div className="flex flex-wrap items-end gap-3">
                  <label className={controls}>Layer color
                    <input type="color" className="h-8 w-12 rounded-md border" aria-label={label + ' color'}
                      value={layer.color} onChange={e => setLayer(index, { color: e.target.value })} />
                  </label>
                  <BannerAdjustment name={label+' opacity (%)'} unit="percent" min={5} max={100} value={layer.opacity}
                    onChange={opacity=>setLayer(index,{opacity})}/>
                </div>
                {layer.kind==='text'&&<BannerTextField label={label+' text'} value={layer.text??''} limit={600} onChange={text=>setLayer(index,{text})}/>}
                {layer.kind==='image'&&<StudioSelect label="Image layer source" value={layer.assetId??''}
                  options={[{value:'',label:'Choose an uploaded image'},...media.filter(a=>a.sourceType==='uploaded'&&a.contentType==='image/png').map(a=>({value:a.id,label:a.name}))]}
                  onChange={assetId=>setLayer(index,{assetId})}/>}
                {(layer.kind==='avatar'||layer.kind==='image')&&<>
                  <BannerPhotoControls prefix={layer.kind==='image'?'Image layer':'Avatar layer'} value={layer.photo??{...photoDefaults,radius:layer.kind==='avatar'?100:0}} patch={next=>setLayer(index,{photo:{...photoDefaults,radius:layer.kind==='avatar'?100:0,...layer.photo,...next}})}/>
                  <details className="rounded-md border border-border/70 p-3">
                    <summary className="cursor-pointer text-sm font-medium">Layer photo adjustments</summary>
                    <div className="mt-3"><BannerPhotoEffects prefix={layer.kind==='image'?'Image layer':'Avatar layer'} value={layer.photo??photoDefaults} patch={next=>setLayer(index,{photo:{...photoDefaults,radius:layer.kind==='avatar'?100:0,...layer.photo,...next}})}/></div>
                  </details>
                  <details className="rounded-md border border-border/70 p-3">
                    <summary className="cursor-pointer text-sm font-medium">Layer shadow</summary>
                    <div className="mt-3"><BannerPhotoShadowControls prefix={layer.kind==='image'?'Image layer':'Avatar layer'} value={layer.photo??{...photoDefaults,radius:layer.kind==='avatar'?100:0}}
                      patch={next=>setLayer(index,{photo:{...photoDefaults,radius:layer.kind==='avatar'?100:0,...layer.photo,...next}})}/></div>
                  </details>
                </>}
                {layer.kind==='rectangle'&&<BannerNumber name={label+' corner radius (px)'} min={0} max={600} value={layer.radius??0} onChange={radius=>setLayer(index,{radius})}/>}
                {(layer.kind === 'text' || layer.kind === 'initials') && <div className="grid gap-2 sm:grid-cols-2">
                  <StudioSelect label={label+' text alignment'} value={layer.align??'center'} options={{left:'Left',center:'Center',right:'Right'}}
                    onChange={align=>setLayer(index,{align:align as ArtworkLayer['align']})}/>
                  <div className="sm:col-span-2"><BannerTypeControls prefix={label} value={layer.typography??bannerTextDefaults}
                    patch={next=>setLayer(index,{typography:{...bannerTextDefaults,...layer.typography,...next}})}/></div>
                </div>}
                <div className="flex flex-wrap gap-2">
                  <Button type="button" size="sm" variant="outline" disabled={index === 0} onClick={() => move(index, -1)}>Move back</Button>
                  <Button type="button" size="sm" variant="outline" disabled={index >= layers.length - 1} onClick={() => move(index, 1)}>Move forward</Button>
                  <StudioSelect label={label+' align to canvas'} value="" disabled={layer.locked} options={{left:'Left edge',middleX:'Horizontal center',right:'Right edge',top:'Top edge',middleY:'Vertical center',bottom:'Bottom edge',center:'Center both axes'}}
                    onChange={mode=>{const x=Math.floor((100-layer.width)/2),y=Math.floor((100-layer.height)/2);
                      const alignments:Record<string,Partial<ArtworkLayer>>={left:{x:0},middleX:{x},right:{x:100-layer.width},top:{y:0},middleY:{y},bottom:{y:100-layer.height},center:{x,y}};
                      if(alignments[mode])setLayer(index,alignments[mode]);}}/>
                  <Button type="button" size="sm" variant="outline" aria-pressed={Boolean(layer.locked)}
                    onClick={()=>setLayer(index,{locked:!layer.locked})}>{layer.locked?'Unlock position':'Lock position'}</Button>
                  <Button type="button" size="sm" variant="outline" disabled={layer.locked} onClick={() => setLayer(index, {
                    x: Math.min(100 - layer.width, Math.round(layer.x / 5) * 5),
                    y: Math.min(100 - layer.height, Math.round(layer.y / 5) * 5),
                  })}>Snap position</Button>
                  <Button type="button" size="sm" variant="outline" disabled={controlsDisabled}
                    onClick={() => onChange([...layers.slice(0, index + 1), { ...layer }, ...layers.slice(index + 1)])}>Duplicate layer</Button>
                  <Button type="button" size="sm" variant="ghost" disabled={layers.length === 1}
                    onClick={() => onChange(layers.filter((_, i) => i !== index))}>Remove layer</Button>
                </div>
              </div>
            </details>
          </li>;
        })}
      </ol>
      <p className="text-xs text-muted-foreground">Text variables: <code>{'{member.name}'}</code>, <code>{'{server.name}'}</code>, <code>{'{event.title}'}</code>.</p>
    </>}
  </div>;
}

export function AnnouncementLayerPreview({ layers, variables, avatarUrl, onMove, canvasWidth, imageFor }: { layers: ArtworkLayer[]; variables: ArtworkVariables;
  avatarUrl?: string; onMove?(index:number,x:number,y:number):void; canvasWidth:number; imageFor?(id:string):string|undefined }) {
  const [drag,setDrag]=useState<{index:number;left:number;top:number;pointerX:number;pointerY:number;pageWidth:number;pageHeight:number}>();
  const [snapping,setSnapping]=useState(true);
  return <div className="absolute inset-0 overflow-hidden" aria-label="Layered artwork preview">
    {layers.map((layer, i) => {
      const shape = ['rectangle','ellipse','diamond','triangle'].includes(layer.kind);
      const source=layer.kind==='image'?(layer.assetId?imageFor?.(layer.assetId):undefined):avatarUrl;
      const picture=layer.kind==='avatar'||layer.kind==='image';
      const photo=layer.photo??{...photoDefaults,radius:layer.kind==='avatar'?100:0};
      const options=layer.typography;
      const active=drag?.index===i;
      const position=(x:number,y:number)=>{
        const round=(v:number)=>snapping?Math.round(v/5)*5:Math.round(v);
        return [Math.max(0,Math.min(100-layer.width,round(x))),Math.max(0,Math.min(100-layer.height,round(y)))];
      };
      return <div key={i} tabIndex={onMove?0:undefined} aria-label={'Canvas layer '+(i+1)+': '+kinds[layer.kind]}
        className={'absolute flex min-w-0 items-center whitespace-nowrap font-semibold '+(picture?'overflow-visible ':'overflow-hidden ')+(onMove?'touch-none cursor-move focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring':'')}
        onPointerDown={e=>{
          const rect=e.currentTarget.parentElement?.getBoundingClientRect();if(!onMove||!rect||layer.locked)return;
          e.currentTarget.setPointerCapture(e.pointerId);setDrag({index:i,left:layer.x,top:layer.y,pointerX:e.clientX,pointerY:e.clientY,pageWidth:rect.width,pageHeight:rect.height});
        }}
        onPointerMove={e=>{if(!active||!drag)return;const [left,top]=position(layer.x+(e.clientX-drag.pointerX)*100/drag.pageWidth,layer.y+(e.clientY-drag.pointerY)*100/drag.pageHeight);
          setDrag({...drag,left,top});}}
        onPointerUp={()=>{if(active&&drag){onMove?.(i,drag.left,drag.top);setDrag(undefined);}}}
        onPointerCancel={()=>setDrag(undefined)}
        onKeyDown={e=>{const arrows:Record<string,[number,number]>={ArrowLeft:[-1,0],ArrowRight:[1,0],ArrowUp:[0,-1],ArrowDown:[0,1]};if(!onMove||!arrows[e.key]||layer.locked)return;
          e.preventDefault();const [x,y]=arrows[e.key],step=e.shiftKey?5:1;
          onMove(i,Math.max(0,Math.min(100-layer.width,layer.x+x*step)),Math.max(0,Math.min(100-layer.height,layer.y+y*step)));}}
        style={{ left: (active?drag!.left:layer.x) + '%', top: (active?drag!.top:layer.y) + '%', width: layer.width + '%', height: layer.height + '%',
          opacity: layer.opacity / 100, backgroundColor: shape ? layer.color : undefined, color: layer.color,
          clipPath:layer.kind==='diamond'?'polygon(50% 0,100% 50%,50% 100%,0 50%)':layer.kind==='triangle'?'polygon(50% 0,100% 100%,0 100%)':undefined,
          borderRadius: layer.kind === 'ellipse' ? '50%' : layer.radius ? layer.radius/canvasWidth*100+'cqw' : undefined,
          fontSize:Math.max(0.65, (layer.size ?? 70)/60)+'rem',
          ...bannerTypePreviewStyle(options,canvasWidth),
          textAlign:layer.align??'center',
          justifyContent: layer.align === 'left' ? 'flex-start' : layer.align === 'right' ? 'flex-end' : 'center' }}>
        {picture?(source?<>{Boolean(photo.shadow?.opacity)&&<span className="pointer-events-none absolute inset-0"
          style={bannerPhotoShadowPreviewStyle(photo,canvasWidth)}/>}<img alt="" draggable={false} src={source} className="relative h-full w-full"
          style={bannerPhotoPreviewStyle(photo,canvasWidth)}/></>:<span>{layer.kind==='avatar'?'AL':''}</span>):
          layer.kind === 'initials' ? 'AL' : layer.kind === 'text' ? substituteArtworkVariables(layer.text ?? '', variables) : null}
      </div>;
    })}
    {onMove&&<label className="absolute bottom-1 right-1 flex items-center gap-1 rounded bg-background/90 px-2 py-1 text-[11px] text-foreground">
      <Switch size="sm" checked={snapping} onCheckedChange={setSnapping}/> Snap
    </label>}
  </div>;
}
