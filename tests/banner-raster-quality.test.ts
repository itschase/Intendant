import { expect, it } from 'vitest';
import { defaultAnnouncementArtwork } from '../shared/announcement-artwork';
import { bannerTextDefaults } from '../shared/announcement-design';
import { renderAnnouncementArtwork } from '../worker/lib/announcement-artwork';
import { decodeBannerPng } from '../worker/lib/announcement-png-input';
import { measureBannerText } from '../worker/lib/announcement-design-render';
import { bannerTextEffectMasks } from '../worker/lib/announcement-text-effects';

it('gives text a filled circular outline with no offset copies at thick settings',()=>{
  const width=31,center=15,seed=new Uint8Array(width*width);
  seed[center*width+center]=255;
  const {outer,fill}=bannerTextEffectMasks(seed,width,width,0,5,null);
  const point=(x:number,y:number)=>outer[(center+y)*width+center+x];
  for(let distance=1;distance<=4;distance++){
    expect(point(distance,0)).toBe(255);
    expect(point(0,distance)).toBe(255);
  }
  expect(point(3,4)).toBe(point(0,5));
  expect(point(4,-3)).toBe(point(0,5));
  expect(point(4,4)).toBeGreaterThan(0);
  expect(point(4,5)).toBe(0);
  expect(fill).toEqual(seed);
});

it('blurs text shadows as one continuous falloff rather than remote copies',()=>{
  const width=61,c=30,seed=new Uint8Array(width*width);
  for(let y=c-2;y<=c+2;y++)for(let x=c-2;x<=c+2;x++)seed[y*width+x]=255;
  const {shadow}=bannerTextEffectMasks(seed,width,width,0,0,6);
  const sample=(x:number)=>shadow![c*width+c+x];
  expect(sample(0)).toBeGreaterThan(0);
  for(let i=1;i<23;i++)expect(sample(i)).toBeLessThanOrEqual(sample(i-1));
  expect(sample(6)).toBeGreaterThan(0);
  expect(sample(22)).toBe(0);
});

const width=720,height=320,radius=60,thickness=7,samples=16;
function rounded(x:number,y:number,origin:number,w:number,h:number,r:number){
  if(x<origin||x>=origin+w||y<origin||y>=origin+h)return false;
  const dx=Math.max(0,Math.abs(x-origin-w/2)-(w/2-r));
  const dy=Math.max(0,Math.abs(y-origin-h/2)-(h/2-r));
  return dx*dx+dy*dy<=r*r;
}
function independentCoverage(x:number,y:number){
  let outer=0,inner=0;
  for(let j=0;j<samples;j++)for(let i=0;i<samples;i++){
    const px=x+(i+.5)/samples,py=y+(j+.5)/samples;
    outer+=Number(rounded(px,py,0,width,height,radius));
    inner+=Number(rounded(px,py,thickness,width-2*thickness,height-2*thickness,radius-thickness));
  }
  return {outer:outer/(samples*samples),ring:(outer-inner)/(samples*samples)};
}

it('exports a 7px constant-width concentric frame at every corner, with matching alpha',async()=>{
  const artwork={...defaultAnnouncementArtwork,format:'png',width,height,layout:'text-only',edge:'none',
    canvasRadius:radius,background:'#000000',frame:{width:thickness,color:'#ffffff',opacity:100}};
  const result=await renderAnnouncementArtwork(artwork,{title:''});
  const raster=(await decodeBannerPng(result.bytes))!;
  const pixel=(x:number,y:number)=>raster.rgba.subarray((y*width+x)*4,(y*width+x)*4+4);
  for(let y=0;y<radius+1;y++)for(let x=0;x<radius+1;x++){
    const reference=independentCoverage(x,y);
    const expectedAlpha=Math.round(reference.outer*255),expectedFrame=Math.round(reference.ring*255);
    const first=pixel(x,y);
    // Check a separately computed 16× box-filter reference; 8-bit rounding
    // and finite sample density permit a few fractional coverage levels.
    expect(Math.abs(first[3]-expectedAlpha)).toBeLessThanOrEqual(8);
    expect(Math.abs(Math.round(first[0]*first[3]/255)-expectedFrame)).toBeLessThanOrEqual(8);
    expect(pixel(width-1-x,y)).toEqual(first);
    expect(pixel(x,height-1-y)).toEqual(first);
    expect(pixel(width-1-x,height-1-y)).toEqual(first);
  }
  for(let i=0;i<10;i++){
    expect(pixel(width/2,i)[0]).toBe(i<thickness?255:0);
    expect(pixel(i,height/2)[0]).toBe(i<thickness?255:0);
  }
});

it('renders the reported large uppercase word with smooth thick outline coverage',async()=>{
  const result=await renderAnnouncementArtwork({...defaultAnnouncementArtwork,format:'png',layout:'text-only',edge:'none',
    background:'#000000',foreground:'#ffffff',titleStyle:{...bannerTextDefaults,fontSize:100,fontWeight:900,outline:5,
      outlineColor:'#fe2525',shadowOpacity:75,shadowBlur:7,shadowX:2,shadowY:3,shadowColor:'#283858'}},{title:'CHASE'});
  const data=(await decodeBannerPng(result.bytes))!.rgba;
  const contourTones=new Set<number>();let solid=0;
  for(let i=0;i<data.length;i+=4){
    if(data[i]>data[i+1]*2 && data[i]>20 && data[i+1]<95)contourTones.add(data[i]);
    if(data[i]===255&&data[i+1]===255&&data[i+2]===255)solid++;
  }
  expect(contourTones.size).toBeGreaterThan(50);
  expect(solid).toBeGreaterThan(2000);
});


it('uses high-density masks for large headline letters without changing legacy advances',async()=>{
  const plan=await measureBannerText('CHASE Ч',600,200,{...bannerTextDefaults,fontSize:120,fontWeight:900});
  const source=await measureBannerText('CHASE Ч',600,200,{...bannerTextDefaults,fontSize:60,fontWeight:900});
  expect(plan.glyphLines[0].filter(glyph=>glyph.c!==' ').map(glyph=>glyph.density)).toEqual([144,144,144,144,144,48]);
  expect(plan.widths[0]/source.widths[0]).toBeCloseTo(2,10);
  expect(plan.glyphLines[0][0].info[3]).toBeGreaterThan(source.glyphLines[0][0].info[3]*2.7);
  const face=await measureBannerText('CHASE',600,200,{...bannerTextDefaults,font:'archivo',fontSize:72});
  const script=await measureBannerText('Welcome',600,100,{...bannerTextDefaults,font:'caveat',fontSize:38});
  expect(face.glyphLines[0].every(glyph=>glyph.density===144)).toBe(true);
  expect(script.glyphLines[0].every(glyph=>glyph.density===144)).toBe(true);
});


it('preserves explicit typography opacity on native and legacy text rendering',async()=>{
  const common={...defaultAnnouncementArtwork,format:'png',layout:'text-only',edge:'none',background:'#000000',foreground:'#ffffff'};
  for(const font of ['sans','pixel'] as const){
    const input={title:'HELLO'};
    const transparent=await renderAnnouncementArtwork({...common,titleStyle:{...bannerTextDefaults,font,textOpacity:0}},input);
    const muted=await renderAnnouncementArtwork({...common,titleStyle:{...bannerTextDefaults,font,textOpacity:35}},input);
    const hiddenPixels=(await decodeBannerPng(transparent.bytes))!.rgba;
    const mutedPixels=(await decodeBannerPng(muted.bytes))!.rgba;
    let max=0;
    let hasInk=false;
    for(let i=0;i<mutedPixels.length;i+=4){
      if(mutedPixels[i]>max)max=mutedPixels[i];
      if(hiddenPixels[i]>0)hasInk=true;
    }
    expect(hasInk).toBe(false);
    expect(max).toBe(89);
  }
});
