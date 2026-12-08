// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest';
import { afterEach, beforeAll, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { CreatorHubTransferDialog } from '../src/components/CreatorHubTransferDialog';
import { fixtureHubs } from '../src/lib/creator-hub-fixture';
import { emptyCreatorHub, type CreatorHub } from '../shared/creator-hub';
import { parsePortableBlueprint } from '../shared/portable-blueprints';

const source = '123456789012345678';
const target = '223456789012345678';
const other = '423456789012345678';
const destinations = [{ id: source, name: 'Current server' }, { id: target, name: 'Second server' }];
const hub: CreatorHub = {
  title: 'Creator home', coverUrl: 'https://intendant.example.com/api/media/public/my-cover/public-capability',
  profileLinks: [{ label: 'Extra', url: 'https://example.com/extra?utm_source=site' }],
  sections: [{
    mode: 'automatic', platform: 'YouTube', handle: '@creator', profileUrl: 'https://www.youtube.com/@creator',
    accent: '#ff0033', subtitle: 'Creator profile', layout: 'showcase',
    avatarOverrideUrl: 'https://example.com/avatar.webp',
    previewBannerUrl: 'https://example.com/strip.webp',
    cardOverrides: [{ url: 'https://www.youtube.com/watch?v=abcdefghijk&t=35', title: 'Curated title' }],
    cards: [{ url: 'https://www.youtube.com/watch?v=abcdefghijk&t=35', title: 'Raw title', buttonLabel: 'Watch', description: '' }],
  }],
};

beforeAll(() => {
  Element.prototype.scrollIntoView ??= vi.fn();
  HTMLElement.prototype.hasPointerCapture ??= vi.fn(() => false);
  HTMLElement.prototype.releasePointerCapture ??= vi.fn();
});

afterEach(() => { cleanup(); fixtureHubs.clear(); vi.unstubAllGlobals(); });

async function open(isFixture = false, input = hub, choices = destinations) {
  render(<CreatorHubTransferDialog hub={input} guildId={source} csrfToken={isFixture ? null : 'csrf'}
    destinations={choices} isFixture={isFixture} />);
  fireEvent.click(screen.getByRole('button', { name: 'Copy to another server' }));
  fireEvent.keyDown(screen.getByRole('combobox', { name: 'Destination server' }), { key: 'Enter' });
  expect(screen.queryByRole('option', { name: 'Current server' })).not.toBeInTheDocument();
  fireEvent.click(await screen.findByRole('option', { name: 'Second server' }));
}

it('checks an empty destination, copies only after confirmation, and sends a portable static snapshot', async () => {
  const fetcher = vi.fn()
    .mockResolvedValueOnce(Response.json({ version: 0, refresh: null, hub: emptyCreatorHub }))
    .mockResolvedValueOnce(Response.json({ version: 1 }));
  vi.stubGlobal('fetch', fetcher);
  await open();
  expect(fetcher).not.toHaveBeenCalled();
  expect(screen.queryByRole('button', { name: 'Copy Hub' })).not.toBeInTheDocument();
  fireEvent.click(screen.getByRole('button', { name: 'Check destination' }));
  expect(await screen.findByText('Second server has an empty Creator Hub.')).toBeVisible();
  expect(fetcher).toHaveBeenCalledTimes(1);
  fireEvent.click(screen.getByRole('button', { name: 'Copy Hub' }));
  expect(await screen.findByRole('link', { name: 'Open Creator Hub' })).toHaveAttribute('href', '/app/servers/' + target + '/creator-hub');
  expect(fetcher).toHaveBeenCalledTimes(2);
  const [url, request] = fetcher.mock.calls[1];
  expect(url).toBe('/api/guilds/' + target + '/creator-hub');
  expect(request).toMatchObject({ method: 'PUT', headers: { 'X-CSRF-Token': 'csrf' } });
  const data = JSON.parse(request.body);
  expect(data).toEqual({ version: 0, hub: {
    ...hub,
    profileLinks: [{ label: 'Extra', url: 'https://example.com/extra' }],
    sections: [{
      ...hub.sections[0], mode: 'links', cardOverrides: undefined,
      cards: [{ ...hub.sections[0].cards[0], title: 'Curated title' }],
    }],
  } });
});

it('blocks a saved title-only Hub and never writes', async () => {
  const fetcher = vi.fn().mockResolvedValueOnce(Response.json({ version: 3, hub: { ...emptyCreatorHub, title: 'Already saved' } }));
  vi.stubGlobal('fetch', fetcher);
  await open();
  fireEvent.click(screen.getByRole('button', { name: 'Check destination' }));
  expect(await screen.findByRole('alert')).toHaveTextContent('already has a saved Creator Hub');
  expect(screen.queryByRole('button', { name: 'Copy Hub' })).not.toBeInTheDocument();
  expect(fetcher).toHaveBeenCalledTimes(1);
});

it('does not retry if another editor adds a Hub after the empty check', async () => {
  const fetcher = vi.fn().mockResolvedValueOnce(Response.json({ version: 0, hub: emptyCreatorHub }))
    .mockResolvedValueOnce(new Response(null, { status: 409 }));
  vi.stubGlobal('fetch', fetcher);
  await open();
  fireEvent.click(screen.getByRole('button', { name: 'Check destination' }));
  fireEvent.click(await screen.findByRole('button', { name: 'Copy Hub' }));
  expect(await screen.findByRole('alert')).toHaveTextContent('Nothing was replaced');
  expect(screen.getByRole('button', { name: 'Check destination' })).toBeEnabled();
  expect(fetcher).toHaveBeenCalledTimes(2);
});

it('does not send protected custom media or use the live service in fixture mode', async () => {
  const fetcher = vi.fn();
  vi.stubGlobal('fetch', fetcher);
  await open(true, { ...hub, sections: [{ ...hub.sections[0], previewBannerUrl: 'https://example.com/strip.webp?token=hidden' }] });
  fireEvent.click(screen.getByRole('button', { name: 'Check destination' }));
  expect(await screen.findByRole('alert')).toHaveTextContent('public links');
  expect(fixtureHubs.has(target)).toBe(false);
  expect(fetcher).not.toHaveBeenCalled();
});

it('copies between selected fixture workspaces without contacting Discord or the Worker', async () => {
  const fetcher = vi.fn();
  vi.stubGlobal('fetch', fetcher);
  await open(true, hub, [...destinations, { id: other, name: 'Unused server' }]);
  fireEvent.click(screen.getByRole('button', { name: 'Check destination' }));
  fireEvent.click(await screen.findByRole('button', { name: 'Copy Hub' }));
  expect(await screen.findByRole('status')).toHaveTextContent('Nothing was posted');
  expect(fixtureHubs.get(target)).toMatchObject({ hub: { title: hub.title }, version: 1 });
  expect(fixtureHubs.has(other)).toBe(false);
  expect(fetcher).not.toHaveBeenCalled();
});

it('downloads a directly importable snapshot even without another eligible server', async () => {
  const download = vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => {});
  const fetcher = vi.fn();
  vi.stubGlobal('fetch', fetcher);
  const original = globalThis.URL;
  let blob: Blob | undefined;
  class WithDownload extends original {
    static override createObjectURL(data: Blob) { blob = data; return 'blob:https://example.com/creator-hub'; }
    static override revokeObjectURL() { return; }
  }
  vi.stubGlobal('URL', WithDownload);
  try {
    render(<CreatorHubTransferDialog hub={hub} guildId={source} csrfToken={null} destinations={[]} />);
    fireEvent.click(screen.getByRole('button', { name: 'Copy to another server' }));
    expect(screen.getByRole('combobox', { name: 'Destination server' })).toBeDisabled();
    fireEvent.click(screen.getByRole('button', { name: 'Download blueprint' }));
    expect(download).toHaveBeenCalledTimes(1);
    expect((download.mock.contexts[0] as HTMLAnchorElement).download).toBe('creator-hub.blueprint.json');
    const content = await blob!.text();
    expect(parsePortableBlueprint(content)).toMatchObject({
      kind: 'creator-hub', data: { title: hub.title, sections: [{ mode: 'links', profileUrl: hub.sections[0].profileUrl }] },
    });
    expect(fetcher).not.toHaveBeenCalled();
  } finally { download.mockRestore(); }
});

it('hands a static V2 draft to Studio in an occupied destination without doing a destination write', async () => {
  const fetcher = vi.fn();
  const openStudio = vi.fn();
  vi.stubGlobal('fetch', fetcher);
  render(<CreatorHubTransferDialog hub={hub} guildId={source} csrfToken="csrf"
    destinations={destinations} onOpenStudio={openStudio} />);
  fireEvent.click(screen.getByRole('button', { name: 'Copy to another server' }));
  fireEvent.keyDown(screen.getByRole('combobox', { name: 'Destination server' }), { key: 'Enter' });
  fireEvent.click(await screen.findByRole('option', { name: 'Second server' }));
  fireEvent.click(screen.getByRole('button', { name: 'Open in Embed Studio' }));
  expect(openStudio).toHaveBeenCalledExactlyOnceWith(target, {
    title: hub.title,
    draft: expect.objectContaining({ componentsV2: expect.arrayContaining([expect.objectContaining({ type: 'container' })]) }),
  });
  expect(fetcher).not.toHaveBeenCalled();
});
