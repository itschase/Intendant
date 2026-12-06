import type { CSSProperties } from 'react';
import { photoBrightness, type BannerFont, type BannerTypography, type PhotoStyle } from '../../shared/announcement-design';
import '@/assets/banner-fonts/faces.css';

export function bannerFontFamily(font: BannerFont) {
  return font === 'pixel' ? 'monospace' : `"Intendant Banner ${font}", "Intendant Banner sans", sans-serif`;
}

export function bannerPhotoPreviewStyle(photo: PhotoStyle, canvasWidth: number): CSSProperties {
  const pixels=(n:number)=>n/Math.max(1,canvasWidth)*100+'cqw';
  const corner=photo.corners?.map(pixels).join(' ')??pixels(photo.radius);
  // CSS blur and the lightweight Worker blur approximate the same design at canvas scale.
  return {
    objectFit:photo.fit==='stretch'?'fill':photo.fit, objectPosition:`${photo.focalX}% ${photo.focalY}%`,
    borderRadius:corner, opacity:photo.opacity/100,
    transform:`rotate(${photo.rotation}deg) scale(${photo.zoom/100})`,
    transformOrigin:`${photo.focalX}% ${photo.focalY}%`,
    border:photo.borderWidth?`${pixels(photo.borderWidth)} solid ${photo.borderColor}`:undefined,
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
