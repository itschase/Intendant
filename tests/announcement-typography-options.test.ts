import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { URL } from 'node:url';
import { expect, it } from 'vitest';
import { bannerFontLabels, bannerFontNativeWeight, bannerScriptNamePairing,
  bannerTextDefaults, bannerTextSizeMax, parseBannerTypography, type BannerFont,
} from '../shared/announcement-design';
import { parseAnnouncementArtwork, defaultAnnouncementArtwork } from '../shared/announcement-artwork';
import { renderAnnouncementArtwork } from '../worker/lib/announcement-artwork';
import { measureBannerText } from '../worker/lib/announcement-design-render';
import { decodeBannerWebp } from './banner-webp-helpers';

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

it('serves real browser fonts and distinct exact lossless glyphs for the new families',async()=>{
  const css=readFileSync(new URL('../src/assets/banner-fonts/faces.css',import.meta.url),'utf8');
  const fingerprints=new Set<string>();
  for(const [font,weight] of [['sans',400],['unbounded',600],['dmserif',400],['lilita',400]] as const){
    expect(bannerFontNativeWeight(font)).toBe(weight);
    expect(parseBannerTypography({...bannerTextDefaults,font,fontWeight:weight})?.font).toBe(font);
    expect(css).toContain('font-family: "Intendant Banner '+font+'"; src: url("./'+font+'.woff2")');
    const outlines=readFileSync(new URL('../src/assets/banner-fonts/'+font+'.woff2',import.meta.url));
    expect(outlines.subarray(0,4).toString()).toBe('wOF2');
    if(font!=='sans')expect(outlines.length).toBeLessThan(24_000);
    const titleStyle={...bannerTextDefaults,font,fontWeight:weight,fontSize:86,shadowOpacity:0,outline:0};
    const plan=await measureBannerText('Chase',700,210,titleStyle);
    expect(plan.glyphLines[0].every(glyph=>glyph.density===144)).toBe(true);
    const {bytes,contentType}=await renderAnnouncementArtwork({
      ...defaultAnnouncementArtwork,width:760,height:260,layout:'text-only',edge:'none',titleStyle,
    },{title:'Chase'});
    expect(contentType).toBe('image/webp');
    expect(Buffer.from(bytes).subarray(8,16).toString()).toBe('WEBPVP8L');
    const decoded=await decodeBannerWebp(bytes);
    expect([decoded.width,decoded.height]).toEqual([760,260]);
    fingerprints.add(createHash('sha256').update(decoded.rgba).digest('hex'));
  }
  expect(fingerprints.size).toBe(4);
});

it('keeps accented Latin in Unbounded and uses Noto Sans when its subset has no glyph',async()=>{
  const input='AéЖ';
  const western=await measureBannerText(input,400,200,{...bannerTextDefaults,font:'unbounded',fontSize:32,fontWeight:600});
  const noto=await measureBannerText(input,400,200,{...bannerTextDefaults,font:'sans',fontSize:32,fontWeight:400});
  const [plain,accented,fallback]=western.glyphLines[0];
  expect(accented.ink).toBe(plain.ink);
  expect(fallback.ink).toBe(noto.glyphLines[0][2].ink);
  expect(fallback.ink).not.toBe(plain.ink);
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
