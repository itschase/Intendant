import { expect, it } from 'vitest';
import { defaultAnnouncementArtwork, parseAnnouncementArtwork } from '../shared/announcement-artwork';
import { bannerTextDefaults } from '../shared/announcement-design';
import { renderAnnouncementArtwork } from '../worker/lib/announcement-artwork';
import { decodeBannerWebp } from './banner-webp-helpers';

const settings={...defaultAnnouncementArtwork,format:'webp' as const,width:320,height:180,layout:'text-only' as const,
  background:'#000000',foreground:'#ffffff',accent:'#ff0000',edge:'bottom' as const,
  titleStyle:{...bannerTextDefaults,fontSize:40,fontWeight:900},subtitleStyle:{...bannerTextDefaults,fontSize:16}};

it('removes or blends only the accent edge in the generated attachment',async()=>{
  const sample={title:'Member',subtitle:'Welcome'};
  for(const [accentOpacity,red] of [[0,0],[50,128],[100,255]]) {
    const result=await renderAnnouncementArtwork({...settings,accentOpacity},sample);
    const bitmap=await decodeBannerWebp(result.bytes);
    expect(bitmap).not.toBeNull();
    const bottom=(179*320+160)*4;
    expect([...bitmap!.rgba.slice(bottom,bottom+4)]).toEqual([red,0,0,255]);
  }
  expect(parseAnnouncementArtwork({...settings,accentOpacity:101})).toBeNull();
});

it('moves the small line above the name without changing text sizing or hiding it',async()=>{
  const sample={title:'Member',subtitle:'Welcome'};
  async function metrics(textOrder:'title-first'|'subtitle-first') {
    const file=await renderAnnouncementArtwork({...settings,textOrder,textAlign:'center',verticalAlign:'top',textGap:8,inset:18},sample);
    const image=await decodeBannerWebp(file.bytes);
    const rows=Array.from({length:150},(_,y)=>Array.from({length:320},(_,x)=>image!.rgba[(y*320+x)*4] >= 192).filter(Boolean).length);
    return {first:rows.findIndex(n=>n>0),widest:rows.indexOf(Math.max(...rows)),pixels:rows.reduce((a,b)=>a+b,0)};
  }
  const normal=await metrics('title-first'), inverted=await metrics('subtitle-first');
  expect(inverted.widest).toBeGreaterThan(normal.widest+10);
  expect(inverted.pixels).toBe(normal.pixels);
});
