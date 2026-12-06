import sans from './announcement-font-data/sans';
import serif from './announcement-font-data/serif';
import mono from './announcement-font-data/mono';
import manrope from './announcement-font-data/manrope';
import space from './announcement-font-data/space';
import oswald from './announcement-font-data/oswald';
import baskerville from './announcement-font-data/baskerville';
import playfair from './announcement-font-data/playfair';
import pacifico from './announcement-font-data/pacifico';
import anton from './announcement-font-data/anton';
import archivo from './announcement-font-data/archivo';
import barlow from './announcement-font-data/barlow';
import bungee from './announcement-font-data/bungee';
import saira from './announcement-font-data/saira';
import fraunces from './announcement-font-data/fraunces';
import caveat from './announcement-font-data/caveat';
import sansBold from './announcement-font-data/sans-bold';
import sansHeavy from './announcement-font-data/sans-heavy';
import { bannerPhotoFitGeometry, bannerShadowFootprint, photoBrightness, type BannerFont, type BannerTypography, type PhotoStyle } from '../../shared/announcement-design';
import type { BannerRaster } from './announcement-png-input';

type Ink = readonly number[];
export type Paint = (x:number,y:number,ink:Ink,opacity:number)=>void;
type Glyph = [number,number,number,number,number,number];
const fonts = {sans,serif,mono,manrope,space,oswald,baskerville,playfair,pacifico,anton,archivo,barlow,bungee,saira,fraunces,caveat,sansBold,sansHeavy};
const cache: Partial<Record<keyof typeof fonts,Promise<{map:Record<string,Glyph>; mask:Uint8Array}>>> = {};
const color = (hex:string) => [parseInt(hex.slice(1,3),16),parseInt(hex.slice(3,5),16),parseInt(hex.slice(5),16)];

export function radiusAlpha(x:number,y:number,w:number,h:number,r:number) {
  if(w<=0||h<=0)return 0;
  r=Math.min(r,w/2,h/2);
  const dx=Math.abs(x+.5-w/2)-w/2+r,dy=Math.abs(y+.5-h/2)-h/2+r;
  if(dx>0&&dy>0)return Math.min(1,Math.max(0,r+.5-Math.sqrt(dx*dx+dy*dy)));
  return Math.min(1,Math.max(0,r+.5-Math.max(dx,dy)));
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

// Bilinear interpolation in premultiplied alpha. Transparent pixels must never
// leak their stored RGB into an antialiased edge. Channel weights are shared.
function samplePhoto(source:Uint8Array,i:number,j:number,k:number,l:number,fx:number,fy:number,ink:number[]) {
  if(fx===0&&fy===0){
    ink[0]=source[i];ink[1]=source[i+1];ink[2]=source[i+2];
    return source[i+3]/255;
  }
  let a=(1-fx)*(1-fy),b=fx*(1-fy),c=(1-fx)*fy,d=fx*fy;
  const opaque=source[i+3]===255&&source[j+3]===255&&source[k+3]===255&&source[l+3]===255;
  let alpha=1;
  if(!opaque){
    a*=source[i+3]/255;b*=source[j+3]/255;c*=source[k+3]/255;d*=source[l+3]/255;
    alpha=a+b+c+d;
    if(!alpha)return 0;
  }
  ink[0]=Math.round((source[i]*a+source[j]*b+source[k]*c+source[l]*d)/alpha);
  ink[1]=Math.round((source[i+1]*a+source[j+1]*b+source[k+1]*c+source[l+1]*d)/alpha);
  ink[2]=Math.round((source[i+2]*a+source[j+2]*b+source[k+2]*c+source[l+2]*d)/alpha);
  return alpha;
}

function paintPhotoShadow(paint:Paint,x:number,y:number,w:number,h:number,style:PhotoStyle,clipW:number,clipH:number) {
  const box=bannerShadowFootprint(style,x,y,w,h,clipW,clipH);
  if(!box)return;
  const {shadow,hw,hh,cx,cy,cos,sin,blurExtent,left,right,top,bottom}=box;
  const alpha=shadow.opacity*style.opacity/10_000, ink=color(shadow.color);
  const originalMax=Math.min(w,h)/2,cw=w/2,ch=h/2;
  const originalRadii=(style.corners??[style.radius,style.radius,style.radius,style.radius]).map(radius=>Math.min(radius,originalMax));
  const radii=originalRadii.map(radius=>Math.max(0,Math.min(hw,hh,radius+shadow.spread)));
  const offsetU=shadow.x*cos+shadow.y*sin,offsetV=shadow.y*cos-shadow.x*sin;
  const smooth=shadow.blur>0;
  for(let y=top;y<bottom;y++){
    const dy=y+.5-cy;
    for(let x=left;x<right;x++){
      const dx=x+.5-cx;
      const u=dx*cos+dy*sin,v=dy*cos-dx*sin;
      // CSS outer shadows are knocked out inside the photo frame. This
      // prevents translucent borders or images picking up their own shadow.
      const actualU=u+offsetU,actualV=v+offsetV;
      let visible=1;
      if(Math.abs(actualU)<cw+.5&&Math.abs(actualV)<ch+.5){
        const original=originalRadii[actualV<0?(actualU<0?0:1):(actualU<0?3:2)];
        visible-=radiusAlpha(actualU+cw-.5,actualV+ch-.5,w,h,original);
        if(!visible)continue;
      }
      const radius=radii[v<0?(u<0?0:1):(u<0?3:2)];
      const xx=Math.abs(u)-hw+radius, yy=Math.abs(v)-hh+radius;
      const distance=(xx>0&&yy>0?Math.sqrt(xx*xx+yy*yy):Math.max(xx,yy))-radius;
      if(distance>=blurExtent)continue;
      const coverage=distance<=-blurExtent?1:(blurExtent-distance)/(2*blurExtent);
      const weight=smooth?coverage*coverage*(3-2*coverage):coverage;
      paint(x,y,ink,alpha*weight*visible);
    }
  }
}

export function paintCanvasFrame(paint:Paint,width:number,height:number,radius:number,thickness:number,ink:Ink,opacity:number) {
  if(!thickness||opacity<=0)return;
  const r=Math.min(radius,width/2,height/2), innerRadius=Math.max(0,r-thickness);
  const innerW=width-2*thickness,innerH=height-2*thickness;
  const cornerBand=Math.ceil(Math.max(r,thickness))+1;
  function span(y:number,start:number,end:number){
    for(let x=start;x<end;x++){
      const outer=radiusAlpha(x,y,width,height,r);
      if(!outer)continue;
      const inner=radiusAlpha(x-thickness,y-thickness,innerW,innerH,innerRadius);
      // Later canvas clipping applies outer alpha once. Normalize the ring
      // coverage here so partially covered outer pixels are not faded twice.
      const ring=Math.max(0,outer-inner)/outer;
      if(ring)paint(x,y,ink,ring*opacity);
    }
  }
  for(let y=0;y<height;y++){
    if(y<cornerBand||y>=height-cornerBand||2*thickness>=width)span(y,0,width);
    else {span(y,0,thickness);span(y,width-thickness,width);}
  }
}

export function paintPhoto(paint:Paint,image:BannerRaster,x:number,y:number,w:number,h:number,style:PhotoStyle,clipW:number,clipH:number) {
  if(w<=0||h<=0||!style.opacity)return;
  paintPhotoShadow(paint,x,y,w,h,style,clipW,clipH);
  const a=style.rotation*Math.PI/180, c=Math.cos(a), s=Math.sin(a);
  const cw=w/2,ch=h/2;
  const mx=Math.abs(c)*cw+Math.abs(s)*ch,my=Math.abs(s)*cw+Math.abs(c)*ch;
  const {width:zw,height:zh,left,top}=bannerPhotoFitGeometry(w,h,image.width,image.height,style);
  const borderWidth=style.borderWidth, border=color(style.borderColor), opacity=style.opacity/100, borderOpacity=(style.borderOpacity??100)/100;
  const ink=[0,0,0], adjusted=adjustPhoto(image,style,w,h,zw,zh), source=adjusted.rgba;
  const deltaX=adjusted.width/zw, deltaY=adjusted.height/zh;
  const lastX=adjusted.width-1,lastY=adjusted.height-1,stride=adjusted.width*4;
  if(!style.rotation&&!style.radius&&!style.corners&&!borderWidth&&Number.isInteger(x)&&Number.isInteger(y)&&Number.isInteger(w)){
    const stops=new Int32Array(w), next=new Int32Array(w), weights=new Float64Array(w);
    for(let xx=0;xx<w;xx++){
      if(xx+.5<left||xx+.5>=left+zw){stops[xx]=-1;continue;}
      const sx=Math.max(0,Math.min(lastX,(xx+.5-left)*deltaX-.5)), bx=Math.floor(sx);
      stops[xx]=bx*4;next[xx]=Math.min(lastX,bx+1)*4;weights[xx]=sx-bx;
    }
    for(let yy=Math.max(0,-y);yy<Math.min(h,clipH-y);yy++){
      if(yy+.5<top||yy+.5>=top+zh)continue;
      const sy=Math.max(0,Math.min(lastY,(yy+.5-top)*deltaY-.5)), by=Math.floor(sy);
      const row=by*stride,rowNext=Math.min(lastY,by+1)*stride, fy=sy-by;
      for(let xx=Math.max(0,-x);xx<Math.min(w,clipW-x);xx++){
        if(stops[xx]<0)continue;
        const pixelAlpha=samplePhoto(source,row+stops[xx],row+next[xx],rowNext+stops[xx],rowNext+next[xx],weights[xx],fy,ink);
        if(pixelAlpha)paint(x+xx,y+yy,ink,opacity*pixelAlpha);
      }
    }
    return;
  }

  for(let iy=Math.max(0,Math.floor(y+ch-my));iy<Math.min(clipH,Math.ceil(y+ch+my));iy++) {
    for(let ix=Math.max(0,Math.floor(x+cw-mx));ix<Math.min(clipW,Math.ceil(x+cw+mx));ix++) {
      const dx=ix+.5-x-cw, dy=iy+.5-y-ch;
      const xx=dx*c+dy*s+cw, yy=-dx*s+dy*c+ch;
      const corner=yy<h/2?(xx<w/2?0:1):(xx<w/2?3:2);
      const radius=style.corners?.[corner]??style.radius;
      const outer=radiusAlpha(xx-.5,yy-.5,w,h,radius);
      if(!outer)continue;
      const inner=borderWidth?Math.min(outer,radiusAlpha(xx-borderWidth-.5,yy-borderWidth-.5,w-2*borderWidth,h-2*borderWidth,Math.max(0,radius-borderWidth))):outer;
      const borderAlpha=(outer-inner)*borderOpacity;
      let imageAlpha=0;
      if(inner&&xx>=left-.5&&yy>=top-.5&&xx<left+zw+.5&&yy<top+zh+.5) {
        // Preserve subpixel coverage at a contained photo's straight edges.
        const frame=Math.min(1,xx-left+.5,left+zw+.5-xx)*Math.min(1,yy-top+.5,top+zh+.5-yy);
        const sx=Math.max(0,Math.min(lastX,(xx-left)*deltaX-.5)),sy=Math.max(0,Math.min(lastY,(yy-top)*deltaY-.5));
        const sx0=Math.floor(sx),sy0=Math.floor(sy),sx1=Math.min(lastX,sx0+1),sy1=Math.min(lastY,sy0+1);
        const row=sy0*stride,nextRow=sy1*stride;
        imageAlpha=samplePhoto(source,row+sx0*4,row+sx1*4,nextRow+sx0*4,nextRow+sx1*4,sx-sx0,sy-sy0,ink)*Math.min(inner,frame);
      }
      if(!imageAlpha) { if(borderAlpha)paint(ix,iy,border,borderAlpha*opacity); continue; }
      const alpha=borderAlpha+imageAlpha;
      if(borderAlpha){
        ink[0]=Math.round((ink[0]*imageAlpha+border[0]*borderAlpha)/alpha);
        ink[1]=Math.round((ink[1]*imageAlpha+border[1]*borderAlpha)/alpha);
        ink[2]=Math.round((ink[2]*imageAlpha+border[2]*borderAlpha)/alpha);
      }
      paint(ix,iy,ink,alpha*opacity);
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

// Normalized OpenType line metrics from the bundled WOFF2 faces. These are
// independent of the displayed string (unlike ink bounds). That keeps e.g.
// "CHASE", "Chase" and "Chaz" on the same baseline as the browser.
const typeMetrics:Record<Exclude<BannerFont,'pixel'>,readonly [number,number]>={
  sans:[1.069,.293], serif:[1.069,.293], mono:[1.069,.293], manrope:[1.066,.3],
  space:[.984,.292], oswald:[1.193,.289], baskerville:[.97,.27], playfair:[1.082,.251],
  pacifico:[1.303,.453], anton:[2409/2048,674/2048], archivo:[.878,.21], barlow:[1,.2],
  bungee:[1.02,.3], saira:[1.135,.439], fraunces:[.978,.255], caveat:[.96,.3],
};

export async function measureBannerText(input:string,w:number,availableHeight:number,style:BannerTypography) {
  const weight=style.font==='sans'?(style.fontWeight>=825?900:style.fontWeight>=575?700:400):400;
  const fontId=style.font==='pixel'?'mono':style.font==='sans'&&weight!==400?(weight===900?'sansHeavy':'sansBold'):style.font;
  const font=await loadFont(fontId);
  const fallback=await loadFont('sans');
  const scale=style.fontSize/48, step=style.fontSize*style.leading/100;
  const [asc,desc]=typeMetrics[style.font==='pixel'?'mono':style.font];
  const baseline=(step+(asc-desc)*style.fontSize)/2;
  const nfd=(c:string)=>c.normalize('NFD')[0];
  const glyphFont=(c:string)=>(font.map[c]||(!fallback.map[c]&&font.map[nfd(c)]))?font:fallback;
  const find=(c:string, face=glyphFont(c))=>face.map[c]??face.map[nfd(c)]??fallback.map['?'];
  const advance=(c:string)=>Math.max(1,find(c)[0]*scale/64+style.tracking);
  const text=(style.casing==='uppercase'?input.toUpperCase():style.casing==='lowercase'?input.toLowerCase():input).normalize('NFC').slice(0,700);
  const max=Math.max(1,Math.floor((availableHeight+.5)/step));
  const lines: string[][]=[], widths:number[]=[];
  let clipped=false;
  function add(line:string[],width:number){
    if(lines.length===max){clipped=true;return false;}
    lines.push(line);widths.push(width);return true;
  }
  for(const paragraph of text.split('\n')) {
    if(lines.length===max){clipped=true;break;}
    let line:string[]=[], span=0;
    for(const word of paragraph.match(/[^\s]+\s*|\s+/gu) ?? []) {
      const chars=Array.from(word), wordWidth=chars.reduce((sum,c)=>sum+advance(c),0);
      if(style.wrap && line.length && span+wordWidth>w && word.trim()){
        if(!add(line,span))break;
        line=[];span=0;
      }
      for(const c of chars){
        const next=advance(c);
        if(span+next>w){
          if(!style.wrap){clipped=true;break;}
          if(line.length){
            if(!add(line,span))break;
            line=[];span=0;
          }
        }
        line.push(c);span+=next;
      }
      if(clipped)break;
    }
    if(lines.length<max)add(line,span);
    if(clipped)break;
  }
  if(clipped&&lines.length&&widths.at(-1)!>w-advance('.')){
    const last=lines.length-1;
    while(lines[last].length&&widths[last]+advance('.')>w)widths[last]-=advance(lines[last].pop()!);
    lines[last].push('.');widths[last]+=advance('.');
  }
  const glyphLines=lines.map(line=>line.map(c=>{
    const face=glyphFont(c), glyph=face.map[c]??face.map[nfd(c)];
    return {c,info:glyph??fallback.map['?'],ink:(glyph?face:fallback).mask};
  }));
  return {step,baseline,scale,weight,glyphLines,widths,advance,height:lines.length*step,ascent:asc*style.fontSize,descent:desc*style.fontSize};
}

export async function paintBannerText(paint:Paint,input:string,box:{x:number;y:number;w:number;h:number},foreground:Ink,
  style:BannerTypography,align:'left'|'center'|'right',opacity=1,plan?:Awaited<ReturnType<typeof measureBannerText>>) {
  if(box.w<=0||box.h<=0||!input)return;
  const {step,baseline,scale,weight,glyphLines,widths,advance,height,ascent,descent}=
    plan??await measureBannerText(input,box.w,box.h,style);
  const y0=(box.h-height)/2+baseline;
  // CSS ink can overflow the line box at tight leading. We preserve that
  // coverage (and antialiased effects) without allocating a larger canvas.
  const above=Math.max(0,Math.ceil(ascent-y0))+style.outline+Math.max(0,style.shadowBlur-style.shadowY)*(style.shadowOpacity?1:0);
  const below=Math.max(0,Math.ceil(y0+(glyphLines.length-1)*step+descent-box.h))+style.outline+
    Math.max(0,style.shadowBlur+style.shadowY)*(style.shadowOpacity?1:0);
  const originalY=box.y;
  box={...box,y:originalY-above,h:box.h+above+below};
  const stride=box.w, mask=new Uint8Array(stride*box.h);
  const put=(x:number,y:number,alpha:number)=>{
    if(x>=0&&x<box.w&&y>=0&&y<box.h){const p=y*stride+x;if(alpha>mask[p])mask[p]=alpha;}
  };
  const inverse=1/scale, shear=style.italic?.21:0;
  const fat=Math.max(0,(style.fontWeight-weight)*style.fontSize/12500);
  const thin=Math.max(0,(weight-style.fontWeight)*style.fontSize/16000);
  const softThreshold=thin>0?Math.min(150, thin*75):0;

  for(let l=0;l<glyphLines.length;l++){
    let x=align==='right'?box.w-widths[l]:align==='center'?(box.w-widths[l])/2:0;
    const lineBase=y0+above+l*step;
    for(const {c,info,ink} of glyphLines[l]){
      const [,lx,ly,w,h,offset]=info;
      if(w&&h){
        const at=(gx:number,gy:number)=>gx>=0&&gy>=0&&gx<w&&gy<h?ink[offset+gy*w+gx]:0;
        const sample=(gx:number,gy:number)=>{
          const x0=Math.floor(gx),y0=Math.floor(gy),fx=gx-x0,fy=gy-y0;
          return (at(x0,y0)*(1-fx)+at(x0+1,y0)*fx)*(1-fy)+(at(x0,y0+1)*(1-fx)+at(x0+1,y0+1)*fx)*fy;
        };
        const left=x+lx*scale, top=lineBase+ly*scale;
        for(let y=Math.max(0,Math.floor(top)-1);y<Math.min(box.h,Math.ceil(top+h*scale)+1);y++){
          const italicShift=Math.max(0,lineBase-y-.5)*shear;
          const begin=left+italicShift, v=(y+.5-top)*inverse-.5;
          for(let px=Math.max(0,Math.floor(begin)-1);px<Math.min(box.w,Math.ceil(begin+w*scale)+1);px++){
            const u=(px+.5-begin)*inverse-.5;
            // At small sizes use four subpixel taps to prevent narrow strokes being skipped.
            const a=inverse>1.9?inverse*.23:0;
            let value=a?(sample(u-a,v-a)+sample(u+a,v-a)+sample(u-a,v+a)+sample(u+a,v+a))/4:sample(u,v);
            if(!value)continue;
            if(softThreshold)value=Math.max(0,(value-softThreshold)*255/(255-softThreshold));
            put(px,y,Math.round(value));
            // Fractional synthetic weight for faces without another native master.
            for(let spread=1;spread<=Math.ceil(fat);spread++){
              const f=Math.min(1,Math.max(0,fat-spread+1));
              const coverage=Math.round(value*f);
              put(px-spread,y,coverage);put(px+spread,y,coverage);
              put(px,y-spread,Math.round(coverage*.72));put(px,y+spread,Math.round(coverage*.72));
            }
          }
        }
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
