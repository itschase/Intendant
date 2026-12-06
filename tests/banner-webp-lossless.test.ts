import {expect,it} from 'vitest';
import {renderAnnouncementArtwork} from '../worker/lib/announcement-artwork';
import {encodeAnnouncementWebp} from '../worker/lib/announcement-webp';
import {defaultAnnouncementArtwork} from '../shared/announcement-artwork';
import {bannerFontLabels,bannerTextDefaults,type BannerFont} from '../shared/announcement-design';
import {measureBannerText} from '../worker/lib/announcement-design-render';
import {decodeBannerWebp} from './banner-webp-helpers';

it('keeps native large-title masks and preserves all RGBA bytes on photographic banners',async()=>{
  const width=900,height=450;
  const rgba=new Uint8Array(32*32*4);
  for(let i=0;i<rgba.length;i+=4){rgba.set([40+i%85,60+i%93,100+i%77,255],i);}
  const input={title:'Chase',background:{width:32,height:32,rgba}};
  for(const font of ['oswald','saira','anton','caveat','baskerville','pacifico'] as const){
    const titleStyle={...bannerTextDefaults,font,fontSize:103,fontWeight:400,shadowOpacity:0};
    const settings={...defaultAnnouncementArtwork,width,height,layout:'text-only',canvasRadius:34,titleStyle};
    const plan=await measureBannerText('Chase',700,220,titleStyle);
    expect(plan.glyphLines[0].every(g=>g.density===144)).toBe(true);
    let original:Uint8Array|undefined;
    const web=(await renderAnnouncementArtwork(settings,input,(rows,w,h,hasAlpha)=>{
      expect(hasAlpha).toBe(true);
      original=new Uint8Array(w*h*4);
      for(let y=0;y<h;y++)original.set(rows.subarray(y*(w*4+1)+1,(y+1)*(w*4+1)),y*w*4);
      return encodeAnnouncementWebp(rows,w,h,hasAlpha);
    })).bytes;
    expect(Buffer.from(web).subarray(8,16).toString()).toBe('WEBPVP8L');
    const decoded=await decodeBannerWebp(web);
    expect([decoded.width,decoded.height]).toEqual([width,height]);
    expect(Buffer.compare(Buffer.from(decoded.rgba),Buffer.from(original!))).toBe(0);
    expect(decoded.rgba[3]).toBe(0);
    expect(decoded.rgba.some((value,i)=>i%4===3&&value>0&&value<255)).toBe(true);
  }
});

it('preserves a high-entropy canvas without falling back when output exceeds the old 512 KiB cap',async()=>{
  const width=1200,height=500,stride=width*4+1;
  const rows=new Uint8Array(stride*height);
  let state=0x27d4eb2d;
  for(let y=0;y<height;y++)for(let x=0;x<width*4;x++){
    state^=state<<13;state^=state>>>17;state^=state<<5;
    rows[y*stride+1+x]=state&255;
  }
  const web=await encodeAnnouncementWebp(rows,width,height,true);
  expect(web.length).toBeGreaterThan(512*1024);
  expect(web.length).toBeLessThan(3*1024*1024);
  const decoded=await decodeBannerWebp(web);
  for(let y=0;y<height;y++){
    expect(Buffer.compare(Buffer.from(decoded.rgba.subarray(y*width*4,(y+1)*width*4)),Buffer.from(rows.subarray(y*stride+1,(y+1)*stride)))).toBe(0);
  }
});

it('rasterizes every offered font in a headline and a smaller line',async()=>{
  for(const font of Object.keys(bannerFontLabels) as BannerFont[]){
    for(const fontSize of [20,103]){
      const titleStyle={...bannerTextDefaults,font,fontSize,shadowOpacity:0,outline:0};
      const title='Chase';
      const rendered=await renderAnnouncementArtwork({...defaultAnnouncementArtwork,width:560,height:300,
        layout:'text-only',edge:'none',background:'#000000',foreground:'#ffffff',titleStyle},{title});
      const {rgba}=await decodeBannerWebp(rendered.bytes);
      expect(rgba.some((value,i)=>i%4===0&&value>200),font+' at '+fontSize+'px').toBe(true);
      if(font==='pixel')continue;
      const plan=await measureBannerText(title,510,200,titleStyle);
      expect(plan.glyphLines[0].every(g=>g.density===(fontSize===103?144:48)),font+' at '+fontSize+'px').toBe(true);
    }
  }
});
