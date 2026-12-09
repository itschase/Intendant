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
import spartan from './announcement-font-data/spartan';
import oxanium from './announcement-font-data/oxanium';
import cormorant from './announcement-font-data/cormorant';
import greatvibes from './announcement-font-data/greatvibes';
import mrdafoe from './announcement-font-data/mrdafoe';
import kalam from './announcement-font-data/kalam';
import unbounded from './announcement-font-data/unbounded';
import dmserif from './announcement-font-data/dmserif';
import lilita from './announcement-font-data/lilita';
import sansDisplay from './announcement-font-data/sans-display';
import sansBoldDisplay from './announcement-font-data/sans-bold-display';
import sansHeavyDisplay from './announcement-font-data/sans-heavy-display';
import spartanDisplay from './announcement-font-data/spartan-display';
import greatvibesDisplay from './announcement-font-data/greatvibes-display';
import archivoDisplay from './announcement-font-data/archivo-display';
import bungeeDisplay from './announcement-font-data/bungee-display';
import antonDisplay from './announcement-font-data/anton-display';
import caveatDisplay from './announcement-font-data/caveat-display';
import barlowDisplay from './announcement-font-data/barlow-display';
import serifDisplay from './announcement-font-data/serif-display';
import monoDisplay from './announcement-font-data/mono-display';
import manropeDisplay from './announcement-font-data/manrope-display';
import spaceDisplay from './announcement-font-data/space-display';
import oswaldDisplay from './announcement-font-data/oswald-display';
import baskervilleDisplay from './announcement-font-data/baskerville-display';
import playfairDisplay from './announcement-font-data/playfair-display';
import pacificoDisplay from './announcement-font-data/pacifico-display';
import sairaDisplay from './announcement-font-data/saira-display';
import frauncesDisplay from './announcement-font-data/fraunces-display';
import oxaniumDisplay from './announcement-font-data/oxanium-display';
import cormorantDisplay from './announcement-font-data/cormorant-display';
import mrdafoeDisplay from './announcement-font-data/mrdafoe-display';
import kalamDisplay from './announcement-font-data/kalam-display';
import unboundedDisplay from './announcement-font-data/unbounded-display';
import dmserifDisplay from './announcement-font-data/dmserif-display';
import lilitaDisplay from './announcement-font-data/lilita-display';
import { bannerFontNativeWeight, bannerPhotoFitGeometry, bannerShadowFootprint, photoBrightness, type BannerFont, type BannerTypography, type PhotoStyle } from '../../shared/announcement-design';
import type { BannerRaster } from './announcement-png-input';
import { bannerTextEffectMasks } from './announcement-text-effects';
import { bannerGraphemeLines, layoutBannerLines } from './announcement-text-layout';
import { preserveBannerCounters } from './announcement-text-counters';

type Ink = readonly number[];
export type Paint = (x:number,y:number,ink:Ink,opacity:number)=>void;
type Glyph = [number,number,number,number,number,number];
const fonts = {sans,serif,mono,manrope,space,oswald,baskerville,playfair,pacifico,anton,archivo,barlow,bungee,saira,fraunces,caveat,sansBold,sansHeavy,spartan,oxanium,cormorant,greatvibes,mrdafoe,kalam,unbounded,dmserif,lilita,
  sansDisplay,sansBoldDisplay,sansHeavyDisplay,spartanDisplay,greatvibesDisplay,archivoDisplay,bungeeDisplay,
  antonDisplay,caveatDisplay,barlowDisplay,
  serifDisplay,monoDisplay,manropeDisplay,spaceDisplay,oswaldDisplay,baskervilleDisplay,playfairDisplay,pacificoDisplay,sairaDisplay,frauncesDisplay,oxaniumDisplay,cormorantDisplay,mrdafoeDisplay,kalamDisplay,unboundedDisplay,dmserifDisplay,lilitaDisplay};
const detailFonts={sans:'sansDisplay',sansBold:'sansBoldDisplay',sansHeavy:'sansHeavyDisplay',
  spartan:'spartanDisplay',greatvibes:'greatvibesDisplay',archivo:'archivoDisplay',bungee:'bungeeDisplay',
  anton:'antonDisplay',caveat:'caveatDisplay',barlow:'barlowDisplay',
  serif:'serifDisplay',mono:'monoDisplay',manrope:'manropeDisplay',space:'spaceDisplay',oswald:'oswaldDisplay',baskerville:'baskervilleDisplay',playfair:'playfairDisplay',
  pacifico:'pacificoDisplay',saira:'sairaDisplay',fraunces:'frauncesDisplay',oxanium:'oxaniumDisplay',cormorant:'cormorantDisplay',mrdafoe:'mrdafoeDisplay',kalam:'kalamDisplay',
  unbounded:'unboundedDisplay',dmserif:'dmserifDisplay',lilita:'lilitaDisplay'} as const satisfies Partial<Record<keyof typeof fonts,keyof typeof fonts>>;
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

// Exact area of a canvas pixel intersected by the rounded rectangle. Perimeter
// samples integrate the actual quarter circle; straight spans stay on the
// integer pixel grid and avoid expensive work.
export function canvasCornerCoverage(x:number,y:number,w:number,h:number,radius:number) {
  if(x<0||y<0||x>=w||y>=h||w<=0||h<=0)return 0;
  const r=Math.min(radius,w/2,h/2);
  x=Math.min(x,w-1-x);y=Math.min(y,h-1-y);
  if(r<=0||x>=r||y>=r)return 1;
  const u1=r-x,v1=r-y,u0=Math.max(0,u1-1),v0=Math.max(0,v1-1),rs=r*r;
  if(u1*u1+v1*v1<=rs)return 1;
  const rectOutside=1-(u1-u0)*(v1-v0);
  if(u0*u0+v0*v0>=rs)return rectOutside;
  const from=Math.max(u0,Math.min(u1,Math.sqrt(Math.max(0,rs-v1*v1))));
  const to=Math.max(from,Math.min(u1,Math.sqrt(Math.max(0,rs-v0*v0))));
  const primitive=(v:number)=>(v*Math.sqrt(Math.max(0,rs-v*v))+rs*Math.asin(Math.min(1,v/r)))/2;
  const area=rectOutside+(from-u0)*(v1-v0)+primitive(to)-primitive(from)-v0*(to-from);
  return Math.min(1,Math.max(0,area));
}

export function paintCanvasFrame(paint:Paint,width:number,height:number,radius:number,thickness:number,ink:Ink,opacity:number) {
  if(!thickness||opacity<=0)return;
  const r=Math.min(radius,width/2,height/2), innerRadius=Math.max(0,r-thickness);
  const innerW=width-2*thickness,innerH=height-2*thickness;
  const cornerBand=Math.ceil(Math.max(r,thickness))+1;
  function span(y:number,start:number,end:number){
    for(let x=start;x<end;x++){
      const outer=canvasCornerCoverage(x,y,width,height,r);
      if(!outer)continue;
      const inner=canvasCornerCoverage(x-thickness,y-thickness,innerW,innerH,innerRadius);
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
const compactDisplayFaces=new Set<BannerFont>(['bungee','anton','archivo','barlow','spartan','oswald','saira']);
const typeMetrics:Record<Exclude<BannerFont,'pixel'>,readonly [number,number]>={
  sans:[1.069,.293], serif:[1.069,.293], mono:[1.069,.293], manrope:[1.066,.3],
  space:[.984,.292], oswald:[1.193,.289], baskerville:[.97,.27], playfair:[1.082,.251],
  pacifico:[1.303,.453], anton:[2409/2048,674/2048], archivo:[.878,.21], barlow:[1,.2],
  bungee:[1.02,.3], saira:[1.135,.439], fraunces:[.978,.255], caveat:[.96,.3],
  spartan:[.700,.220], oxanium:[.790,.210], cormorant:[.924,.287], greatvibes:[.851,.401], mrdafoe:[.981,.416], kalam:[1.063,.531],
  unbounded:[.995,.245], dmserif:[1.036,.335], lilita:[.923,.220],
};

// Fallback advances in em for common typography spaces not in a face atlas.
// Missing separators must not turn into visible question-mark glyphs.
const typographySpaceEm: Readonly<Record<string, number>> = {
  '\u2000': .5, '\u2001': 1, '\u2002': .5, '\u2003': 1,
  '\u2004': 1/3, '\u2005': .25, '\u2006': 1/6,
  '\u2009': .2, '\u200a': .1, '\u202f': .2, '\u205f': 4/18, '\u3000': 1,
};
const blankTypographyGlyph: Glyph = [0,0,0,0,0,0];

export async function measureBannerText(input:string,w:number,availableHeight:number,style:BannerTypography) {
  const weight=style.font==='sans'?(style.fontWeight>=825?900:style.fontWeight>=575?700:400):bannerFontNativeWeight(style.font);
  const fontId=style.font==='pixel'?'mono':style.font==='sans'&&weight!==400?(weight===900?'sansHeavy':'sansBold'):style.font;
  const detailThreshold=(fontId==='caveat'||fontId==='greatvibes'||fontId==='pacifico'||fontId==='mrdafoe'||fontId==='kalam')?32:64;
  const detailId=style.fontSize>=detailThreshold&&Object.hasOwn(detailFonts,fontId)?detailFonts[fontId as keyof typeof detailFonts]:undefined;
  const [font,fallback,detail]=await Promise.all([loadFont(fontId),loadFont('sans'),detailId?loadFont(detailId):undefined]);
  const scale=style.fontSize/48, step=style.fontSize*style.leading/100;
  const [asc,desc]=typeMetrics[style.font==='pixel'?'mono':style.font];
  const baseline=(step+(asc-desc)*style.fontSize)/2;
  const {paragraphs,truncated}=bannerGraphemeLines(input,style.casing);
  const prepared=new Map<string,{c:string;info:Glyph;ink:Uint8Array;density:number;advance:number;left:number;right:number}>();
  function prepare(c:string) {
    const cached=prepared.get(c);if(cached)return cached;
    let key=c,face=font;
    if(!font.map[key]){
      face=fallback;
      if(!fallback.map[key]){
        if(style.font!=='pixel'){
          // No-break space follows the selected face's normal space width;
          // figure and punctuation spaces follow the face's digit and period.
          const equivalent=c==='\u00a0'?' ':c==='\u2007'?'0':c==='\u2008'?'.':undefined;
          const metric=equivalent?(font.map[equivalent]??fallback.map[equivalent]):undefined;
          const space=metric?metric[0]*scale/64:style.fontSize*typographySpaceEm[c];
          if(Number.isFinite(space)){
            const result={c,info:blankTypographyGlyph,ink:font.mask,density:48,
              advance:Math.max(1,space+style.tracking),left:0,right:0};
            prepared.set(c,result);return result;
          }
        }
        // The cluster is already NFC. Keep a supported composed letter
        // before dropping all marks and falling back to the base letter.
        const [composed,...remaining]=Array.from(c);
        const allMarks=(items:string[])=>items.length>0&&items.every(char=>/^\p{Mark}$/u.test(char));
        if(style.font!=='pixel'&&allMarks(remaining)&&(font.map[composed]||fallback.map[composed])){
          key=composed;face=font.map[composed]?font:fallback;
        }else{
          // Keep unsupported scripts and emoji together as one missing glyph.
          const [base,...marks]=Array.from(c.normalize('NFD'));
          if(allMarks(marks)&&(font.map[base]||fallback.map[base])){
            key=base;face=font.map[base]?font:fallback;
          }else key=c==='\t'?' ':c==='…'?'…':'□';
        }
      }
    }
    const original=face.map[key]??fallback.map['?'];
    const display=face===font?detail?.map[key]:undefined,density=display?144:48;
    const info=display??original,ink=display&&detail?detail.mask:face.mask;
    const [,,ly,gw,gh]=info,gs=style.fontSize/density;
    const hidden=c==='\u200b'||c==='\u00ad';
    const advance=hidden?0:Math.max(1,original[0]*scale/64*(c==='\t'?4:1)+style.tracking);
    const left=gw&&gh&&!hidden?info[1]*gs:0;
    const right=gw&&gh&&!hidden?left+gw*gs+(style.italic?Math.max(0,-ly*gs)*.21:0):0;
    const result={c,info,ink,density,advance,left,right};
    prepared.set(c,result);return result;
  }
  const supported=paragraphs.map(line=>line.filter(c=>c==='\t'||c==='\u200b'||c==='\u00ad'||!/^([\p{Cc}\p{Cf}])+$/u.test(c)).map(prepare));
  const max=Math.max(1,Math.floor((availableHeight+.5)/step));
  const {rows:glyphLines,extents}=layoutBannerLines(supported,prepare('…'),prepare('-'),w,max,style.wrap,truncated);
  return {step,baseline,weight,glyphLines,widths:extents.map(line=>line.width),extents,height:glyphLines.length*step,
    ascent:asc*style.fontSize,descent:desc*style.fontSize};
}

export async function paintBannerText(paint:Paint,input:string,box:{x:number;y:number;w:number;h:number},foreground:Ink,
  style:BannerTypography,align:'left'|'center'|'right',opacity=1,plan?:Awaited<ReturnType<typeof measureBannerText>>) {
  opacity*= (style.textOpacity??100)/100;
  if(box.w<=0||box.h<=0||!input||opacity<=0)return;
  const {step,baseline,weight,glyphLines,widths,extents,height,ascent,descent}=
    plan??await measureBannerText(input,box.w,box.h,style);
  const y0=(box.h-height)/2+baseline;
  const shear=style.italic?.21:0;
  const synthetic=Math.max(0,(style.fontWeight-weight)*style.fontSize/12500);
  // A static display font's Regular master is often already drawn like a
  // Black face. Large fake-bold gains can close the naturally narrow counters.
  const compact=compactDisplayFaces.has(style.font);
  const fat=compact?Math.min(synthetic,style.fontSize*.009):synthetic;
  const thin=Math.max(0,(weight-style.fontWeight)*style.fontSize/16000);
  const softThreshold=thin>0?Math.min(150,thin*75):0;
  const effect=Math.ceil(fat)+style.outline;
  const blurReach=style.shadowOpacity?Math.ceil(style.shadowBlur*1.15)*2:0;
  const pad=Math.max(0,effect+blurReach+Math.abs(style.shadowOpacity?style.shadowX:0));
  const above=Math.max(0,Math.ceil(ascent-y0))+effect+blurReach+Math.max(0,style.shadowOpacity?-style.shadowY:0);
  const below=Math.max(0,Math.ceil(y0+(glyphLines.length-1)*step+descent-box.h))+
    effect+blurReach+Math.max(0,style.shadowOpacity?style.shadowY:0);
  const maskHeight=box.h+above+below, stride=box.w+2*pad;
  const mask=new Uint8Array(stride*maskHeight);
  let minX=stride,minY=maskHeight,maxX=-1,maxY=-1;
  const put=(x:number,y:number,alpha:number)=>{
    if(alpha<=0||x<0||x>=stride||y<0||y>=maskHeight)return;
    const p=y*stride+x;if(alpha>mask[p])mask[p]=alpha;
    if(x<minX)minX=x;if(y<minY)minY=y;if(x>maxX)maxX=x;if(y>maxY)maxY=y;
  };

  for(let l=0;l<glyphLines.length;l++){
    const alignment=align==='right'?box.w-widths[l]:align==='center'?(box.w-widths[l])/2:0;
    // Preserve ordinary advances/alignment; nudge only a real glyph overhang
    // (e.g. script flourishes, italic tips) back into the available ink box.
    const line=extents[l];
    let x=pad+Math.max(-line.left,Math.min(box.w-line.right,alignment));
    const lineBase=y0+above+l*step;
    for(const {info,ink,density,advance} of glyphLines[l]){
      const scale=style.fontSize/density,inverse=1/scale;
      const [,lx,ly,w,h,offset]=info;
      if(w&&h){
        const at=(gx:number,gy:number)=>gx>=0&&gy>=0&&gx<w&&gy<h?ink[offset+gy*w+gx]:0;
        const sample=(gx:number,gy:number)=>{
          const x0=Math.floor(gx),y0=Math.floor(gy),fx=gx-x0,fy=gy-y0;
          return (at(x0,y0)*(1-fx)+at(x0+1,y0)*fx)*(1-fy)+(at(x0,y0+1)*(1-fx)+at(x0+1,y0+1)*fx)*fy;
        };
        const left=x+lx*scale, top=lineBase+ly*scale;
        for(let y=Math.max(0,Math.floor(top)-1);y<Math.min(maskHeight,Math.ceil(top+h*scale)+1);y++){
          const italicShift=Math.max(0,lineBase-y-.5)*shear;
          const begin=left+italicShift, v=(y+.5-top)*inverse-.5;
          for(let px=Math.max(0,Math.floor(begin)-1);px<Math.min(stride,Math.ceil(begin+w*scale)+1);px++){
            const u=(px+.5-begin)*inverse-.5;
            // At small sizes use four subpixel taps to prevent narrow strokes being skipped.
            const a=inverse>1.9?inverse*.23:0;
            let value=a?(sample(u-a,v-a)+sample(u+a,v-a)+sample(u-a,v+a)+sample(u+a,v+a))/4:sample(u,v);
            if(!value)continue;
            if(softThreshold)value=Math.max(0,(value-softThreshold)*255/(255-softThreshold));
            put(px,y,Math.round(value));
          }
        }
      }
      x+=advance;
    }
  }
  if(maxX<minX)return;
  const startX=Math.max(0,minX-pad),endX=Math.min(stride,maxX+pad+1);
  const startY=Math.max(0,minY-effect-blurReach-Math.max(0,style.shadowOpacity?-style.shadowY:0));
  const endY=Math.min(maskHeight,maxY+effect+blurReach+Math.max(0,style.shadowOpacity?style.shadowY:0)+1);
  const originX=box.x-pad+startX,originY=box.y-above+startY;
  const inkWidth=endX-startX,inkHeight=endY-startY;
  if(!effect&&!style.shadowOpacity){
    for(let y=startY;y<endY;y++)for(let x=startX;x<endX;x++){
      const value=mask[y*stride+x];if(value)paint(box.x+x-pad,box.y+y-above,foreground,value*opacity/255);
    }
    return;
  }
  const trim=new Uint8Array(inkWidth*inkHeight);
  for(let y=0;y<inkHeight;y++){
    const at=(startY+y)*stride+startX;trim.set(mask.subarray(at,at+inkWidth),y*inkWidth);
  }
  const {fill,outer,shadow}=bannerTextEffectMasks(trim,inkWidth,inkHeight,fat,style.outline,style.shadowOpacity?style.shadowBlur:null);
  const stroke=color(style.outlineColor),shadowColor=color(style.shadowColor),ink=[0,0,0];
  // With the same paint on both sides, a stroke sealing a counter makes a
  // letter read as an opaque block. Protect only that interior negative space;
  // contrast-colored strokes and the exterior outline keep their full width.
  if(compact&&style.outline&&stroke.every((channel,i)=>Math.abs(channel-foreground[i])<=8)){
    preserveBannerCounters(trim,fill,outer,inkWidth,inkHeight);
  }
  if(shadow)for(let y=0;y<inkHeight;y++)for(let x=0;x<inkWidth;x++){
    const value=shadow[y*inkWidth+x];if(value)paint(originX+x+style.shadowX,originY+y+style.shadowY,shadowColor,value*opacity*style.shadowOpacity/25500);
  }
  for(let y=0;y<inkHeight;y++)for(let x=0;x<inkWidth;x++){
    const at=y*inkWidth+x,cover=outer[at];if(!cover)continue;
    const alpha=cover*opacity/255;
    if(fill[at]===cover){paint(originX+x,originY+y,foreground,alpha);continue;}
    const a=fill[at]/cover;
    ink[0]=Math.round(stroke[0]+(foreground[0]-stroke[0])*a);
    ink[1]=Math.round(stroke[1]+(foreground[1]-stroke[1])*a);
    ink[2]=Math.round(stroke[2]+(foreground[2]-stroke[2])*a);
    paint(originX+x,originY+y,ink,alpha);
  }
}
