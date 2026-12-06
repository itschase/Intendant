import { expect,it } from 'vitest';
import { defaultAnnouncementArtwork } from '../shared/announcement-artwork';
import { bannerTextDefaults, photoDefaults } from '../shared/announcement-design';
import { renderAnnouncementArtwork } from '../worker/lib/announcement-artwork';
import { measureBannerText,paintBannerText } from '../worker/lib/announcement-design-render';
import { decodeBannerPng } from '../worker/lib/announcement-png-input';

const typography={...bannerTextDefaults,fontSize:32,fontWeight:400,leading:100};
const lines=(plan:Awaited<ReturnType<typeof measureBannerText>>)=>plan.glyphLines.map(line=>line.map(item=>item.c).join(''));

it('does not truncate an exactly full last line or count trailing padding in centering',async()=>{
  const fit=await measureBannerText('Welcome',900,32,typography);
  const width=Math.max(fit.extents[0].width,fit.extents[0].right)-fit.extents[0].left;
  const exact=await measureBannerText('Welcome   ',width,32,typography);
  expect(lines(exact)).toEqual(['Welcome']);
  expect(exact.widths).toEqual(fit.widths);
  expect(lines(await measureBannerText('Welcome\n',width,32,typography))).toEqual(['Welcome']);
});

it('uses real ellipses only on omitted content and keeps authored hard lines when wrapping is off',async()=>{
  const noWrap={...typography,wrap:false};
  const fit=await measureBannerText('Welcome…',900,64,noWrap);
  const width=fit.widths[0]+1;
  const plan=await measureBannerText('Welcome to the announcements channel\r\nHi',width,64,noWrap);
  expect(lines(plan)).toEqual(['Welcome…','Hi']);
  const vertical=await measureBannerText('Hello\nAnother line',width,32,noWrap);
  expect(lines(vertical)).toEqual(['Hello…']);
  expect(plan.extents.every(extent=>Math.max(extent.width,extent.right)-extent.left<=width)).toBe(true);
});

it('drops hanging wrap whitespace without creating blank rows and preserves explicit empty lines',async()=>{
  const measure=await measureBannerText('First word',900,96,typography);
  const width=measure.widths[0]+5;
  const soft=await measureBannerText('First word     Next',width,96,typography);
  expect(lines(soft)).toEqual(['First word','Next']);
  const hard=await measureBannerText('A\r\n\r\nB',width,96,typography);
  expect(lines(hard)).toEqual(['A','','B']);
  const noBreak=await measureBannerText('One two\u00a0three',width+10,96,typography);
  expect(lines(noBreak)).toEqual(['One','two\u00a0three']);
  expect((await measureBannerText('one\u200btwo',900,32,typography)).glyphLines[0].map(glyph=>glyph.c).join('')).toBe('onetwo');
});

it('only renders a discretionary hyphen when its break is actually taken',async()=>{
  const fitting=await measureBannerText('micro-',900,96,typography);
  const width=fitting.widths[0]+8;
  expect(lines(await measureBannerText('micro\u00adword',width,96,typography))).toEqual(['micro-','word']);
  expect(lines(await measureBannerText('micro\u00adword',900,96,typography))).toEqual(['microword']);
});

it('does not split joined emoji, flags, combining marks, or a cluster on the input cap',async()=>{
  const plan=await measureBannerText('👩‍🔬🇨🇦q\u0301é',900,64,typography);
  expect(plan.glyphLines[0].map(glyph=>glyph.c)).toEqual(['👩‍🔬','🇨🇦','q\u0301','é']);
  expect(plan.glyphLines[0][0].info).toEqual(plan.glyphLines[0][1].info);
  const capped=await measureBannerText('A'.repeat(699)+'👩‍🔬',1200,600,{...typography,fontSize:6});
  const clusters=capped.glyphLines.flat().map(glyph=>glyph.c);
  expect(clusters.filter(item=>item==='A').length).toBe(699);
  expect(clusters.at(-1)).toBe('…');
  expect(clusters.some(item=>item.includes('👩'))).toBe(false);
});

it('never paints a giant glyph or its ellipsis beyond a narrow text box',async()=>{
  const big={...typography,fontSize:180,font:'archivo' as const};
  const painted:number[]=[];
  const plan=await measureBannerText('Wide',10,190,big);
  expect(lines(plan)).toEqual(['']);
  await paintBannerText((x)=>painted.push(x),'Wide',{x:100,y:50,w:10,h:190},[255,255,255],big,'left',1,plan);
  expect(painted).toEqual([]);
});

it('fits italic script flourishes inside their intended line when right-aligned',async()=>{
  const fancy={...typography,font:'greatvibes' as const,fontSize:72,italic:true,fontWeight:400};
  const generous=await measureBannerText('Joy',500,120,fancy);
  const line=generous.extents[0];
  expect(line.right).toBeGreaterThan(line.width);
  const width=Math.ceil(Math.max(line.right,line.width)-line.left), ink:number[]=[];
  const fitted=await measureBannerText('Joy',width,120,fancy);
  await paintBannerText((x)=>ink.push(x),'Joy',{x:23,y:13,w:width,h:120},[255,255,255],fancy,'right',1,fitted);
  expect(lines(fitted)).toEqual(['Joy']);
  expect(ink.length).toBeGreaterThan(150);
  expect(Math.min(...ink)).toBeGreaterThanOrEqual(23);
  expect(Math.max(...ink)).toBeLessThan(23+width);
});

it('exports the same 720×320 pixels as the explicitly ellipsized title',async()=>{
  const title='Welcome to the club and the next chapter';
  const style={...typography,fontSize:40,leading:100,wrap:false};
  const art={...defaultAnnouncementArtwork,width:720,height:320,format:'png',edge:'none',background:'#000000',
    layers:[{kind:'text',x:20,y:18,width:28,height:18,color:'#ffffff',opacity:100,align:'right',typography:style,text:title}]};
  const maximum=Math.round(.48*720)-Math.round(.20*720);
  const intended=lines(await measureBannerText(title,maximum,Math.round(.36*320)-Math.round(.18*320),style))[0];
  expect(intended.endsWith('…')).toBe(true);
  const overflow=await renderAnnouncementArtwork(art,{title:''});
  const explicit=await renderAnnouncementArtwork({...art,layers:[{...art.layers[0],text:intended}]},{title:''});
  expect(overflow.bytes).toEqual(explicit.bytes);
  const result=(await decodeBannerPng(overflow.bytes))!;
  let pixels=0,minX=720,maxX=0;
  for(let y=0;y<320;y++)for(let x=0;x<720;x++){
    if(result.rgba[(y*720+x)*4]>40){pixels++;minX=Math.min(x,minX);maxX=Math.max(x,maxX);}
  }
  expect(pixels).toBeGreaterThan(300);
  expect(minX).toBeGreaterThanOrEqual(144);
  expect(maxX).toBeLessThan(144+maximum);
});


function enclosedDarkPixels(raster:NonNullable<Awaited<ReturnType<typeof decodeBannerPng>>>) {
  const w=120,h=115;
  const dark=(index:number)=>raster.rgba[((105+Math.floor(index/w))*raster.width+300+index%w)*4]<=100;
  const visited=new Uint8Array(w*h);
  const queue=[0];visited[0]=1;
  for(let head=0;head<queue.length;head++){
    const i=queue[head],x=i%w;
    for(const j of [x>0?i-1:-1,x<w-1?i+1:-1,i-w,i+w]){
      if(j>=0&&j<w*h&&!visited[j]&&dark(j)){visited[j]=1;queue.push(j);}
    }
  }
  let enclosed=0;
  for(let i=0;i<visited.length;i++)if(!visited[i]&&dark(i))enclosed++;
  return enclosed;
}
function displayInkWidth(raster:NonNullable<Awaited<ReturnType<typeof decodeBannerPng>>>) {
  let left=raster.width,right=0;
  for(let y=100;y<220;y++)for(let x=300;x<420;x++){
    const value=raster.rgba[(y*raster.width+x)*4];if(value<200)continue;
    left=Math.min(left,x);right=Math.max(right,x);
  }
  return right-left+1;
}
it.each(['bungee','anton'] as const)('keeps 72px saved Heavy %s counters open with either zero or a matching 2px outline',async font=>{
  const images=await Promise.all([0,2].map(async outline=>{
    const out=await renderAnnouncementArtwork({...defaultAnnouncementArtwork,format:'png',layout:'text-only',
      edge:'none',foreground:'#ffffff',background:'#2a1914',titleStyle:{...typography,font,fontSize:72,fontWeight:900,
        outline,outlineColor:'#ffffff'}},{title:'A'});
    return (await decodeBannerPng(out.bytes))!;
  }));
  expect(images.map(enclosedDarkPixels).every(area=>area>=25)).toBe(true);
  expect(displayInkWidth(images[1])-displayInkWidth(images[0])).toBeGreaterThanOrEqual(3);
});

it.each(['centered','left','text-only'] as const)('fits oversized %s preset typography within one 720×320 canvas',async layout=>{
  const art={...defaultAnnouncementArtwork,width:720,height:320,format:'png',layout,edge:'none',background:'#000000',
    titleColor:'#ff2222',subtitleColor:'#44ff44',avatar:{...photoDefaults,radius:100},avatarScale:160,
    avatarGap:62,textGap:48,inset:60,titleStyle:{...typography,fontSize:220,leading:220},subtitleStyle:{...typography,fontSize:220,leading:220}};
  const avatar={width:4,height:4,rgba:Uint8Array.from({length:64},(_,i)=>[21,65,235,255][i%4])};
  const out=await renderAnnouncementArtwork(art,{title:'Welcome',subtitle:'Chase',avatar});
  const raster=(await decodeBannerPng(out.bytes))!;
  const bands=Array.from({length:3},()=>({first:320,last:-1,pixels:0}));
  for(let y=0;y<raster.height;y++)for(let x=0;x<raster.width;x++){
    const i=(y*raster.width+x)*4;
    const [r,g,b]=raster.rgba.subarray(i,i+3);
    const index=b>170&&r<100?0:r>170&&g<110?1:g>170&&r<110?2:-1;
    if(index<0)continue;
    const band=bands[index];band.first=Math.min(y,band.first);band.last=Math.max(y,band.last);band.pixels++;
  }
  expect(bands.slice(1).every(band=>band.pixels>50)).toBe(true);
  expect(bands[1].first).toBeGreaterThan(0);
  expect(bands[1].last).toBeLessThan(bands[2].first);
  expect(bands[2].last).toBeLessThan(319);
  if(layout==='text-only')expect(bands[0].pixels).toBe(0);
  else {
    expect(bands[0].pixels).toBeGreaterThan(50);
    expect(bands[0].first).toBeGreaterThan(0);
    expect(bands[0].last).toBeLessThan(319);
    if(layout==='centered')expect(bands[0].last).toBeLessThan(bands[1].first);
  }
});
