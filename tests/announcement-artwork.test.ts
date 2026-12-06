import { inflateSync } from 'node:zlib';
import { expect, it } from 'vitest';
import { announcementArtworkPayload, announcementMessageIssue, defaultAnnouncementArtwork, parseAnnouncementArtwork, resolveAnnouncementArtworkText } from '../shared/announcement-artwork';
import { validateAndRenderEmbedDraft } from '../shared/embed-validation';
import { renderAnnouncementArtwork } from '../worker/lib/announcement-artwork';

it('creates a deterministic RGB PNG with visible artwork', async () => {
  const input = { title: 'Welcome, Léa! 👋', subtitle: 'You are member #56', initials: 'L' };
  const attachment = await renderAnnouncementArtwork({ ...defaultAnnouncementArtwork, format: 'png' }, input);
  const duplicate = await renderAnnouncementArtwork({ ...defaultAnnouncementArtwork, format: 'png' }, input);
  expect(attachment).toMatchObject({ filename: 'welcome-card.png', contentType: 'image/png' });
  expect(duplicate.bytes).toEqual(attachment.bytes);
  const png = Buffer.from(attachment.bytes);
  expect([...png.subarray(0, 8)]).toEqual([137, 80, 78, 71, 13, 10, 26, 10]);
  expect(png.toString('ascii', 12, 16)).toBe('IHDR');
  expect(png.readUInt32BE(16)).toBe(720);
  expect(png.readUInt32BE(20)).toBe(320);
  expect(png.toString('ascii', 37, 41)).toBe('IDAT');
  const rgb = inflateSync(png.subarray(41, 41 + png.readUInt32BE(33)));
  const stride = 720 * 3 + 1;
  expect(rgb.length).toBe(stride * 320);
  expect([...rgb.subarray(0, 4)]).toEqual([0, 0x20, 0x23, 0x2b]);
  expect([...rgb.subarray(319 * stride + 1, 319 * stride + 4)]).toEqual([0x3f, 0x56, 0x78]);
  expect(rgb.includes(Buffer.from([0xf6, 0xf7, 0xfb]))).toBe(true);
  expect(png.length).toBeLessThan(25_000);
});

it('defaults to deterministic lossless WebP and falls back before delivery on encoder error', async () => {
  const settings = { ...defaultAnnouncementArtwork, width: 320, height: 180, format: undefined };
  const input = { title: 'Welcome!', subtitle: 'Our Discord', initials: 'AL' };
  const card = await renderAnnouncementArtwork(settings, input);
  expect(card).toMatchObject({ filename: 'welcome-card.webp', contentType: 'image/webp' });
  const bytes = Buffer.from(card.bytes);
  expect(bytes.toString('ascii', 0, 4)).toBe('RIFF');
  expect(bytes.toString('ascii', 8, 16)).toBe('WEBPVP8L');
  expect((await renderAnnouncementArtwork(settings, input)).bytes).toEqual(card.bytes);
  const fallback = await renderAnnouncementArtwork(settings, input, async () => { throw new Error('encoder unavailable'); });
  expect(fallback).toMatchObject({ filename: 'welcome-card.png', contentType: 'image/png' });
  expect([...fallback.bytes.subarray(0, 4)]).toEqual([137, 80, 78, 71]);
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
    const png = Buffer.from((await renderAnnouncementArtwork({ ...settings, edge }, { title: '' })).bytes);
    const rgb = inflateSync(png.subarray(41, 41 + png.readUInt32BE(33)));
    return (x: number, y: number) => [...rgb.subarray(y * 961 + x * 3 + 1, y * 961 + x * 3 + 4)];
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
  expect(announcementArtworkPayload(message, 'welcome-card.png', 'above')).toMatchObject({
    flags: 32768,
    components: [{ type: 12, items: [{ media: { url: 'attachment://welcome-card.png' } }] }, { type: 10, content: 'Hello!' }],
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
    const png = Buffer.from((await renderAnnouncementArtwork({ ...settings, ...overrides }, { title: '' })).bytes);
    const rgb = inflateSync(png.subarray(41, 41 + png.readUInt32BE(33)));
    return (x: number, y: number) => [...rgb.subarray(y * 961 + x * 3 + 1, y * 961 + x * 3 + 4)];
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
    const png = Buffer.from((await renderAnnouncementArtwork({ ...settings, layout, textAlign }, { title: 'TEST' })).bytes);
    const pixels = inflateSync(png.subarray(41, 41 + png.readUInt32BE(33)));
    let left = Infinity;
    let right = -1;
    for (let y = 0; y < 180; y++) for (let x = 0; x < 320; x++) if (pixels[y * 961 + x * 3 + 1] === 255) {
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
    const bytes = Buffer.from((await renderAnnouncementArtwork(override ?? settings, {
      title: 'Not visible in custom mode', variables: { member, rule: 'Welcome', server: 'Example' },
    })).bytes);
    return inflateSync(bytes.subarray(41, 41 + bytes.readUInt32BE(33)));
  };
  const data = await pixels('AL');
  const at = (x: number, y: number, rows = data) => [...rows.subarray(y * 961 + x * 3 + 1, y * 961 + x * 3 + 4)];
  expect(at(96, 54)).toEqual([128, 0, 128]);
  expect(at(50, 30)).toEqual([255, 0, 0]);
  expect(at(0, 0)).toEqual([0, 0, 0]);
  expect(at(96, 54, await pixels('AL', { ...settings, layers: settings.layers.toReversed() }))).toEqual([255, 0, 0]);
  expect(data).not.toEqual(await pixels('MG'));
  expect(parseAnnouncementArtwork({ ...settings, layers: [{ ...settings.layers[0], x: 90 }] })).toBeNull();
  expect(parseAnnouncementArtwork({ ...settings, layers: [{ ...settings.layers[2], text: '{private.email}' }] })).toBeNull();
  expect(parseAnnouncementArtwork({ ...settings, layers: Array(13).fill(settings.layers[0]) })).toBeNull();
});
