import { readFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import createDecoder from '@jsquash/webp/codec/dec/webp_dec.js';
import { expect, it } from 'vitest';
import { defaultAnnouncementArtwork } from '../shared/announcement-artwork';
import { bannerTextDefaults, photoDefaults } from '../shared/announcement-design';
import { renderAnnouncementArtwork } from '../worker/lib/announcement-artwork';
import { measureBannerText } from '../worker/lib/announcement-design-render';
import { decodeBannerPng } from '../worker/lib/announcement-png-input';

const titleStyle={...bannerTextDefaults,fontSize:54,fontWeight:900,leading:100};
const subtitleStyle={...bannerTextDefaults,fontSize:20,fontWeight:700,leading:100,tracking:1};
const card={...defaultAnnouncementArtwork,layout:'text-only',background:'#000000',edge:'none',format:'png',textAlign:'center',
  titleColor:'#f04030',subtitleColor:'#20e0f0',textOrder:'subtitle-first',textGap:8,titleStyle,subtitleStyle} as const;
const title='Chase',subtitle='WELCOME';
const rgbBounds=(data:Uint8Array,w:number,h:number,channel:'title'|'subtitle')=>{
  let left=w,right=0,top=h,bottom=0,pixels=0;
  for(let y=0;y<h;y++)for(let x=0;x<w;x++){
    const n=(y*w+x)*4;
    const trueHue=channel==='title'?data[n]>120&&data[n+1]<110&&data[n+2]<100:
      data[n]<100&&data[n+1]>120&&data[n+2]>120;
    if(trueHue){pixels++;left=Math.min(left,x);right=Math.max(right,x);top=Math.min(top,y);bottom=Math.max(bottom,y);}
  }
  return {left,right,top,bottom,pixels};
};

it('sets preset line boxes from configured leading and uses stable font baselines',async()=>{
  const capital=await measureBannerText('CHASE',500,160,titleStyle);
  const mixed=await measureBannerText('Chase',500,160,titleStyle);
  const eyebrow=await measureBannerText('WELCOME',500,160,subtitleStyle);
  expect([capital.height,eyebrow.height]).toEqual([54,20]);
  expect(capital.baseline).toBe(mixed.baseline);
  expect(capital.baseline).toBeCloseTo(47.952,2);
  expect((await measureBannerText('line one\nline two',500,160,subtitleStyle)).height).toBe(40);
});

it('places the 720×320 eyebrow and title at browser line-box coordinates with independent colors',async()=>{
  const rendered=await renderAnnouncementArtwork(card,{title,subtitle});
  const decoded=(await decodeBannerPng(rendered.bytes))!;
  const first=rgbBounds(decoded.rgba,720,320,'subtitle'),second=rgbBounds(decoded.rgba,720,320,'title');
  // Reference from an isolated 720×320 Chromium fixture using the bundled faces,
  // 20/54px type, 100% leading and an 8px gap. Subpixel hinting may differ one pixel.
  const matches=(ink:ReturnType<typeof rgbBounds>,ref:number[])=>{
    const actual=[ink.left,ink.top,ink.right,ink.bottom];
    expect(actual.every((value,index)=>Math.abs(value-ref[index])<=2)).toBe(true);
  };
  matches(first,[306,121,410,135]);
  matches(second,[280,154,440,195]);
  expect(Math.abs(first.pixels-733)/733).toBeLessThan(.1);
  expect(Math.abs(second.pixels-3227)/3227).toBeLessThan(.05);
});

it.each([false,true])('keeps text and avatar pixels lossless on standard WebP (blurred photo = %s)',async blur=>{
  const fixture={width:4,height:4,rgba:Uint8Array.from({length:16*4},(_,i)=>[24,133,211,255][i%4])};
  const background=blur?{width:480,height:360,rgba:new Uint8Array(480*360*4)}:undefined;
  if(background)for(let y=0;y<360;y++)for(let x=0;x<480;x++){
    const shade=(x*3+y*5)%140;
    background.rgba.set([shade,shade+42,110+(Math.imul(x+3,y+7)>>>4)%115,255],(y*480+x)*4);
  }
  const art={...card,layout:'left' as const,avatar:{...photoDefaults,radius:100},
    ...(blur?{backgroundImage:{...photoDefaults,assetId:'fixture-photo',blur:12,darken:22,overlayColor:'#000000',overlayOpacity:0}}:{})};
  const inputs={avatar:fixture,background,title,subtitle};
  const out=await renderAnnouncementArtwork({...art,format:'webp'},inputs);
  expect(Buffer.from(out.bytes).toString('ascii',8,16)).toBe('WEBPVP8L');
  const Module=WebAssembly.Module as unknown as {new(bytes:Uint8Array):WebAssembly.Module};
  const wasm=new Module(Uint8Array.from(await readFile(resolve(import.meta.dirname,'../node_modules/@jsquash/webp/codec/dec/webp_dec.wasm'))));
  const decoder=await createDecoder({noInitialRun:true,instantiateWasm(imports:WebAssembly.Imports,done:(i:WebAssembly.Instance)=>void){
    const instance=new WebAssembly.Instance(wasm,imports);done(instance);return instance.exports;
  }});
  const rgba=decoder.decode(Uint8Array.from(out.bytes))!.data;
  const png=await renderAnnouncementArtwork(art,inputs);
  const expected=(await decodeBannerPng(png.bytes))!.rgba;
  expect(Buffer.from(rgba).equals(Buffer.from(expected))).toBe(true);
  expect(out.bytes.length).toBeLessThan(150_000);
});
