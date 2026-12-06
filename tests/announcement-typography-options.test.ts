import { expect, it } from 'vitest';
import { bannerFontLabels, bannerFontNativeWeight, bannerScriptNamePairing,
  bannerTextDefaults, bannerTextSizeMax, parseBannerTypography, type BannerFont,
} from '../shared/announcement-design';
import { parseAnnouncementArtwork, defaultAnnouncementArtwork } from '../shared/announcement-artwork';

it('uses native font weights, validates each new font ID, and preserves bold and script values together',()=>{
  const faces={spartan:900,oxanium:700,cormorant:600,greatvibes:400,mrdafoe:400,kalam:700} as const;
  for(const [id,weight] of Object.entries(faces)){
    const font=id as BannerFont;
    expect(bannerFontNativeWeight(font)).toBe(weight);
    expect(bannerFontLabels[font]).toBeTruthy();
    expect(parseBannerTypography({...bannerTextDefaults,font,fontWeight:weight})).toMatchObject({font,fontWeight:weight});
  }
  expect(bannerFontNativeWeight('archivo')).toBe(900);
  const patch=bannerScriptNamePairing();
  expect(patch).toMatchObject({title:'{member.name}',subtitle:'{event.title}',textOrder:'subtitle-first',
    titleStyle:{font:'barlow',fontWeight:900,casing:'uppercase'},subtitleStyle:{font:'greatvibes',fontWeight:400,casing:'none'}});
  const normalized=parseAnnouncementArtwork({...defaultAnnouncementArtwork,...patch});
  expect(normalized).toMatchObject(patch);
});

it('accepts tighter controls for mixed opacity and bigger export text without changing a legacy style',()=>{
  const legacy=JSON.parse(JSON.stringify({...bannerTextDefaults,textOpacity:undefined}));
  expect(parseBannerTypography(legacy)?.textOpacity).toBe(100);
  const style={...bannerTextDefaults,font:'greatvibes',fontSize:bannerTextSizeMax,textOpacity:37} as const;
  expect(parseBannerTypography(style)).toEqual(style);
  expect(parseBannerTypography({...style,textOpacity:0})?.textOpacity).toBe(0);
  expect(parseBannerTypography({...style,textOpacity:101})).toBeNull();
  expect(parseBannerTypography({...style,textOpacity:1.5})).toBeNull();
  expect(parseBannerTypography({...style,fontSize:bannerTextSizeMax+1})).toBeNull();
});
