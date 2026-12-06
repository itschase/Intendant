// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest';
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { AnnouncementsView } from '../src/components/AnnouncementsView';
import { FixturePreviewAdapter } from '../src/fixture/fixture-adapter';
import { defaultAnnouncementArtwork } from '../shared/announcement-artwork';
import { bannerTextDefaults, bannerFontNativeWeight, type BannerFont } from '../shared/announcement-design';

const GUILD_ID = '100000000000000001';
const STORAGE_KEY = `intendant:fixture:announcements:${GUILD_ID}`;
const TITLE = 'Chase';
const CANVAS_W = 720;
const CANVAS_H = 320;
const FONT: BannerFont = 'oswald';

function makeWorkspace() {
  return {
    eventRules: [
      {
        id: 'announcement-join', name: 'Welcome', kind: 'join', enabled: 0, channel_id: '',
        wait_for_screening: 0,
        artwork_json: JSON.stringify({
          ...defaultAnnouncementArtwork,
          width: CANVAS_W, height: CANVAS_H, canvasRadius: 34,
          layout: 'text-only' as const, edge: 'none' as const,
          background: '#000000', foreground: '#ffffff',
          title: TITLE,
          titleStyle: {
            ...bannerTextDefaults,
            font: FONT,
            fontSize: 103,
            fontWeight: bannerFontNativeWeight(FONT),
            shadowOpacity: 0,
            outline: 0,
          },
        }),
      },
    ],
    recentDeliveries: [],
    intakeEnabled: false,
    dispatchEnabled: false,
  };
}

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  localStorage.clear();
  sessionStorage.clear();
});

describe('Banner preview: intrinsic vs CSS-displayed dimensions (hypothesis check)', () => {
  it('records default-mode and 1:1-mode display widths for a 720×320 exported banner', async () => {
    const workspace = makeWorkspace();
    localStorage.setItem(STORAGE_KEY, JSON.stringify(workspace));

    const adapter = new FixturePreviewAdapter('dual_operator', 'normal');
    Object.defineProperty(adapter, 'mode', { value: 'live' });

    class MockRenderUrl extends URL {
      static createObjectURL() { return 'blob:exact-preview'; }
      static revokeObjectURL() {}
    }
    vi.stubGlobal('URL', MockRenderUrl);

    const finish: Array<(r: Response) => void> = [];
    const fetcher = vi.fn(async (url: string, request?: RequestInit) => {
      if (request?.method === 'POST') {
        return new Promise<Response>((resolve) => {
          finish.push(resolve);
        });
      }
      if (url.endsWith('resources=1')) {
        return Response.json({ guild: { id: GUILD_ID, name: 'Test server' }, availableChannels: [], mediaAssets: [], channelsStatus: 'available' });
      }
      return Response.json(workspace);
    });
    vi.stubGlobal('fetch', fetcher);

    render(<AnnouncementsView guildId={GUILD_ID} adapter={adapter} owner />);

    // Click "Render exact" to load the WebP and switch to the exact-attachment preview.
    fireEvent.click(await screen.findByRole('button', { name: 'Render exact' }));
    expect(await screen.findByText('Simulated layout while the exact preview renders.')).toBeInTheDocument();

    // Resolve the POST with a minimal WebP response (existing test convention).
    await vi.waitFor(() => expect(finish).toHaveLength(1));
    await act(async () => {
      finish[0](new Response(new Uint8Array([1, 2, 3]), { headers: { 'Content-Type': 'image/webp' } }));
    });
    expect(await screen.findByText('Exact Discord attachment preview')).toBeInTheDocument();

    // The surface is the first child of the viewport region — it carries the CSS width rule.
    const viewport = screen.getByRole('region', { name: 'Banner image viewport' });
    const surface = viewport.firstElementChild as HTMLElement;

    // ── Default mode: surface.style.width = min(100%, 720px) ─────────────────
    // In a container narrower than 720px the browser scales the 720×320 WebP down.
    // jsdom does not perform layout, so we assert the style string, not the
    // computed pixel value. The style string tells us exactly what the browser
    // would do: constrain to 100% of the container or 720px, whichever is smaller.
    const defaultModeWidth = surface.style.width;
    expect(defaultModeWidth).toContain('min(100%');
    expect(defaultModeWidth).toContain(`${CANVAS_W}px`);

    // ── 1:1 mode: surface.style.width = 720px ───────────────────────────────
    // "Actual pixels (1:1)" forces the surface to the intrinsic width in CSS pixels.
    const oneToOneBtn = screen.getByRole('button', { name: 'Actual pixels (1:1)' });
    expect(oneToOneBtn).toBeInTheDocument();
    fireEvent.click(oneToOneBtn);

    const nativeModeWidth = surface.style.width;
    expect(nativeModeWidth).toBe(`${CANVAS_W}px`);
    expect(viewport).toHaveAttribute('tabindex', '0');

    // ── Record the diagnostic ────────────────────────────────────────────────
    // The exported WebP has intrinsic dimensions CANVAS_W × CANVAS_H (720×320).
    // Default mode CSS: width = min(100%, 720px) → container-width-limited.
    // 1:1 mode CSS:     width = 720px           → 1 CSS pixel = 1 image pixel.
    //
    // Hypothesis (not proven by this fixture): the "blurry 1:1 rendered name"
    // report is a CSS-downscaling artifact visible in the default (container-fit)
    // mode, not a renderer or WebP-encoder defect. The byte-exact lossless
    // export was confirmed by the banner-render-qa-1to1 fixture. To confirm or
    // rule out the hypothesis in a real browser, take a screenshot of the banner
    // preview in both modes with a 720px-wide container and compare the name
    // sharpness at the rounded-edge corners.
    console.log([
      '[QA] Banner preview dimension check (font=' + FONT + ', name="' + TITLE + '"):',
      '',
      'Intrinsic exported WebP dimensions: ' + CANVAS_W + ' × ' + CANVAS_H + ' px (lossless VP8L, byte-exact)',
      '',
      'Default-mode CSS width  : ' + defaultModeWidth + '   → container-limited (scales WebP down if container < 720px)',
      '1:1-mode CSS width      : ' + nativeModeWidth + '   → 1 CSS pixel = 1 image pixel (no scaling)',
      '',
      'Hypothesis: blur is caused by the default container-fit mode scaling the',
      'exported WebP down. The WebP itself is sharp at intrinsic resolution.',
      '',
      'To confirm: screenshot the preview in both modes in a browser with a 720px-wide',
      'container. If the name looks sharp in 1:1 mode but blurry in default mode,',
      'the CSS scaling hypothesis is confirmed. If it looks blurry in both modes,',
      'investigate the intrinsic rendering path.',
      '',
      'Unverified: actual operator container width, Discord attachment re-encoding,',
      'perceptual sharpness of CSS downscaling.',
    ].join('\n'));
  });
});
