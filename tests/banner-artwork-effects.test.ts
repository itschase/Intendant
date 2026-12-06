import { expect, it } from 'vitest';
import { bannerFontGroups, bannerTextDefaults, parseBannerBackground, parseBannerPhoto, photoDefaults, type BannerFont } from '../shared/announcement-design';
import { defaultAnnouncementArtwork, parseAnnouncementArtwork } from '../shared/announcement-artwork';
import { renderAnnouncementArtwork } from '../worker/lib/announcement-artwork';
import { decodeBannerPng } from '../worker/lib/announcement-png-input';

const width=320, height=180;
const base={ ...defaultAnnouncementArtwork, width,height,layout:'text-only',edge:'none',format:'png',background:'#000000' } as const;
const background=(color:(x:number)=>number[])=>{
  const rgba=new Uint8Array(width*height*4);
  for(let y=0;y<height;y++) for(let x=0;x<width;x++) rgba.set(color(x),(y*width+x)*4);
  return {width,height,rgba};
};
const photo={...photoDefaults,assetId:'artwork',overlayOpacity:0,overlayColor:'#000000'};
async function pixels(settings:unknown, input:Parameters<typeof renderAnnouncementArtwork>[1]){
  const result=await renderAnnouncementArtwork(settings,input);
  const png=(await decodeBannerPng(result.bytes))!;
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

it('includes nine genuinely different typefaces in rendered attachments',async()=>{
  const fonts=Object.values(bannerFontGroups).flatMap(group=>Object.keys(group)) as BannerFont[];
  const artwork={...base,layers:[
    {kind:'text',x:3,y:10,width:95,height:65,color:'#ffffff',opacity:100,text:'Welcome Aa 123!'},
  ]};
  const renders=await Promise.all(fonts.map(font=>renderAnnouncementArtwork({...artwork,layers:[
    {...artwork.layers[0],typography:{...bannerTextDefaults,font,fontSize:36}},
  ]},{title:''})));
  const outputs=new Set(renders.map(result=>Buffer.from(result.bytes).toString('base64')));
  expect(fonts.length).toBe(9);
  expect(outputs.size).toBe(fonts.length);
});
