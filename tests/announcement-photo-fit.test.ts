import { expect, it } from 'vitest';
import { announcementPresetTextColor, defaultAnnouncementArtwork, parseAnnouncementArtwork } from '../shared/announcement-artwork';
import { bannerPhotoFitGeometry, bannerPhotoFitPlacement, photoDefaults } from '../shared/announcement-design';

it.each([
  ['cover', 240, 80, 360,120,-180,-8],
  ['contain',120, 40, 180,60,-45,4],
  ['stretch',120,80,180,120,-45,-8],
] as const)('keeps %s sampling pinned to the same focal point as CSS at 150% zoom', (fit, baseW,baseH,width,height,left,top) => {
  const frameW=120,frameH=80;
  const style={...photoDefaults,fit,zoom:150,focalX:75,focalY:20,rotation:37};
  const cropped=bannerPhotoFitGeometry(frameW,frameH,300,100,style);
  expect(cropped).toEqual({width,height,left,top});
  const placement=bannerPhotoFitPlacement(style);
  expect(placement).toEqual({objectFit:fit==='stretch'?'fill':fit,objectPosition:'75% 20%',
    transformOrigin:'75% 20%',scale:1.5,rotation:37});
  // object-position aligns the unscaled fitted content. The browser then
  // applies its own zoom around the focal point on the clipping frame.
  const origin=[90,16];
  const browserLeft=origin[0]+placement.scale*((frameW-baseW)*.75-origin[0]);
  const browserTop=origin[1]+placement.scale*((frameH-baseH)*.20-origin[1]);
  expect({left:browserLeft,top:browserTop}).toEqual({left,top});
});

it('moves real content with focal shifts and does not treat zoom or rotation as a resized border',()=>{
  const style={...photoDefaults,fit:'contain' as const,rotation:-32,zoom:200,focalX:0,focalY:100,borderWidth:16,radius:50};
  const crop=bannerPhotoFitGeometry(120,80,100,300,style);
  expect(crop.width).toBeCloseTo(53.3333333333);
  expect(crop.height).toBe(160);
  expect(crop.left).toBe(0);
  expect(crop.top).toBe(-80);
  const adjustedFrame={...style,rotation:110,borderWidth:0,radius:0};
  expect(bannerPhotoFitGeometry(120,80,100,300,adjustedFrame)).toEqual(crop);
  expect(bannerPhotoFitGeometry(120,80,100,300,{...style,focalX:100,focalY:0}).left).toBeCloseTo(66.6666666667);
});

it('retains and validates independent title and subtitle colors with the original foreground as fallback',()=>{
  const legacy=parseAnnouncementArtwork({...defaultAnnouncementArtwork,foreground:'#123456'})!;
  expect(legacy).not.toHaveProperty('titleColor');
  expect(legacy).not.toHaveProperty('subtitleColor');
  expect(announcementPresetTextColor(legacy,'title')).toBe('#123456');
  expect(announcementPresetTextColor(legacy,'subtitle')).toBe('#123456');
  const titleOnly=parseAnnouncementArtwork({...legacy,titleColor:'#af3424'})!;
  expect(announcementPresetTextColor(titleOnly,'title')).toBe('#af3424');
  expect(announcementPresetTextColor(titleOnly,'subtitle')).toBe('#123456');
  const both=parseAnnouncementArtwork({...titleOnly,subtitleColor:'#Cc33EF'})!;
  expect(parseAnnouncementArtwork(JSON.parse(JSON.stringify(both)))).toMatchObject({titleColor:'#af3424',subtitleColor:'#Cc33EF'});
  expect(announcementPresetTextColor(both,'subtitle')).toBe('#Cc33EF');
  expect(parseAnnouncementArtwork({...legacy,titleColor:'#123'})).toBeNull();
  expect(parseAnnouncementArtwork({...legacy,subtitleColor:'rgba(0,0,0,.5)'})).toBeNull();
});
