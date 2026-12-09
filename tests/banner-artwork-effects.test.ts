import { readFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import createDecoder from '@jsquash/webp/codec/dec/webp_dec.js';
import { expect, it } from 'vitest';
import { bannerFontGroups, bannerTextDefaults, parseBannerBackground, parseBannerPhoto, photoDefaults, type BannerFont } from '../shared/announcement-design';
import { defaultAnnouncementArtwork, parseAnnouncementArtwork } from '../shared/announcement-artwork';
import { renderAnnouncementArtwork } from '../worker/lib/announcement-artwork';
import { paintPhoto } from '../worker/lib/announcement-design-render';
import { bannerAvatarSize } from '../worker/lib/announcement-inputs';
import { decodeBannerWebp } from './banner-webp-helpers';
import { decodeBannerPng } from '../worker/lib/announcement-png-input';

const width=320, height=180;
const base={ ...defaultAnnouncementArtwork, width,height,layout:'text-only',edge:'none',format:'webp',background:'#000000' } as const;
const background=(color:(x:number)=>number[])=>{
  const rgba=new Uint8Array(width*height*4);
  for(let y=0;y<height;y++) for(let x=0;x<width;x++) rgba.set(color(x),(y*width+x)*4);
  return {width,height,rgba};
};
const photo={...photoDefaults,assetId:'artwork',overlayOpacity:0,overlayColor:'#000000'};
async function pixels(settings:unknown, input:Parameters<typeof renderAnnouncementArtwork>[1]){
  const result=await renderAnnouncementArtwork(settings,input);
  const png=(await decodeBannerWebp(result.bytes))!;
  return (x:number,y:number)=>Array.from(png.rgba.slice((y*width+x)*4,(y*width+x)*4+4));
}

it('applies blur and darkening to the attachment without softening foreground layers',async()=>{
  const source=background(x=>[x<width/2?40:220,60,140,255]);
  const artwork={...base,backgroundImage:photo,layers:[
    {kind:'rectangle',x:30,y:35,width:40,height:30,color:'#ff9000',opacity:100},
  ]};
  const sample=await pixels(artwork,{title:'',background:source});
  const shaded=await pixels({...artwork,backgroundImage:{...photo,blur:14,darken:50}},{title:'',background:source});
  expect(sample(52,20)).toEqual([40,60,140,255]);
  expect(shaded(52,20)).toEqual([20,30,70,255]);
  expect(shaded(157,20)[0]).toBeGreaterThan(30);
  expect(shaded(162,20)[0]).toBeLessThan(100);
  expect(shaded(160,80)).toEqual([255,144,0,255]);
  expect(source.rgba[0]).toBe(40);
});

it('supports monochrome, exposure and contrast as independent reversible adjustments',async()=>{
  const source=background(()=>[160,30,15,255]);
  const gray=await pixels({...base,backgroundImage:{...photo,saturation:0}}, {title:'',background:source});
  const bright=await pixels({...base,backgroundImage:{...photo,saturation:0,exposure:30}}, {title:'',background:source});
  const contrast=await pixels({...base,backgroundImage:{...photo,saturation:0,contrast:130}}, {title:'',background:source});
  const color=gray(160,90);
  expect(color[0]).toBe(color[1]);
  expect(color[1]).toBe(color[2]);
  expect(bright(160,90)[0]).toBeGreaterThan(color[0]);
  expect(contrast(160,90)[0]).toBeLessThan(color[0]);
});

it('round-trips supported adjustments and rejects invalid effect values',()=>{
  const edited={...photo,blur:12,darken:31,exposure:-24,contrast:129,saturation:33};
  expect(parseBannerBackground(edited)).toEqual(edited);
  expect(parseAnnouncementArtwork({...base,backgroundImage:edited})?.backgroundImage).toEqual(edited);
  expect(parseBannerPhoto(photoDefaults)).toEqual(photoDefaults);
  for(const bad of [{blur:25},{darken:-1},{contrast:0},{exposure:'10'},{saturation:2.2}]){
    expect(parseBannerPhoto({...photoDefaults,...bad})).toBeNull();
  }
});

it('includes twenty-two genuinely different typefaces in rendered attachments',async()=>{
  const fonts=Object.values(bannerFontGroups).flatMap(group=>Object.keys(group)) as BannerFont[];
  const artwork={...base,layers:[
    {kind:'text',x:3,y:10,width:95,height:65,color:'#ffffff',opacity:100,text:'Welcome Aa 123!'},
  ]};
  const renders=await Promise.all(fonts.map(font=>renderAnnouncementArtwork({...artwork,layers:[
    {...artwork.layers[0],typography:{...bannerTextDefaults,font,fontSize:36}},
  ]},{title:''})));
  const outputs=new Set(renders.map(result=>Buffer.from(result.bytes).toString('base64')));
  expect(fonts.length).toBe(25);
  expect(outputs.size).toBe(fonts.length);
});


it('bundles a local browser face and bounded Worker atlas for every picker family',async()=>{
  const fonts=Object.values(bannerFontGroups).flatMap(group=>Object.keys(group));
  const dir=resolve(import.meta.dirname,'../src/assets/banner-fonts');
  const workerDir=resolve(import.meta.dirname,'../worker/lib/announcement-font-data');
  const css=await readFile(resolve(dir,'faces.css'),'utf8');
  const sizes=await Promise.all([...fonts,'sans-bold','sans-heavy'].map(async name=>{
    const [face,atlas]=await Promise.all([readFile(resolve(dir,name+'.woff2')),readFile(resolve(workerDir,name+'.ts'))]);
    expect(face.subarray(0,4).toString()).toBe('wOF2');
    expect(css).toContain('url("./'+name+'.woff2")');
    expect(atlas.subarray(0,120).toString()).toContain('Generated');
    return [face.byteLength,atlas.byteLength] as const;
  }));
  expect(css).not.toMatch(/https?:/);
  expect(sizes.reduce((sum,[web])=>sum+web,0)).toBeLessThan(650_000);
  expect(sizes.reduce((sum,[,atlas])=>sum+atlas,0)).toBeLessThan(3_100_000);
  const detailFaces=['sans','sans-bold','sans-heavy','spartan','greatvibes','archivo','anton','bungee','caveat','barlow'];
  const detail=await Promise.all(detailFaces.map(name=>readFile(resolve(workerDir,name+'-display.ts'))));
  expect(detail.reduce((sum,file)=>sum+file.byteLength,0)).toBeLessThan(1_000_000);

});

it('interpolates enlarged photograph detail without transparent RGB halos',()=>{
  const photo={width:2,height:1,rgba:Uint8Array.of(255,0,0,255,0,0,255,0)};
  const middle:number[][]=[];
  paintPhoto((x,y,ink,opacity)=>{if(y===0)middle[x]=[...ink,opacity];},photo,0,0,4,1,{...photoDefaults,fit:'stretch'},4,1);
  expect(middle[0]).toEqual([255,0,0,1]);
  expect(middle[1]).toEqual([255,0,0,.75]);
  expect(middle[2]).toEqual([255,0,0,.25]);
  expect(middle[3]).toBeUndefined();
  const opaque={...photo,rgba:Uint8Array.of(255,0,0,255,0,0,255,255)};
  const colors:number[][]=[];
  paintPhoto((x,y,ink)=>{if(y===0)colors[x]=[...ink];},opaque,0,0,4,1,{...photoDefaults,fit:'stretch'},4,1);
  expect(colors).toEqual([[255,0,0],[191,0,64],[64,0,191],[0,0,255]]);
});

it('uses a 256px Discord source for the 160px portrait on the default 720×320 canvas',()=>{
  expect(bannerAvatarSize({...defaultAnnouncementArtwork,avatar:photoDefaults})).toBe(256);
  expect(bannerAvatarSize({...defaultAnnouncementArtwork,avatar:{...photoDefaults,zoom:200}})).toBe(512);
  expect(bannerAvatarSize({...defaultAnnouncementArtwork,width:320,height:180,avatar:photoDefaults})).toBe(128);
});

it('reflects native Noto Sans Regular, Bold and Heavy weights with blended glyph contours',async()=>{
  const settings={...base,layers:[{kind:'text',x:2,y:2,width:90,height:80,color:'#ffffff',opacity:100,text:'Aster join'}]};
  const rendered=await Promise.all([400,700,900].map(async fontWeight=>{
    const result=await renderAnnouncementArtwork({...settings,layers:[
      {...settings.layers[0],typography:{...bannerTextDefaults,font:'sans',fontSize:54,fontWeight}},
    ]},{title:''});
    const image=(await decodeBannerWebp(result.bytes))!;
    const values=Array.from({length:image.width*image.height},(_,i)=>image.rgba[i*4]);
    return {area:values.reduce((sum,val)=>sum+val,0)/255,tones:new Set(values.filter(value=>value>0&&value<255)).size};
  }));
  expect(rendered[1].area).toBeGreaterThan(rendered[0].area*1.15);
  expect(rendered[2].area).toBeGreaterThan(rendered[1].area);
  expect(rendered.every(result=>result.tones>50)).toBe(true);
});


it('decodes small indexed PNG avatars with transparent palette entries',async()=>{
  const bytes=Uint8Array.from(atob('iVBORw0KGgoAAAANSUhEUgAAAAIAAAABAQMAAADO7O3JAAAABlBMVEX/AAAAAP9sof2OAAAAAnRSTlP/AOW3MEoAAAAKSURBVHicY3AAAABCAEEpN/TvAAAAAElFTkSuQmCC'),c=>c.charCodeAt(0));
  expect(Array.from((await decodeBannerPng(bytes))!.rgba)).toEqual([255,0,0,255,0,0,255,0]);
});

it('ships a real 720×320 WebP with the photo and saturated lettering intact',async()=>{
  const source={width:256,height:256,rgba:new Uint8Array(256*256*4)};
  for(let y=0;y<256;y++)for(let x=0;x<256;x++){
    source.rgba.set(x<128?[27,138,92,255]:[180,37,51,255],(y*256+x)*4);
  }
  const card={...defaultAnnouncementArtwork,edge:'none' as const,foreground:'#f4ca3a',
    avatar:{...photoDefaults,radius:100},titleStyle:{...bannerTextDefaults,font:'archivo' as const,fontSize:45}};
  const rendered=await renderAnnouncementArtwork(card,{title:'Welcome',avatar:source});
  expect(rendered.contentType).toBe('image/webp');
  const Module=WebAssembly.Module as unknown as {new(bytes:Uint8Array):WebAssembly.Module};
  const decoderModule=new Module(Uint8Array.from(await readFile(
    resolve(import.meta.dirname,'../node_modules/@jsquash/webp/codec/dec/webp_dec.wasm'))));
  const decoder=await createDecoder({noInitialRun:true,instantiateWasm(imports:WebAssembly.Imports,done:(instance:WebAssembly.Instance)=>void){
    const instance=new WebAssembly.Instance(decoderModule,imports); done(instance); return instance.exports;
  }});
  const decoded=decoder.decode(Uint8Array.from(rendered.bytes))!;
  expect([decoded.width,decoded.height]).toEqual([720,320]);
  const pixel=(x:number,y:number)=>Array.from(decoded.data.slice((y*720+x)*4,(y*720+x)*4+4));
  expect(pixel(96,160)[1]).toBeGreaterThan(120);
  expect(pixel(140,160)[0]).toBeGreaterThan(165);
  expect(decoded.data.some((v:number,i:number)=>i%4===0&&v>230&&decoded.data[i+1]>175&&decoded.data[i+2]<95)).toBe(true);
});
