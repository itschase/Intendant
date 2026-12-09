import { bannerTextDefaults, photoDefaults } from '../shared/announcement-design';
import { decodeBannerWebp } from './banner-webp-helpers';
import { expect, it } from 'vitest';
import { announcementArtworkPayload, announcementMessageIssue, defaultAnnouncementArtwork, parseAnnouncementArtwork, resolveAnnouncementArtworkText } from '../shared/announcement-artwork';
import { validateAndRenderEmbedDraft } from '../shared/embed-validation';
import { renderAnnouncementArtwork } from '../worker/lib/announcement-artwork';

it('creates deterministic lossless WebP from legacy PNG settings with visible artwork', async () => {
  const input = { title: 'Welcome, Léa! 👋', subtitle: 'You are member #56', initials: 'L' };
  const attachment = await renderAnnouncementArtwork({ ...defaultAnnouncementArtwork, format: 'png' }, input);
  const duplicate = await renderAnnouncementArtwork({ ...defaultAnnouncementArtwork, format: 'png' }, input);
  expect(attachment).toMatchObject({ filename: 'welcome-card.webp', contentType: 'image/webp' });
  expect(duplicate.bytes).toEqual(attachment.bytes);
  const {width,height,rgba}=await decodeBannerWebp(attachment.bytes);
  expect([width,height]).toEqual([720,320]);
  expect([...rgba.subarray(0,4)]).toEqual([0x20,0x23,0x2b,255]);
  const lastRow=319*width*4;
  expect([...rgba.subarray(lastRow,lastRow+4)]).toEqual([0x3f,0x56,0x78,255]);
  expect(Buffer.from(rgba).includes(Buffer.from([0xf6,0xf7,0xfb,255]))).toBe(true);
  expect(attachment.bytes.length).toBeLessThan(25_000);
});

it('defaults to deterministic lossless WebP and reports an encoder error instead of changing format', async () => {
  const settings = { ...defaultAnnouncementArtwork, width: 320, height: 180, format: undefined };
  const input = { title: 'Welcome!', subtitle: 'Our Discord', initials: 'AL' };
  const card = await renderAnnouncementArtwork(settings, input);
  expect(card).toMatchObject({ filename: 'welcome-card.webp', contentType: 'image/webp' });
  const bytes = Buffer.from(card.bytes);
  expect(bytes.toString('ascii', 0, 4)).toBe('RIFF');
  expect(bytes.toString('ascii', 8, 16)).toBe('WEBPVP8L');
  expect((await renderAnnouncementArtwork(settings, input)).bytes).toEqual(card.bytes);
  await expect(renderAnnouncementArtwork(settings, input, async () => { throw new Error('encoder unavailable'); }))
    .rejects.toThrow('encoder unavailable');
});

it('validates allocation bounds and renders long Unicode input across all layouts', async () => {
  const invalid = { ...defaultAnnouncementArtwork, width: 1200, height: 600 };
  expect(parseAnnouncementArtwork(invalid)).toBeNull();
  expect(parseAnnouncementArtwork({ ...defaultAnnouncementArtwork, accent: 'url(javascript:...)' })).toBeNull();
  await expect(renderAnnouncementArtwork(invalid, { title: 'Welcome' })).rejects.toThrow('Invalid announcement artwork');
  const files = await Promise.all((['centered', 'left', 'right', 'text-only'] as const).map(layout => renderAnnouncementArtwork(
    { ...defaultAnnouncementArtwork, width: 320, height: 180, layout },
    { title: '漢字🙂'.repeat(500), subtitle: 'Member joined'.repeat(500) },
  )));
  expect(new Set(files.map(file => Buffer.from(file.bytes).toString('base64'))).size).toBe(4);
});

it('uses the same optional card copy for previews and deliveries, without recursive substitutions', () => {
  const card = parseAnnouncementArtwork({ ...defaultAnnouncementArtwork, title: 'Hi {member.name}', subtitle: '' })!;
  expect(resolveAnnouncementArtworkText(card, { member: '{server.name}', server: 'Home', rule: 'Joining' }))
    .toEqual({ title: 'Hi {server.name}', subtitle: '' });
  expect(resolveAnnouncementArtworkText(card, { server: 'Home', rule: 'Joining' })).toEqual({ title: 'Hi Member', subtitle: '' });
  expect(parseAnnouncementArtwork({ ...card, gradientEnd: 'bad' })).toBeNull();
  expect(parseAnnouncementArtwork({ ...card, title: '{private.email}' })).toBeNull();
  expect(parseAnnouncementArtwork({ ...card, title: 'x'.repeat(121) })).toBeNull();
});

it('renders gradient endpoints and an optional accent frame into the actual attachment', async () => {
  const settings = { ...defaultAnnouncementArtwork, format: 'png', width: 320, height: 180,
    background: '#123456', gradientEnd: '#654321', badge: 'hidden' };
  const read = async (edge: string) => {
    const {rgba: rgb}=await decodeBannerWebp((await renderAnnouncementArtwork({ ...settings, edge }, { title: '' })).bytes);
    return (x: number, y: number) => [...rgb.subarray((y * 320 + x) * 4, (y * 320 + x) * 4 + 3)];
  };
  const withoutFrame = await read('none');
  expect(withoutFrame(0, 0)).toEqual([0x12, 0x34, 0x56]);
  expect(withoutFrame(319, 179)).toEqual([0x65, 0x43, 0x21]);
  const framed = await read('frame');
  expect(framed(0, 90)).toEqual([0x3f, 0x56, 0x78]);
  expect(framed(318, 90)).toEqual([0x3f, 0x56, 0x78]);
  expect(framed(25, 90)).toEqual(withoutFrame(25, 90));
});

it('reserves one Discord component for a V2 gallery and preserves authored order', () => {
  const draft = { content: '', embeds: [], linkButtons: [], attachments: [],
    componentsV2: [{ id: 'hello', type: 'text_display' as const, content: 'Hello!' }] };
  const message = validateAndRenderEmbedDraft({ messageMode: 'components_v2', draft, senderMode: 'bot' });
  expect(announcementMessageIssue(message, true)).toBeNull();
  expect(announcementArtworkPayload(message, 'welcome-card.webp', 'above')).toMatchObject({
    flags: 32768,
    components: [{ type: 12, items: [{ media: { url: 'attachment://welcome-card.webp' } }] }, { type: 10, content: 'Hello!' }],
  });
  expect(message.discordPayload.components).toHaveLength(1);
  const full = { ...message, stats: { ...message.stats, componentCount: 40 } };
  expect(announcementMessageIssue(full, false)).toBeNull();
  expect(announcementMessageIssue(full, true)).toMatch(/remove one component/i);
});


it('renders horizontal or diagonal gradients and independently blended pattern pixels', async () => {
  const settings = { ...defaultAnnouncementArtwork, format: 'png', width: 320, height: 180,
    background: '#000000', gradientEnd: '#ffffff', edge: 'none', badge: 'hidden' };
  const read = async (overrides: Record<string, unknown>) => {
    const {rgba: rgb}=await decodeBannerWebp((await renderAnnouncementArtwork({ ...settings, ...overrides }, { title: '' })).bytes);
    return (x: number, y: number) => [...rgb.subarray((y * 320 + x) * 4, (y * 320 + x) * 4 + 3)];
  };
  const horizontal = await read({ gradientDirection: 'right' });
  expect(horizontal(0, 179)).toEqual([0, 0, 0]);
  expect(horizontal(319, 0)).toEqual([255, 255, 255]);
  const diagonal = await read({ gradientDirection: 'diagonal' });
  expect(diagonal(0, 179)).toEqual([128, 128, 128]);
  expect(diagonal(319, 179)).toEqual([255, 255, 255]);
  const dotted = await read({ gradientEnd: undefined, pattern: 'dots', patternColor: '#ff0000', patternOpacity: 40, patternSpacing: 20 });
  expect(dotted(22, 22)).toEqual([102, 0, 0]);
  expect(dotted(24, 22)).toEqual([0, 0, 0]);
  const grid = await read({ gradientEnd: undefined, pattern: 'grid', patternColor: '#00ff00', patternOpacity: 20 });
  expect(grid(24, 5)).toEqual([0, 51, 0]);
  expect(grid(5, 24)).toEqual([0, 51, 0]);
  expect(grid(24, 24)).toEqual([0, 51, 0]);
  const lines = await read({ gradientEnd: undefined, pattern: 'diagonal', patternColor: '#0000ff', patternOpacity: 60 });
  expect(lines(12, 12)).toEqual([0, 0, 153]);
  expect(lines(12, 13)).toEqual([0, 0, 0]);
});

it('persists bounded styling alongside old designs and rejects malformed styling', () => {
  const styling = { gradientDirection: 'diagonal', pattern: 'grid', patternColor: '#f0a0b0',
    patternSpacing: 80, patternOpacity: 60, textAlign: 'right' };
  expect(parseAnnouncementArtwork({ ...defaultAnnouncementArtwork, ...styling })).toMatchObject(styling);
  expect(parseAnnouncementArtwork(defaultAnnouncementArtwork)).toEqual(defaultAnnouncementArtwork);
  for (const invalid of [{ gradientDirection: 'reverse' }, { pattern: 'remote' }, { patternColor: '#123' },
    { patternSpacing: 81 }, { patternOpacity: 4 }, { patternSpacing: 24.5 }, { textAlign: 'justify' }]) {
    expect(parseAnnouncementArtwork({ ...defaultAnnouncementArtwork, ...invalid })).toBeNull();
  }
});

it('places artwork text within its content area without overwriting a badge', async () => {
  const settings = { ...defaultAnnouncementArtwork, format: 'png', width: 320, height: 180,
    edge: 'none', foreground: '#ffffff', accent: '#444444', background: '#000000' };
  const firstTextPixel = async (layout: 'left' | 'right', textAlign?: 'left' | 'center' | 'right') => {
    const {rgba: pixels}=await decodeBannerWebp((await renderAnnouncementArtwork({ ...settings, layout, textAlign }, { title: 'TEST' })).bytes);
    let left = Infinity;
    let right = -1;
    for (let y = 0; y < 180; y++) for (let x = 0; x < 320; x++) if (pixels[(y * 320 + x) * 4] === 255) {
      left = Math.min(left, x); right = Math.max(right, x);
    }
    return { left, right };
  };
  expect(await firstTextPixel('left')).toEqual(await firstTextPixel('left', 'left'));
  expect((await firstTextPixel('left', 'center')).left).toBeGreaterThan((await firstTextPixel('left', 'left')).left);
  expect((await firstTextPixel('left', 'right')).left).toBeGreaterThan((await firstTextPixel('left', 'center')).left);
  expect((await firstTextPixel('right', 'right')).right).toBeLessThan(215);
});

it('paints configurable layers in order, with opacity, placement, and viewer variables', async () => {
  const settings = { ...defaultAnnouncementArtwork, format: 'png', width: 320, height: 180, edge: 'none',
    background: '#000000', layers: [
      { kind: 'rectangle', x: 10, y: 10, width: 40, height: 40, color: '#ff0000', opacity: 100 },
      { kind: 'ellipse', x: 20, y: 20, width: 20, height: 20, color: '#0000ff', opacity: 50 },
      { kind: 'text', x: 60, y: 25, width: 30, height: 25, color: '#ffffff', opacity: 100, text: '{member.name}' },
    ] };
  const pixels = async (member: string, override?: unknown) => {
    const bytes = (await renderAnnouncementArtwork(override ?? settings, {
      title: 'Not visible in custom mode', variables: { member, rule: 'Welcome', server: 'Example' },
    })).bytes;
    return (await decodeBannerWebp(bytes)).rgba;
  };
  const data = await pixels('AL');
  const at = (x: number, y: number, rows = data) => [...rows.subarray((y * 320 + x) * 4, (y * 320 + x) * 4 + 3)];
  expect(at(96, 54)).toEqual([128, 0, 128]);
  expect(at(50, 30)).toEqual([255, 0, 0]);
  expect(at(0, 0)).toEqual([0, 0, 0]);
  expect(at(96, 54, await pixels('AL', { ...settings, layers: settings.layers.toReversed() }))).toEqual([255, 0, 0]);
  expect(data).not.toEqual(await pixels('MG'));
  expect(parseAnnouncementArtwork({ ...settings, layers: [{ ...settings.layers[0], x: 90 }] })).toBeNull();
  expect(parseAnnouncementArtwork({ ...settings, layers: [{ ...settings.layers[2], text: '{private.email}' }] })).toBeNull();
  expect(parseAnnouncementArtwork({ ...settings, layers: Array(13).fill(settings.layers[0]) })).toBeNull();
});

it('renders the Wide HD preset at native 1400 by 400 in lossless WebP',async()=>{
  const card={...defaultAnnouncementArtwork,width:1400,height:400};
  const generated=await renderAnnouncementArtwork(card,{title:'Welcome to the server',subtitle:'Member #1400',initials:'AL'});
  const {width,height}=await decodeBannerWebp(generated.bytes);
  expect([width,height]).toEqual([1400,400]);
  expect(Buffer.from(generated.bytes).toString('ascii',8,16)).toBe('WEBPVP8L');
  expect(parseAnnouncementArtwork({...card,height:500})).toBeNull();
});

it.each(['portrait', 'subtitle'] as const)('keeps the main name above the %s shadow in the encoded WebP',async(effect)=>{
  const base={
    ...defaultAnnouncementArtwork,width:400,height:220,edge:'none' as const,
    layout:effect==='portrait'?'left' as const:'text-only' as const,
    textOrder:'subtitle-first' as const,textGap:0,avatarGap:0,
    titleColor:'#fefacc',subtitleColor:'#739cff',
    titleStyle:{...bannerTextDefaults,fontSize:48,leading:95},
    subtitleStyle:{...bannerTextDefaults,fontSize:46,leading:95},
    avatar:{...photoDefaults,radius:100},
  };
  const input={title:'WELCOME',subtitle:'WELCOME',initials:'W'};
  const changed=effect==='portrait'?
    {...base,avatar:{...base.avatar,shadow:{color:'#ff00aa',opacity:100,blur:8,spread:21,x:63,y:18}}}:
    {...base,subtitleStyle:{...base.subtitleStyle,shadowColor:'#ff00aa',shadowOpacity:100,shadowBlur:6,shadowX:0,shadowY:30}};
  const reference=await decodeBannerWebp((await renderAnnouncementArtwork(base,input)).bytes);
  const withShadow=await decodeBannerWebp((await renderAnnouncementArtwork(changed,input)).bytes);
  let titleInk=0, overpainted=0, affected=0;
  for(let i=0;i<reference.rgba.length;i+=4){
    const different=reference.rgba[i]!==withShadow.rgba[i] || reference.rgba[i+1]!==withShadow.rgba[i+1] ||
      reference.rgba[i+2]!==withShadow.rgba[i+2];
    if(different) affected++;
    if(reference.rgba[i]===0xfe&&reference.rgba[i+1]===0xfa&&reference.rgba[i+2]===0xcc){
      titleInk++;
      if(different) overpainted++;
    }
  }
  expect(titleInk).toBeGreaterThan(100);
  expect(affected).toBeGreaterThan(100);
  expect(overpainted).toBe(0);
});

it('validates optional signed preset text offsets and preserves the default layout',()=>{
  expect(parseAnnouncementArtwork(defaultAnnouncementArtwork)?.titleOffsetX).toBeUndefined();
  const fields={titleOffsetX:120,titleOffsetY:-120,subtitleOffsetX:-3,subtitleOffsetY:4};
  expect(parseAnnouncementArtwork({...defaultAnnouncementArtwork,...fields})).toMatchObject(fields);
  for(const patch of [{titleOffsetX:-121},{titleOffsetY:121},{subtitleOffsetX:0.5},{subtitleOffsetY:'6'}]){
    expect(parseAnnouncementArtwork({...defaultAnnouncementArtwork,...patch})).toBeNull();
  }
  expect(parseAnnouncementArtwork({...defaultAnnouncementArtwork,titleOffsetX:0})).toEqual(parseAnnouncementArtwork(defaultAnnouncementArtwork));
});

it.each(['sans','pixel'] as const)('shifts each %s preset text line independently without moving the avatar',async(font)=>{
  const base={
    ...defaultAnnouncementArtwork,width:540,height:260,edge:'none' as const,
    titleColor:'#fefacc',subtitleColor:'#739cff',textAlign:'center' as const,
    titleStyle:{...bannerTextDefaults,font,fontSize:48},
    subtitleStyle:{...bannerTextDefaults,font,fontSize:32},
  };
  const input={title:'CHAD SHAWN',subtitle:'WELCOME',initials:''};
  const reference=await decodeBannerWebp((await renderAnnouncementArtwork(base,input)).bytes);
  const shifted=await decodeBannerWebp((await renderAnnouncementArtwork({
    ...base,titleOffsetX:4,titleOffsetY:-7,subtitleOffsetX:-13,subtitleOffsetY:9,
  },input)).bytes);
  function bounds(image:typeof reference,color:readonly[number,number,number]){
    const {rgba,width,height}=image;
    const [r,g,b]=color;
    let left=width,top=height,right=-1,bottom=-1,count=0;
    for(let i=0;i<rgba.length;i+=4){
      if(rgba[i]!==r||rgba[i+1]!==g||rgba[i+2]!==b)continue;
      const pixel=i/4,x=pixel%width,y=Math.floor(pixel/width);
      left=Math.min(left,x);top=Math.min(top,y);right=Math.max(right,x);bottom=Math.max(bottom,y);count++;
    }
    expect(count).toBeGreaterThan(20);
    return {left,top,right,bottom,count};
  }
  for(const [color,dx,dy] of [[[254,250,204],4,-7],[[115,156,255],-13,9],[[63,86,120],0,0]] as const){
    const original=bounds(reference,color);
    expect(bounds(shifted,color)).toEqual({
      left:original.left+dx,top:original.top+dy,right:original.right+dx,bottom:original.bottom+dy,count:original.count,
    });
  }
});
