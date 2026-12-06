import sans from './announcement-font-data/sans';
import serif from './announcement-font-data/serif';
import mono from './announcement-font-data/mono';
import manrope from './announcement-font-data/manrope';
import space from './announcement-font-data/space';
import oswald from './announcement-font-data/oswald';
import baskerville from './announcement-font-data/baskerville';
import playfair from './announcement-font-data/playfair';
import pacifico from './announcement-font-data/pacifico';
import { photoBrightness, type BannerTypography, type PhotoStyle } from '../../shared/announcement-design';
import type { BannerRaster } from './announcement-png-input';

type Ink = readonly number[];
export type Paint = (x:number,y:number,ink:Ink,opacity:number)=>void;
type Glyph = [number,number,number,number,number,number];
const fonts = {sans,serif,mono,manrope,space,oswald,baskerville,playfair,pacifico};
const cache: Partial<Record<keyof typeof fonts,Promise<{map:Record<string,Glyph>; mask:Uint8Array}>>> = {};
const color = (hex:string) => [parseInt(hex.slice(1,3),16),parseInt(hex.slice(3,5),16),parseInt(hex.slice(5),16)];

export function radiusAlpha(x:number,y:number,w:number,h:number,r:number) {
  if(x<0||y<0||x>=w||y>=h)return 0;
  r=Math.min(r,w/2,h/2);
  if(!r)return 1;
  const dx=Math.max(0,r-x-.5,x+.5-w+r),dy=Math.max(0,r-y-.5,y+.5-h+r);
  return dx===0||dy===0 ? 1 : Math.min(1,Math.max(0,r+.5-Math.sqrt(dx*dx+dy*dy)));
}

// Edge-clamped separable blur keeps work O(source pixels), independent of radius.
// Filtering premultiplied color avoids dark halos around transparent artwork.
function boxBlur(input:Uint8Array, output:Uint8Array, width:number, height:number, radius:number, horizontal:boolean) {
  if(!radius){output.set(input);return;}
  const length=horizontal?width:height, lines=horizontal?height:width;
  const step=horizontal?4:4*width, nextLine=horizontal?4*width:4;
  const divisor=radius*2+1, last=length-1;
  for(let line=0;line<lines;line++){
    const start=line*nextLine;
    let r=input[start]*(radius+1), g=input[start+1]*(radius+1), b=input[start+2]*(radius+1), a=input[start+3]*(radius+1);
    for(let n=1;n<=radius;n++){
      const i=start+Math.min(last,n)*step;
      r+=input[i];g+=input[i+1];b+=input[i+2];a+=input[i+3];
    }
    for(let pos=0;pos<length;pos++){
      const i=start+pos*step;
      output[i]=Math.round(r/divisor);output[i+1]=Math.round(g/divisor);output[i+2]=Math.round(b/divisor);output[i+3]=Math.round(a/divisor);
      const leave=start+Math.max(0,pos-radius)*step, enter=start+Math.min(last,pos+radius+1)*step;
      r+=input[enter]-input[leave];g+=input[enter+1]-input[leave+1];b+=input[enter+2]-input[leave+2];a+=input[enter+3]-input[leave+3];
    }
  }
}

function adjustPhoto(image:BannerRaster, style:PhotoStyle, w:number,h:number,zw:number,zh:number) {
  const brightness=photoBrightness(style), contrast=(style.contrast??100)/100, saturation=(style.saturation??100)/100;
  if(!(style.blur??0)&&brightness===1&&contrast===1&&saturation===1)return image;
  // Tiny layers should not repeatedly process the whole source photo. Bound filter work
  // by the visible canvas area, not the source size or its aspect ratio.
  const scale=Math.min(1,Math.sqrt(Math.min(200_000,4*w*h)/(image.width*image.height)));
  const width=Math.max(1,Math.round(image.width*scale)),height=Math.max(1,Math.round(image.height*scale));
  const pixels=new Uint8Array(width*height*4), clamp=(n:number)=>Math.max(0,Math.min(255,n));
  if (width===image.width&&height===image.height) pixels.set(image.rgba);
  else for(let y=0;y<height;y++){
    const sy=Math.floor(y*image.height/height)*image.width;
    for(let x=0;x<width;x++){
      const offset=(sy+Math.floor(x*image.width/width))*4, i=(y*width+x)*4;
      pixels[i]=image.rgba[offset];pixels[i+1]=image.rgba[offset+1];pixels[i+2]=image.rgba[offset+2];pixels[i+3]=image.rgba[offset+3];
    }
  }
  // Convert the canvas-pixel amount to source space. Two box passes approximate Gaussian blur.
  const radius=(style.blur??0)*1.2;
  const rx=Math.min(40,Math.round(radius*width/zw)), ry=Math.min(40,Math.round(radius*height/zh));
  if(rx||ry){
    for(let i=0;i<pixels.length;i+=4){
      const alpha=pixels[i+3]/255;
      if(alpha<1){pixels[i]*=alpha;pixels[i+1]*=alpha;pixels[i+2]*=alpha;}
    }
    const scratch=new Uint8Array(pixels.length);
    for(let pass=0;pass<2;pass++){
      boxBlur(pixels,scratch,width,height,rx,true);
      boxBlur(scratch,pixels,width,height,ry,false);
    }
  }
  for(let i=0;i<pixels.length;i+=4){
    const alpha=pixels[i+3];if(!alpha)continue;
    const inverse=(rx||ry)?255/alpha:1;
    let r=pixels[i]*inverse,g=pixels[i+1]*inverse,b=pixels[i+2]*inverse;
    if(saturation!==1){
      const light=.213*r+.715*g+.072*b;
      r=clamp(light+(r-light)*saturation);g=clamp(light+(g-light)*saturation);b=clamp(light+(b-light)*saturation);
    }
    if(contrast!==1){r=clamp(127.5+(r-127.5)*contrast);g=clamp(127.5+(g-127.5)*contrast);b=clamp(127.5+(b-127.5)*contrast);}
    pixels[i]=Math.round(clamp(r*brightness));pixels[i+1]=Math.round(clamp(g*brightness));pixels[i+2]=Math.round(clamp(b*brightness));
  }
  return {width,height,rgba:pixels};
}

export function paintPhoto(paint:Paint,image:BannerRaster,x:number,y:number,w:number,h:number,style:PhotoStyle,clipW:number,clipH:number) {
  if(w<=0||h<=0||!style.opacity)return;
  const a=style.rotation*Math.PI/180, c=Math.cos(a), s=Math.sin(a);
  const cw=w/2,ch=h/2;
  const mx=Math.abs(c)*cw+Math.abs(s)*ch,my=Math.abs(s)*cw+Math.abs(c)*ch;
  const divisor=style.fit==='contain'?Math.min(w/image.width,h/image.height):Math.max(w/image.width,h/image.height);
  const zw=(style.fit==='stretch'?w:image.width*divisor)*style.zoom/100;
  const zh=(style.fit==='stretch'?h:image.height*divisor)*style.zoom/100;
  const left=(w-zw)*style.focalX/100, top=(h-zh)*style.focalY/100;
  const b=style.borderWidth, border=color(style.borderColor), opacity=style.opacity/100;
  const ink=[0,0,0], adjusted=adjustPhoto(image,style,w,h,zw,zh), source=adjusted.rgba;
  if(!style.rotation&&!style.radius&&!style.corners&&!b&&Number.isInteger(x)&&Number.isInteger(y)){
    const xmap=Int32Array.from({length:w},(_,i)=>Math.floor((i-left)*adjusted.width/zw));
    for(let yy=Math.max(0,-y);yy<Math.min(h,clipH-y);yy++){
      const sy=Math.floor((yy-top)*adjusted.height/zh);
      if(sy<0||sy>=adjusted.height)continue;
      for(let xx=Math.max(0,-x);xx<Math.min(w,clipW-x);xx++){
        const sx=xmap[xx];if(sx<0||sx>=adjusted.width)continue;
        const p=(sy*adjusted.width+sx)*4;
        if(!source[p+3])continue;
        ink[0]=source[p];ink[1]=source[p+1];ink[2]=source[p+2];
        paint(x+xx,y+yy,ink,opacity*source[p+3]/255);
      }
    }
    return;
  }

  for(let iy=Math.max(0,Math.floor(y+ch-my));iy<Math.min(clipH,Math.ceil(y+ch+my));iy++) {
    for(let ix=Math.max(0,Math.floor(x+cw-mx));ix<Math.min(clipW,Math.ceil(x+cw+mx));ix++) {
      const dx=ix-x-cw, dy=iy-y-ch;
      const xx=dx*c+dy*s+cw, yy=-dx*s+dy*c+ch;
      const corner=yy<h/2?(xx<w/2?0:1):(xx<w/2?3:2);
      const radius=style.corners?.[corner]??style.radius;
      const alpha=radiusAlpha(xx,yy,w,h,radius)*opacity;
      if(alpha<=0)continue;
      if(b && radiusAlpha(xx-b,yy-b,w-2*b,h-2*b,Math.max(0,radius-b))===0) {
        paint(ix,iy,border,alpha);continue;
      }
      const sx=Math.floor((xx-left)*adjusted.width/zw),sy=Math.floor((yy-top)*adjusted.height/zh);
      if(sx<0||sy<0||sx>=adjusted.width||sy>=adjusted.height)continue;
      const p=(sy*adjusted.width+sx)*4;
      ink[0]=source[p]; ink[1]=source[p+1]; ink[2]=source[p+2];
      if(source[p+3])paint(ix,iy,ink,alpha*source[p+3]/255);
    }
  }
}

async function loadFont(font:keyof typeof fonts) {
  return await (cache[font] ??= (async()=>{
    const gzip=Uint8Array.from(atob(fonts[font]),c=>c.charCodeAt(0));
    const uncompressed=await new Response(new Response(gzip).body!.pipeThrough(new DecompressionStream('gzip'))).arrayBuffer();
    const size=new DataView(uncompressed).getUint32(0);
    return {map:JSON.parse(new TextDecoder().decode(new Uint8Array(uncompressed,4,size))) as Record<string,Glyph>,mask:new Uint8Array(uncompressed,4+size)};
  })());
}

export async function paintBannerText(paint:Paint,input:string,box:{x:number;y:number;w:number;h:number},foreground:Ink,
  style:BannerTypography,align:'left'|'center'|'right',opacity=1) {
  if(box.w<=0||box.h<=0||!input)return;
  const font=await loadFont(style.font==='pixel'?'mono':style.font);
  const fallback=await loadFont('sans');
  const scale=style.fontSize/48, step=style.fontSize*style.leading/100;
  const nfd=(c:string)=>c.normalize('NFD')[0];
  const glyphFont=(c:string)=>(font.map[c]||(!fallback.map[c]&&font.map[nfd(c)]))?font:fallback;
  const find=(c:string, face=glyphFont(c))=>face.map[c]??face.map[nfd(c)]??fallback.map['?'];
  const advance=(c:string)=>Math.max(1,find(c)[0]*scale/64+style.tracking);
  const text=(style.casing==='uppercase'?input.toUpperCase():style.casing==='lowercase'?input.toLowerCase():input).normalize('NFC').slice(0,700);
  const max=Math.max(1,Math.floor((box.h-style.fontSize)/step)+1);
  const lines: string[][]=[];
  const widths:number[]=[];
  let full=false;
  for(const paragraph of text.split('\n')) {
    if(full)break;
    let line:string[]=[], span=0;
    for(const word of paragraph.match(/[^\s]+\s*|\s+/gu) ?? []) {
      const chars=Array.from(word), w=chars.reduce((sum,c)=>sum+advance(c),0);
      if(style.wrap && line.length && span+w>box.w) {
        lines.push(line);widths.push(span);
        if(lines.length===max){full=true;break;}
        line=[];span=0;
      }
      for(const c of chars) {
        const next=advance(c);
        if(span+next > box.w) {
          if(!style.wrap){full=true;break;}
          if(line.length){lines.push(line);widths.push(span);if(lines.length===max){full=true;break;}line=[];span=0;}
        }
        line.push(c);span+=next;
      }
      if(full)break;
    }
    if(lines.length<max){lines.push(line);widths.push(span);}
    if(lines.length===max)full=true;
  }
  if(full && lines.length && widths.at(-1)! > box.w-advance('…')) {
    const last=lines.length-1;
    while(lines[last].length && widths[last]+advance('…')>box.w) widths[last]-=advance(lines[last].pop()!);
    lines[last].push('…');widths[last]+=advance('…');
  }
  const stride=box.w, mask=new Uint8Array(stride*box.h);
  const put=(x:number,y:number,alpha:number)=>{
    if(x>=0&&x<box.w&&y>=0&&y<box.h){const p=y*stride+x;if(alpha>mask[p])mask[p]=alpha;}
  };
  for(let l=0;l<lines.length;l++) {
    let x=align==='right'?box.w-widths[l]:align==='center'?(box.w-widths[l])/2:0;
    const baseline=(box.h-style.fontSize-(lines.length-1)*step)/2+style.fontSize*.82+l*step;
    for(const c of lines[l]) {
      const face=glyphFont(c), glyph=face.map[c]??face.map[nfd(c)];
      const [,lx,ly,w,h,offset]=glyph??fallback.map['?'];
      const glyphMask=(glyph?face:fallback).mask;
      for(let gy=0;gy<Math.ceil(h*scale);gy++)for(let gx=0;gx<Math.ceil(w*scale);gx++) {
        const px=Math.floor(gx/scale),py=Math.floor(gy/scale);
        if(px>=w||py>=h)continue;
        const value=glyphMask[offset+py*w+px]; if(!value)continue;
        const fx=Math.round(x+lx*scale+gx+(style.italic?Math.max(0,-(ly*scale+gy))*.21:0));
        const fy=Math.round(baseline+ly*scale+gy);
        const fat=Math.max(0,Math.round((style.fontWeight-400)*style.fontSize/11000));
        put(fx,fy,value);for(let t=1;t<=fat;t++)put(fx+t,fy,value);
      }
      x+=advance(c);
    }
  }
  const stroke=color(style.outlineColor),shadow=color(style.shadowColor);
  const get=(x:number,y:number)=>x>=0&&x<box.w&&y>=0&&y<box.h?mask[y*stride+x]:0;
  if(style.shadowOpacity) for(let y=0;y<box.h;y++)for(let x=0;x<box.w;x++) {
    const blur=style.shadowBlur, sx=x-style.shadowX,sy=y-style.shadowY;
    const m=blur?(get(sx,sy)*3+get(sx-blur,sy)+get(sx+blur,sy)+get(sx,sy-blur)+get(sx,sy+blur))/7:get(sx,sy);
    if(m)paint(box.x+x,box.y+y,shadow,m*opacity*style.shadowOpacity/25500);
  }
  if(style.outline) for(let y=0;y<box.h;y++)for(let x=0;x<box.w;x++) {
    const r=style.outline, m=Math.max(get(x-r,y),get(x+r,y),get(x,y-r),get(x,y+r),get(x-r,y-r),get(x+r,y-r),get(x-r,y+r),get(x+r,y+r));
    if(m>get(x,y))paint(box.x+x,box.y+y,stroke,m*opacity/255);
  }
  for(let y=0;y<box.h;y++)for(let x=0;x<box.w;x++){const m=mask[y*stride+x];if(m)paint(box.x+x,box.y+y,foreground,m*opacity/255);}
}
