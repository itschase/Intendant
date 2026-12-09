// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import { CreatorArtworkDialog } from '../src/components/CreatorArtworkDialog';
import { detectArtworkMark, platformArtworkMarks } from '../src/lib/creator-artwork-marks';
import * as artwork from '../src/lib/creator-artwork';
import * as recipes from '../src/lib/creator-artwork-recipes';
import { ARTWORK_MAX_BYTES, artworkPercent, coverCrop, decodeArtworkStyleCode, encodeArtworkStyleCode, exportArtwork, logoStylePresets, putCreatorCover } from '../src/lib/creator-artwork';

afterEach(() => { cleanup(); localStorage.clear(); vi.restoreAllMocks(); vi.unstubAllGlobals(); });

it('offers official stock variants, without a TikTok substitute, and lets me add glow without recoloring stock marks', async () => {
  expect(Object.keys(platformArtworkMarks)).toEqual(['youtube', 'twitch', 'kick', 'instagram']);
  expect(detectArtworkMark(' TikTok ')).toBeUndefined();
  expect(detectArtworkMark('Unlisted platform')).toBeUndefined();
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(null);
  render(<CreatorArtworkDialog platform="Twitch" />);
  fireEvent.click(screen.getByRole('button', { name: 'Design cover' }));
  const dialog = within(screen.getByRole('dialog'));
  expect(dialog.getByRole('combobox', { name: 'Platform mark' })).toHaveTextContent('Twitch');
  expect(dialog.getByRole('spinbutton', { name: 'Glow (px)' })).toHaveValue(0);
  fireEvent.click(dialog.getByRole('button', { name: 'Soft glow' }));
  expect(dialog.getByRole('spinbutton', { name: 'Glow (px)' })).toHaveValue(24);
  expect(dialog.queryByLabelText('Logo tint')).toBeNull();
  expect(dialog.getByRole('combobox', { name: 'Official logo variant' })).toHaveTextContent('Purple Glitch');
  expect(dialog.getByRole('spinbutton', { name: 'Horizontal position (%)' })).toHaveValue(85);
  expect(dialog.getByLabelText(/Upload a custom logo/)).toBeEnabled();
  expect(dialog.getByRole('button', { name: 'Download WebP' })).toBeDisabled();
  fireEvent.click(dialog.getByRole('button', { name: 'Centered' }));
  expect(dialog.getByRole('spinbutton', { name: 'Horizontal position (%)' })).toHaveValue(50);
  fireEvent.click(dialog.getByRole('button', { name: 'Bottom right' }));
  expect(dialog.getByRole('spinbutton', { name: 'Horizontal position (%)' })).toHaveValue(85);
  fireEvent.click(dialog.getByRole('button', { name: 'Remove Twitch' }));
  expect(dialog.getByRole('combobox', { name: 'Platform mark' })).toHaveTextContent('No platform mark');
});

it('centers a wide background without distorting it and bounds logo positions', () => {
  expect(coverCrop(2400, 900, 1200, 675)).toEqual({ x: 400, y: 0, w: 1600, h: 900 });
  expect(artworkPercent(-3, 300)).toBe(0);
  expect(artworkPercent(304, 300)).toBe(100);
  expect(artworkPercent(75, 300)).toBe(25);
});

it('shares a custom style between platform covers without replacing their marks', () => {
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(null);
  const scope = 'same-account-and-server';
  render(<CreatorArtworkDialog platform="Twitch" recipeScope={scope} />);
  fireEvent.click(screen.getByRole('button', { name: 'Design cover' }));
  const position = screen.getByRole('spinbutton', { name: 'Horizontal position (%)' });
  fireEvent.change(position, { target: { value: '73' } });
  fireEvent.blur(position);
  fireEvent.click(screen.getByRole('button', { name: 'Save logo style' }));
  cleanup();
  render(<CreatorArtworkDialog platform="YouTube" recipeScope={scope} />);
  fireEvent.click(screen.getByRole('button', { name: 'Design cover' }));
  fireEvent.click(screen.getByRole('button', { name: 'Use saved style' }));
  expect(screen.getByRole('combobox', { name: 'Platform mark' })).toHaveTextContent('YouTube');
  expect(screen.getByRole('spinbutton', { name: 'Horizontal position (%)' })).toHaveValue(73);
});

it('rejects non-style fields, unsupported versions, coercion, and out-of-range transfer values', () => {
  const style = logoStylePresets.whiteGlow;
  const code = encodeArtworkStyleCode({ ...style, image: { fake: 'not transferred' } } as typeof style);
  expect(JSON.parse(code)).toEqual({ v: 1, ...style });
  expect(decodeArtworkStyleCode(code)).toEqual(style);
  for (const extras of [{ v: 2 }, { x: '20' }, { size: 2 }, { glow: 61 }, { glowColor: 'red' },
    { tint: 0 }, { image: 'https://example.test/private.webp' }, { accountId: '123' }]) {
    expect(decodeArtworkStyleCode(JSON.stringify({ v: 1, ...style, ...extras }))).toBeNull();
  }
  expect(decodeArtworkStyleCode(' '.repeat(256) + code)).toBeNull();
  expect(decodeArtworkStyleCode('not JSON')).toBeNull();
});

it('copies a short style from Design cover, then applies it only to a selected logo on another server', async () => {
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(null);
  const fetchMock = vi.fn();
  vi.stubGlobal('fetch', fetchMock);
  render(<CreatorArtworkDialog platform="Twitch" recipeScope="account:source-server" />);
  fireEvent.click(screen.getByRole('button', { name: 'Design cover' }));
  const sourceDialog = within(screen.getByRole('dialog'));
  fireEvent.click(sourceDialog.getByRole('button', { name: 'Centered' }));
  fireEvent.click(sourceDialog.getByText('Transfer logo style'));
  fireEvent.click(sourceDialog.getByRole('button', { name: 'Copy current style' }));
  const code = (sourceDialog.getByRole('textbox', { name: 'Logo style code' }) as HTMLTextAreaElement).value;
  await sourceDialog.findByText(/Select the code and copy it|Logo style copied/);
  expect(JSON.parse(code)).toMatchObject({ v: 1, x: 50, y: 50, size: 28, tint: null, glow: 0 });
  cleanup();

  render(<CreatorArtworkDialog platform="Instagram" recipeScope="account:destination-server" />);
  fireEvent.click(screen.getByRole('button', { name: 'Design cover' }));
  const destinationDialog = within(screen.getByRole('dialog'));
  fireEvent.click(destinationDialog.getByText('Transfer logo style'));
  const codeField = destinationDialog.getByRole('textbox', { name: 'Logo style code' });
  fireEvent.change(codeField, { target: { value: JSON.stringify({ ...JSON.parse(code), logoUrl: 'https://example.test/logo' }) } });
  fireEvent.click(destinationDialog.getByRole('button', { name: 'Apply style code' }));
  expect(destinationDialog.getByRole('alert')).toHaveTextContent('Paste a valid Intendant logo style code.');
  expect(destinationDialog.getByRole('spinbutton', { name: 'Horizontal position (%)' })).toHaveValue(85);
  fireEvent.change(codeField, { target: { value: code } });
  fireEvent.click(destinationDialog.getByRole('button', { name: 'Apply style code' }));
  expect(destinationDialog.getByText('Style applied to Instagram.')).toBeVisible();
  expect(destinationDialog.getByRole('combobox', { name: 'Platform mark' })).toHaveTextContent('Instagram');
  expect(destinationDialog.getByRole('spinbutton', { name: 'Horizontal position (%)' })).toHaveValue(50);
  expect(destinationDialog.getByRole('button', { name: 'Use saved style' })).toBeDisabled();
  expect(fetchMock).not.toHaveBeenCalled();
});

it('saves the editable original and restores controls for the same account, server, and cover', async () => {
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(null);
  vi.spyOn(HTMLCanvasElement.prototype, 'toBlob')
    .mockImplementation(callback => callback(new Blob(['cover'], { type: 'image/webp' })));
  vi.stubGlobal('createImageBitmap', vi.fn(async () => ({ width: 1200, height: 675, close: vi.fn() })));
  vi.spyOn(artwork, 'loadOfficialMark').mockResolvedValue({ width: 512, height: 512, close: vi.fn() } as unknown as ImageBitmap);
  const save = vi.spyOn(recipes, 'saveArtworkRecipe').mockResolvedValue(undefined);
  const restore = vi.spyOn(recipes, 'readArtworkRecipe');
  const scope = 'test-account:test-server';
  const url = 'https://intendant.test/media/saved';
  const onApply = vi.fn(async () => url);
  const view = render(<CreatorArtworkDialog platform="Twitch" onApply={onApply} recipeScope={scope} />);
  fireEvent.click(screen.getByRole('button', { name: 'Design cover' }));
  const dialog = within(screen.getByRole('dialog'));
  const file = new File(['background'], 'background.png', { type: 'image/png' });
  fireEvent.change(dialog.getByLabelText('Background image'), { target: { files: [file] } });
  await waitFor(() => expect(dialog.getByRole('button', { name: 'Use as cover' })).toBeEnabled());
  fireEvent.click(dialog.getByRole('button', { name: 'Centered' }));
  fireEvent.click(dialog.getByRole('button', { name: 'Use as cover' }));
  await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
  expect(onApply).toHaveBeenCalledExactlyOnceWith(expect.any(Blob));
  const [storedScope, storedUrl, recipe] = save.mock.calls[0];
  expect([storedScope, storedUrl]).toEqual([scope, url]);
  expect(recipe.background).toBe(file);
  expect(recipe.layers).toMatchObject([{ mark: 'twitch', x: 50, y: 50, glow: 0 }]);
  expect(recipe.layers[0]).not.toHaveProperty('image');
  restore.mockResolvedValueOnce(recipe);
  view.rerender(<CreatorArtworkDialog platform="Twitch" onApply={onApply} recipeScope={scope} coverUrl={url} />);
  fireEvent.click(screen.getByRole('button', { name: 'Design cover' }));
  await waitFor(() => expect(screen.getByRole('spinbutton', { name: 'Horizontal position (%)' })).toHaveValue(50));
  expect(restore).toHaveBeenCalledExactlyOnceWith(scope, url);
});

it('tries smaller WebP encodes before accepting an oversized cover', async () => {
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(null);
  const small = new Blob(['webp'], { type: 'image/webp' });
  const tooLarge = new Blob([new Uint8Array(ARTWORK_MAX_BYTES + 1)], { type: 'image/webp' });
  const encoder = vi.spyOn(HTMLCanvasElement.prototype, 'toBlob')
    .mockImplementationOnce(cb => cb(tooLarge)).mockImplementationOnce(cb => cb(small));
  await expect(exportArtwork({} as ImageBitmap, [])).resolves.toBe(small);
  expect(encoder).toHaveBeenNthCalledWith(1, expect.any(Function), 'image/webp', .96);
  expect(encoder).toHaveBeenNthCalledWith(2, expect.any(Function), 'image/webp', .9);
});

it('uploads only the composite through the existing guild media route', async () => {
  const url = 'https://intendant.test/media/rendered-cover';
  const fetchMock = vi.fn(async () => Response.json({ asset: { discordFetchUrl: url } }, { status: 201 }));
  vi.stubGlobal('fetch', fetchMock);
  await expect(putCreatorCover('test-guild', 'csrf', 'YouTube cover', new Blob(['cover'], { type: 'image/webp' }))).resolves.toBe(url);
  expect(fetchMock).toHaveBeenCalledExactlyOnceWith('/api/guilds/test-guild/media', {
    method: 'POST', credentials: 'same-origin', headers: { 'Content-Type': 'application/json', 'X-CSRF-Token': 'csrf' },
    body: JSON.stringify({ name: 'YouTube cover', kind: 'banner', sourceType: 'generated_card', dataUri: 'data:image/webp;base64,Y292ZXI=' }),
  });
});

it('loads a current post thumbnail into the designer and offers the official logo variants', async () => {
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(null);
  vi.stubGlobal('createImageBitmap', vi.fn(async () => ({ width: 1200, height: 675, close: vi.fn() })));
  vi.spyOn(artwork, 'loadOfficialMark').mockResolvedValue({ width: 512, height: 512, close: vi.fn() } as unknown as ImageBitmap);
  const loadSource = vi.fn(async () => new File(['thumb'], 'thumbnail.jpg', { type: 'image/jpeg' }));
  render(<CreatorArtworkDialog platform="YouTube" target="post" loadSource={loadSource} onApply={vi.fn()} />);
  fireEvent.click(screen.getByRole('button', { name: 'Design post preview' }));
  const dialog = within(screen.getByRole('dialog'));
  fireEvent.click(dialog.getByRole('button', { name: 'Load current thumbnail' }));
  await waitFor(() => expect(dialog.getByRole('button', { name: 'Use as post preview' })).toBeEnabled());
  expect(dialog.getByRole('combobox', { name: 'Official logo variant' })).toHaveTextContent('Red play icon');
  fireEvent.click(dialog.getByText('Frame the thumbnail'));
  expect(dialog.getByRole('spinbutton', { name: 'Zoom (%)' })).toHaveValue(100);
  expect(loadSource).toHaveBeenCalledTimes(1);
});

it('saves only the edited transparent logo layers for future posts and restores their effects', async () => {
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(null);
  const bitmap = { width: 512, height: 512, close: vi.fn() } as unknown as ImageBitmap;
  vi.stubGlobal('createImageBitmap', vi.fn(async () => bitmap));
  vi.spyOn(artwork, 'loadOfficialMark').mockResolvedValue(bitmap);
  const layer = new Blob(['transparent logo layer'], { type: 'image/webp' });
  const encode = vi.spyOn(artwork, 'exportCreatorLogoOverlay').mockResolvedValue(layer);
  const save = vi.spyOn(recipes, 'saveArtworkRecipe').mockResolvedValue(undefined);
  const restore = vi.spyOn(recipes, 'readArtworkRecipe');
  const url = 'https://intendant.test/api/media/public/media_12345678/token_12345678';
  const apply = vi.fn(async () => url);
  const oneOff = vi.fn();
  const loadSource = vi.fn(async () => new File(['thumb'], 'thumbnail.jpg', { type: 'image/jpeg' }));
  const props = { platform: 'YouTube', target: 'post' as const, recipeScope: 'test:scope',
    loadSource, onApply: oneOff, onApplyReusableLogo: apply };
  const view = render(<CreatorArtworkDialog {...props} />);
  fireEvent.click(screen.getByRole('button', { name: 'Design post preview' }));
  fireEvent.click(screen.getByRole('button', { name: 'Load current thumbnail' }));
  await waitFor(() => expect(screen.getByRole('button', { name: 'Use as post preview' })).toBeEnabled());
  fireEvent.click(screen.getByRole('button', { name: 'Soft glow' }));
  fireEvent.click(screen.getByRole('button', { name: 'Centered' }));
  fireEvent.click(screen.getByRole('checkbox', { name: /Apply this logo style to future uploads/ }));
  fireEvent.click(screen.getByRole('button', { name: 'Use this logo style' }));
  await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
  expect(encode).toHaveBeenCalledExactlyOnceWith([expect.objectContaining({ x: 50, y: 50, glow: 24, image: bitmap })]);
  expect(apply).toHaveBeenCalledExactlyOnceWith(layer);
  expect(oneOff).not.toHaveBeenCalled();
  const [scope, key, recipe] = save.mock.calls[0];
  expect([scope,key]).toEqual(['test:scope',url]);
  restore.mockResolvedValueOnce(recipe);
  view.rerender(<CreatorArtworkDialog {...props} reusableLogoUrl={url} />);
  fireEvent.click(screen.getByRole('button', { name: 'Design post preview' }));
  await waitFor(() => expect(screen.getByRole('spinbutton', { name: 'Glow (px)' })).toHaveValue(24));
  expect(screen.getByRole('checkbox', { name: /Apply this logo style/ })).toBeChecked();
});
