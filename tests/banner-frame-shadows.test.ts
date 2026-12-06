import { expect, it } from 'vitest';
import { defaultAnnouncementArtwork, parseAnnouncementArtwork } from '../shared/announcement-artwork';
import { parseBannerPhoto, photoDefaults, photoShadowDefaults } from '../shared/announcement-design';
import { renderAnnouncementArtwork } from '../worker/lib/announcement-artwork';
import { decodeBannerPng } from '../worker/lib/announcement-png-input';

const base={...defaultAnnouncementArtwork,width:320,height:180,layout:'text-only',format:'png',background:'#202020',accent:'#00ff00',edge:'none'} as const;
const visiblePhoto={width:1,height:1,rgba:Uint8Array.of(25,120,210,255)};
async function pixels(settings:unknown,input:Parameters<typeof renderAnnouncementArtwork>[1]={title:''}) {
  const result=await renderAnnouncementArtwork(settings,input);
  expect(result.contentType).toBe('image/png');
  const png=(await decodeBannerPng(result.bytes))!;
  return (x:number,y:number)=>Array.from(png.rgba.slice((y*320+x)*4,(y*320+x)*4+4));
}
const avatarLayer={kind:'avatar',x:25,y:25,width:25,height:40,color:'#000000',opacity:100} as const;

it('paints a translucent inward round frame without painting the prior accent or fading antialiased corners twice',async()=>{
  const pixel=await pixels({...base,canvasRadius:40,edge:'frame',frame:{width:8,color:'#ff0000',opacity:50}});
  expect(pixel(0,0)[3]).toBe(0);
  expect(pixel(160,3)).toEqual([144,16,16,255]);
  expect(pixel(160,12)).toEqual([32,32,32,255]);
  expect(pixel(0,90)).toEqual([144,16,16,255]);
  const corners=Array.from({length:40*40},(_,index)=>pixel(index%40,Math.floor(index/40)));
  expect(corners.some(p=>p[3]>0&&p[3]<255&&p[0]===144&&p[1]===16)).toBe(true);
  expect(corners.every(p=>p[1]<=p[0])).toBe(true);
});

it('keeps legacy accent frames when the new frame is absent or invisible, and rounds the inner contour',async()=>{
  const pixel=await pixels({...base,canvasRadius:38,edge:'frame',frame:{width:8,color:'#ff0000',opacity:0}});
  expect(pixel(160,1)).toEqual([0,255,0,255]);
  expect(pixel(160,5)).toEqual([32,32,32,255]);
  expect(pixel(0,0)[3]).toBe(0);
  expect(pixel(18,12)).toEqual([32,32,32,255]);
});

it('paints the custom photo border and shadow as separate sublayers using independent opacity, colors, offsets and corners',async()=>{
  const pixel=await pixels({...base,layers:[{...avatarLayer,photo:{...photoDefaults,corners:[24,0,0,0],borderWidth:4,borderColor:'#ffffff',borderOpacity:50,
    shadow:{...photoShadowDefaults,color:'#ff0000',opacity:50,x:12,y:0,spread:4,blur:0}}}]},{title:'',avatar:visiblePhoto});
  expect(pixel(120,80)).toEqual([25,120,210,255]);
  expect(pixel(80,80)).toEqual([144,144,144,255]);
  expect(pixel(81,46)).toEqual([32,32,32,255]);
  expect(pixel(171,80)).toEqual([144,16,16,255]);
  expect(pixel(180,80)).toEqual([32,32,32,255]);
});

it('blurs a negative-spread avatar shadow behind the photo frame and clips it at fully transparent canvas corners',async()=>{
  const style={...photoDefaults,rotation:0,radius:12,
    shadow:{...photoShadowDefaults,color:'#ff0000',opacity:75,x:12,y:0,spread:-4,blur:10}};
  const pixel=await pixels({...base,canvasRadius:35,layers:[
    {...avatarLayer,photo:style},
    {...avatarLayer,x:0,y:0,width:15,height:30,photo:{...style,rotation:24,shadow:{...style.shadow,x:-8,y:-8}}},
  ]},{title:'',avatar:visiblePhoto});
  const near=pixel(165,80),far=pixel(176,80);
  expect(near[0]).toBeGreaterThan(far[0]);
  expect(far[0]).toBeGreaterThan(32);
  expect(pixel(190,80)).toEqual([32,32,32,255]);
  expect(pixel(0,0)[3]).toBe(0);
  expect(pixel(321-2,179)[3]).toBe(0);
});

it('uses the same shadow and border model for photo layers and uploaded background images',async()=>{
  const photo={...photoDefaults,borderWidth:3,borderColor:'#ffffff',borderOpacity:50,radius:30,
    shadow:{...photoShadowDefaults,color:'#ff0000',opacity:80,blur:0,spread:0,x:10,y:0}};
  const pixel=await pixels({...base,backgroundImage:{...photo,assetId:'back',overlayColor:'#000000',overlayOpacity:0},
    layers:[{...avatarLayer,kind:'image',assetId:'extra',photo:{...photo,radius:4}}]},
    {title:'',background:visiblePhoto,imageLayers:{extra:{width:1,height:1,rgba:Uint8Array.of(10,240,30,255)}}});
  expect(pixel(50,0)).toEqual([144,144,144,255]);
  expect(pixel(120,80)).toEqual([10,240,30,255]);
  expect(pixel(163,80)[0]).toBeGreaterThan(100);
});

it('bounds shadow CPU work and rejects invalid values before rendering',()=>{
  expect(parseBannerPhoto({shadow:{opacity:85}})?.shadow).toEqual({...photoShadowDefaults,opacity:85});
  expect(parseBannerPhoto({shadow:{blur:25}})).toBeNull();
  expect(parseBannerPhoto({shadow:{spread:-17}})).toBeNull();
  expect(parseBannerPhoto({borderOpacity:115})).toBeNull();
  expect(parseAnnouncementArtwork({...base,frame:{width:33,color:'#ffffff',opacity:100}})).toBeNull();
  expect(parseAnnouncementArtwork({...base,frame:{width:3,color:'url(bad)',opacity:100}})).toBeNull();
  const style={...photoDefaults,shadow:{...photoShadowDefaults,opacity:100,blur:24,spread:24}};
  const tiny={...avatarLayer,x:50,y:50,width:1,height:1,photo:style};
  expect(parseAnnouncementArtwork({...base,layers:Array.from({length:10},()=>tiny)})).not.toBeNull();
  expect(parseAnnouncementArtwork({...base,layers:Array.from({length:56},()=>tiny)})).toBeNull();
});
