import type { CSSProperties } from 'react';
import { photoBrightness, type BannerFont, type BannerTypography, type PhotoStyle } from '../../shared/announcement-design';
import '@/assets/banner-fonts/faces.css';

export function bannerFontFamily(font: BannerFont) {
  return font === 'pixel' ? 'monospace' : `"Intendant Banner ${font}", "Intendant Banner sans", sans-serif`;
}

export function bannerAlphaColor(color:string,opacity:number) {
  return color+Math.round(Math.max(0,Math.min(100,opacity))*255/100).toString(16).padStart(2,'0');
}

export function bannerPhotoCorner(photo:PhotoStyle,canvasWidth:number) {
  const px=(n:number)=>n/Math.max(1,canvasWidth)*100+'cqw';
  return photo.corners?.map(px).join(' ')??px(photo.radius);
}

export function bannerPhotoShadowPreviewStyle(photo:PhotoStyle, canvasWidth:number):CSSProperties {
  const sh=photo.shadow;
  const borderRadius=bannerPhotoCorner(photo,canvasWidth);
  if(!sh?.opacity)return {borderRadius};
  const px=(n:number)=>n/Math.max(1,canvasWidth)*100+'cqw';
  const radians=photo.rotation*Math.PI/180;
  const x=sh.x*Math.cos(radians)+sh.y*Math.sin(radians);
  const y=-sh.x*Math.sin(radians)+sh.y*Math.cos(radians);
  return {borderRadius,transform:'rotate('+photo.rotation+'deg)',
    boxShadow:px(x)+' '+px(y)+' '+px(sh.blur)+' '+px(sh.spread)+' '+bannerAlphaColor(sh.color,sh.opacity)};
}

export function bannerPhotoPreviewStyle(photo: PhotoStyle, canvasWidth: number): CSSProperties {
  const pixels=(n:number)=>n/Math.max(1,canvasWidth)*100+'cqw';
  const corner=bannerPhotoCorner(photo,canvasWidth);
  // CSS blur and the lightweight Worker blur approximate the same design at canvas scale.
  return {
    objectFit:photo.fit==='stretch'?'fill':photo.fit, objectPosition:`${photo.focalX}% ${photo.focalY}%`,
    borderRadius:corner, opacity:photo.opacity/100,
    transform:`rotate(${photo.rotation}deg) scale(${photo.zoom/100})`,
    transformOrigin:`${photo.focalX}% ${photo.focalY}%`,
    border:photo.borderWidth?`${pixels(photo.borderWidth)} solid ${bannerAlphaColor(photo.borderColor,photo.borderOpacity??100)}`:undefined,
    filter:`saturate(${(photo.saturation??100)/100}) contrast(${(photo.contrast??100)/100}) brightness(${photoBrightness(photo)}) blur(${pixels(photo.blur??0)})`,
  };
}

export function bannerTypePreviewStyle(style: BannerTypography|undefined, canvasWidth:number): CSSProperties {
  if(!style)return {};
  const pixels=(n:number)=>n/Math.max(1,canvasWidth)*100+'cqw';
  return {
    fontFamily:bannerFontFamily(style.font), fontSize:pixels(style.fontSize), fontWeight:style.fontWeight,
    fontStyle:style.italic?'italic':'normal', letterSpacing:pixels(style.tracking), lineHeight:style.leading/100,
    whiteSpace:style.wrap?'pre-wrap':'pre', textTransform:style.casing, overflowWrap:style.wrap?'anywhere':'normal',
    fontKerning:'none', fontVariantLigatures:'none', WebkitTextStroke:style.outline?`${pixels(style.outline)} ${style.outlineColor}`:undefined,
    paintOrder:'stroke fill',
    textShadow:style.shadowOpacity?`${pixels(style.shadowX)} ${pixels(style.shadowY)} ${pixels(style.shadowBlur)} ${style.shadowColor}${Math.round(style.shadowOpacity*2.55).toString(16).padStart(2,'0')}`:undefined,
  };
}
