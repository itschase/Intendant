import { bannerPhotoFitPlacement, type PhotoStyle } from '../../shared/announcement-design';
import { bannerAlphaColor, bannerPhotoCorner, bannerPhotoFilter, bannerPhotoShadowPreviewStyle } from '@/lib/banner-preview';

/** Keep rotation and the rounded frame independent of focal crop/zoom. */
export function BannerPhotoCanvas({src,photo,canvasWidth,className='h-full w-full'}:{
  src:string;photo:PhotoStyle;canvasWidth:number;className?:string;
}){
  const resize=(pixels:number)=>pixels/Math.max(1,canvasWidth)*100+'cqw';
  const outer=bannerPhotoShadowPreviewStyle(photo,canvasWidth);
  const source=bannerPhotoFitPlacement(photo);
  const borderRadius=bannerPhotoCorner(photo,canvasWidth);
  return <div aria-hidden="true" className={'pointer-events-none '+className} style={{
    ...outer,borderRadius,opacity:photo.opacity/100,
    transform:'rotate('+source.rotation+'deg)',transformOrigin:'center',
  }}>
    <div className="absolute inset-0 overflow-hidden" style={{borderRadius}}>
      <img src={src} alt="" draggable={false} className="absolute inset-0 block size-full max-w-none"
        style={{objectFit:source.objectFit,objectPosition:source.objectPosition,filter:bannerPhotoFilter(photo,canvasWidth),
          transform:'scale('+source.scale+')',transformOrigin:source.transformOrigin}}/>
    </div>
    {photo.borderWidth>0&&(photo.borderOpacity??100)>0&&<span className="absolute inset-0 border-solid" style={{
      borderRadius,borderWidth:resize(photo.borderWidth),borderColor:bannerAlphaColor(photo.borderColor,photo.borderOpacity??100),
    }}/>}
  </div>;
}
