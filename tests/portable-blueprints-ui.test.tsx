// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import { ContentBundlesView } from '../src/components/ContentBundlesView';
import { BlueprintsView } from '../src/components/BlueprintsView';
import { makeBrandBlueprint, makeBundleBlueprint, makeCreatorBlueprint } from '../shared/portable-blueprints';
import { fetchBrandPlacement } from '../src/lib/brand-kits-client';
import { loadBrandWorkspace } from '../src/lib/brand-kits-workspace';
import { BLUEPRINT_PACK_LIMIT, buildBlueprintPack, readBlueprintFile } from '../src/lib/blueprint-pack';
import { fixtureHubs, sampleHub } from '../src/lib/creator-hub-fixture';

afterEach(() => { Reflect.deleteProperty(HTMLElement.prototype, 'scrollIntoView'); cleanup(); localStorage.clear(); fixtureHubs.clear(); vi.unstubAllGlobals(); });
const brand = makeBrandBlueprint({ name: 'Portable style', colors: { background: '#181818', foreground: '#fafafa', accent: '#4343ef' },
  assets: {}, layout: 'compact', cta: 'Follow' });
function preview(value: unknown) {
  fireEvent.change(screen.getByLabelText('Or paste JSON'), { target: { value: JSON.stringify(value) } });
  fireEvent.click(screen.getByRole('button', { name: 'Preview import' }));
}

it('previews an append-only Brand Kit, requires explicit apply and skips identical repeats', async () => {
  const fetcher = vi.fn();
  vi.stubGlobal('fetch', fetcher);
  render(<BlueprintsView guildId="dest" guildName="Destination" isFixture />);
  preview(brand);
  expect(await screen.findByText('Create a new kit at v1. No placements are changed.')).toBeInTheDocument();
  expect((await loadBrandWorkspace('dest', true)).kits).toHaveLength(0);
  fireEvent.click(screen.getByRole('button', { name: 'Apply to Destination' }));
  expect(await screen.findByText('New Brand Kit saved.')).toBeInTheDocument();
  expect((await loadBrandWorkspace('dest', true)).kits).toMatchObject([{ name: 'Portable style', version: 1 }]);
  expect(await fetchBrandPlacement('dest', 'studio', 'default', true)).toBeNull();
  preview(brand);
  expect(await screen.findByText(/identical Brand Kit already exists/)).toBeInTheDocument();
  expect(screen.queryByRole('button', { name: 'Apply to Destination' })).toBeNull();
  expect(fetcher).not.toHaveBeenCalled();
});

it('persists Creator Hub in the shared fixture and blocks later replacement', async () => {
  render(<BlueprintsView guildId="dest" guildName="Destination" isFixture />);
  preview(makeCreatorBlueprint(sampleHub.hub));
  expect(await screen.findByText('YouTube · @examplecreator · 3 posts')).toBeInTheDocument();
  expect(fixtureHubs.has('dest')).toBe(false);
  fireEvent.click(screen.getByRole('button', { name: 'Apply to Destination' }));
  expect(await screen.findByText('Creator Hub draft saved.')).toBeInTheDocument();
  expect(fixtureHubs.get('dest')).toMatchObject({ hub: sampleHub.hub, version: 1 });
  preview(makeCreatorBlueprint({ ...sampleHub.hub, title: 'Different' }));
  expect(await screen.findByText(/already exists/)).toBeInTheDocument();
  expect(screen.queryByRole('button', { name: 'Apply to Destination' })).toBeNull();
});

it('uses version zero for live Creator Hub creation and never calls Discord send', async () => {
  const fetcher = vi.fn()
    .mockResolvedValueOnce(Response.json({ hub: sampleHub.hub, version: 0 }))
    .mockResolvedValueOnce(Response.json({ hub: sampleHub.hub, version: 1 }));
  vi.stubGlobal('fetch', fetcher);
  render(<BlueprintsView guildId="dest" guildName="Destination" csrfToken="fixture-csrf" />);
  preview(makeCreatorBlueprint(sampleHub.hub));
  expect(await screen.findByRole('button', { name: 'Apply to Destination' })).toBeEnabled();
  expect(fetcher).toHaveBeenCalledTimes(1);
  expect(fetcher.mock.calls[0][1].method).toBeUndefined();
  fireEvent.click(screen.getByRole('button', { name: 'Apply to Destination' }));
  expect(await screen.findByText('Creator Hub draft saved.')).toBeInTheDocument();
  expect(fetcher).toHaveBeenCalledTimes(2);
  expect(fetcher.mock.calls[1][0]).toBe('/api/guilds/dest/creator-hub');
  expect(fetcher.mock.calls[1][1]).toMatchObject({ method: 'PUT', headers: { 'X-CSRF-Token': 'fixture-csrf' } });
  expect(JSON.parse(fetcher.mock.calls[1][1].body)).toMatchObject({ version: 0, hub: sampleHub.hub });
});

it('shows exact destination changes and blocks a stale preview on server switch', async () => {
  const source = makeCreatorBlueprint({ ...sampleHub.hub, title: 'Source Creator' });
  const { rerender } = render(<BlueprintsView guildId="first" guildName="First Server" isFixture />);
  preview(source);
  expect(await screen.findByRole('heading', { name: 'Review for First Server' })).toBeInTheDocument();
  expect(screen.getByRole('table', { name: 'Destination changes' })).toHaveTextContent('No saved Hub');
  expect(screen.getByRole('table', { name: 'Destination changes' })).toHaveTextContent('Source Creator');
  expect(screen.getByText('Discord channel assignments, messages, roles, and permissions')).toBeInTheDocument();
  rerender(<BlueprintsView guildId="second" guildName="Second Server" isFixture />);
  expect(screen.queryByRole('table')).toBeNull();
  expect(screen.queryByRole('button', { name: /Apply to/ })).toBeNull();
  expect(fixtureHubs.size).toBe(0);
});

it('imports automatic Creator Hub profiles as links with visible card overrides and no activation', async () => {
  const [section] = sampleHub.hub.sections;
  const [first, second] = section.cards;
  const blueprint = makeCreatorBlueprint({ ...sampleHub.hub, sections: [{ ...section, profileUrl: 'https://www.youtube.com/@examplecreator', mode: 'automatic',
    cardOverrides: [{ url: first.url, title: 'Preferred title' }, { url: second.url, hidden: true }] }] });
  const fetcher = vi.fn().mockResolvedValueOnce(Response.json({ hub: sampleHub.hub, version: 0 }))
    .mockResolvedValueOnce(Response.json({ hub: sampleHub.hub, version: 1 }));
  vi.stubGlobal('fetch', fetcher);
  render(<BlueprintsView guildId="dest" guildName="Destination" csrfToken="fixture-csrf" />);
  preview(blueprint);
  expect(await screen.findByText(/Automatic refresh stays off/)).toBeInTheDocument();
  expect(screen.getByRole('table', { name: 'Destination changes' })).toHaveTextContent('2 posts');
  expect(fetcher).toHaveBeenCalledTimes(1);
  fireEvent.click(screen.getByRole('button', { name: 'Apply to Destination' }));
  expect(await screen.findByText('Creator Hub draft saved.')).toBeInTheDocument();
  expect(fetcher).toHaveBeenCalledTimes(2);
  const saved = JSON.parse(fetcher.mock.calls[1][1].body);
  expect(saved.version).toBe(0);
  expect(saved.hub.sections[0]).toMatchObject({ mode: 'links', cards: [{ title: 'Preferred title' }, { title: section.cards[2].title }] });
  expect(saved.hub.sections[0]).not.toHaveProperty('cardOverrides');
});

it('shows owner-only Brand Kit imports as blocked without POSTing', async () => {
  const fetcher = vi.fn().mockResolvedValueOnce(Response.json({ canEdit: false, kits: [], placements: [] }));
  vi.stubGlobal('fetch', fetcher);
  render(<BlueprintsView guildId="dest" guildName="Destination" />);
  preview(brand);
  expect(await screen.findByText('Only the server owner can create a Brand Kit.')).toBeInTheDocument();
  expect(screen.getByRole('table', { name: 'Destination changes' })).toHaveTextContent('0 kits');
  expect(screen.queryByRole('button', { name: 'Apply to Destination' })).toBeNull();
  expect(fetcher).toHaveBeenCalledTimes(1);
});

const portableBundle = makeBundleBlueprint({
  title: 'Creator release', description: 'Watch the full video or clip', primaryId: 'clip',
  links: [
    { id: 'full', platform: 'youtube', label: 'Full video', url: 'https://youtu.be/abcd' },
    { id: 'clip', platform: 'tiktok', label: 'Clip', url: 'https://www.tiktok.com/@creator/video/1' },
  ],
});

it('reviews a Content Bundle for a named destination, saves once, and opens it in the fixture editor', async () => {
  const fetcher = vi.fn();
  vi.stubGlobal('fetch', fetcher);
  const props = { guildId: 'bundle-import-fixture', guildName: 'Creator Community', isFixture: true };
  const { rerender } = render(<BlueprintsView {...props} />);
  preview(portableBundle);
  expect(await screen.findByText('Save a new Content Bundle. Nothing is posted to Discord.')).toBeInTheDocument();
  expect(screen.getByRole('list', { name: 'Bundle links' })).toHaveTextContent('TikTok: Clip (primary)');
  expect(screen.getByRole('table', { name: 'Destination changes' })).toHaveTextContent('1 bundle');
  fireEvent.click(screen.getByRole('button', { name: 'Apply to Creator Community' }));
  expect(await screen.findByText('New Content Bundle saved.')).toBeInTheDocument();
  preview(portableBundle);
  expect(await screen.findByText(/identical Content Bundle already exists/)).toBeInTheDocument();
  expect(screen.queryByRole('button', { name: 'Apply to Creator Community' })).toBeNull();
  rerender(<ContentBundlesView {...props} csrfToken={null} />);
  fireEvent.click(await screen.findByRole('button', { name: 'Creator release' }));
  expect(screen.getByLabelText('Title')).toHaveValue('Creator release');
  expect(screen.getByRole('button', { name: 'Review send' })).toBeEnabled();
  expect(fetcher).not.toHaveBeenCalled();
});

it('saves imported live bundles through the existing guild API without source IDs or publishing', async () => {
  const fetcher = vi.fn().mockResolvedValueOnce(Response.json({ bundles: [] }))
    .mockResolvedValueOnce(Response.json({ bundles: [] }))
    .mockResolvedValueOnce(Response.json({ bundle: { ...portableBundle.data, version: 1, id: 'bundle_new' } }, { status: 201 }));
  vi.stubGlobal('fetch', fetcher);
  render(<BlueprintsView guildId="bundle-destination" guildName="Creator Destination" csrfToken="fixture" />);
  preview(portableBundle);
  expect(await screen.findByRole('button', { name: 'Apply to Creator Destination' })).toBeEnabled();
  expect(fetcher).toHaveBeenCalledTimes(1);
  fireEvent.click(screen.getByRole('button', { name: 'Apply to Creator Destination' }));
  expect(await screen.findByText('New Content Bundle saved.')).toBeInTheDocument();
  expect(fetcher.mock.calls.map(call => call[0])).toEqual(Array(3).fill('/api/guilds/bundle-destination/content-bundles'));
  const options = fetcher.mock.calls[2][1];
  expect(options).toMatchObject({ method: 'POST', headers: { 'X-CSRF-Token': 'fixture' } });
  expect(JSON.parse(options.body)).toEqual(portableBundle.data);
});
it('rechecks for a duplicate that arrived after preview and makes no writes', async () => {
  const fetcher = vi.fn().mockResolvedValueOnce(Response.json({ bundles: [] }))
    .mockResolvedValueOnce(Response.json({ bundles: [{ ...portableBundle.data, id: 'bundle_existing', version: 1 }] }));
  vi.stubGlobal('fetch', fetcher);
  render(<BlueprintsView guildId="dest" guildName="Destination" csrfToken="fixture" />);
  preview(portableBundle);
  fireEvent.click(await screen.findByRole('button', { name: 'Apply to Destination' }));
  expect(await screen.findByRole('alert')).toHaveTextContent(/identical Content Bundle already exists/);
  expect(fetcher.mock.calls).toHaveLength(2);
  expect(fetcher.mock.calls.every(call => call[1].method === undefined)).toBe(true);
});
it('exports a saved Content Bundle from the existing Blueprints source selector', async () => {
  HTMLElement.prototype.scrollIntoView = vi.fn();
  const fetcher = vi.fn().mockResolvedValueOnce(Response.json({
    bundles: [{ ...portableBundle.data, id: 'bundle_source', version: 4 }],
  }));
  vi.stubGlobal('fetch', fetcher);
  render(<BlueprintsView guildId="source" guildName="Source server" />);
  fireEvent.keyDown(screen.getByRole('combobox', { name: 'Source' }), { key: 'ArrowDown' });
  fireEvent.click(await screen.findByRole('option', { name: 'Content Bundle' }));
  expect(fetcher).not.toHaveBeenCalled();
  fireEvent.click(screen.getByRole('button', { name: 'Load saved settings' }));
  expect(await screen.findByRole('combobox', { name: 'Saved bundle' })).toHaveTextContent('Creator release');
  fireEvent.click(screen.getByRole('button', { name: 'Prepare JSON' }));
  expect(JSON.parse((screen.getByLabelText('Portable JSON') as HTMLTextAreaElement).value)).toEqual(portableBundle);
  expect(screen.getByRole('link', { name: 'Download JSON' })).toHaveAttribute('download', 'intendant-content-bundle-v1.json');
  expect(fetcher.mock.calls).toHaveLength(1);
  expect(fetcher.mock.calls[0][0]).toBe('/api/guilds/source/content-bundles');
});
function readReviewDownload() {
  const download = screen.getByRole('link', { name: 'Download review' });
  const href = download.getAttribute('href') ?? '';
  expect(href.startsWith('data:text/plain;charset=utf-8,')).toBe(true);
  return decodeURIComponent(href.slice(href.indexOf(',') + 1));
}

it('downloads only the reviewed changes, checklist and optional notes without saving or exposing raw links', async () => {
  const fetcher = vi.fn().mockResolvedValueOnce(Response.json({ bundles: [] }));
  vi.stubGlobal('fetch', fetcher);
  render(<BlueprintsView guildId="196725871564118823" guildName="Destination" csrfToken="fixture-csrf" />);
  preview(portableBundle);
  expect(await screen.findByText('Save a new Content Bundle. Nothing is posted to Discord.')).toBeInTheDocument();
  fireEvent.click(screen.getByText('Review checklist and details'));
  const fieldTable = screen.getByRole('table', { name: 'Fields in the new copy' });
  expect(fieldTable).toHaveTextContent('Primary link');
  expect(fieldTable).toHaveTextContent('TikTok: Clip');
  expect(fieldTable).toHaveTextContent('Description');
  expect(fieldTable).toHaveTextContent('Not created');
  expect(screen.getByRole('list', { name: 'Review checklist' })).toHaveTextContent(/choose a channel before sending/);
  fireEvent.change(screen.getByLabelText('Notes for reviewers (optional)'), { target: {
    value: 'Have Cam review at https://example.com/private-notes for <#196725871564118823>.',
  } });
  expect(screen.getByRole('link', { name: 'Download review' })).toHaveAttribute('download', 'intendant-content-bundle-review.txt');
  const report = readReviewDownload();
  expect(report).toContain('Destination: Destination');
  expect(report).toContain('Previewed: ');
  expect(report).toContain('This file is not permission to import');
  expect(report).toContain('Source bundle version and send history');
  expect(report).toContain('After import: TikTok: Clip');
  expect(report).toContain('Have Cam review at [link omitted] for [ID omitted].');
  expect(report).not.toMatch(/fixture-csrf|https:|196725871564118823|intendant-blueprint/);
  expect(fetcher.mock.calls).toHaveLength(1);
  expect(fetcher.mock.calls[0][1].method).toBeUndefined();
  fireEvent.change(screen.getByLabelText('Or paste JSON'), { target: { value: '' } });
  expect(screen.queryByRole('link', { name: 'Download review' })).toBeNull();
});

it('exports a blocked plan as unchanged with a recovery checklist', async () => {
  const fetcher = vi.fn().mockResolvedValueOnce(Response.json({ canEdit: false, kits: [], placements: [] }));
  vi.stubGlobal('fetch', fetcher);
  render(<BlueprintsView guildId="dest" guildName="Destination" />);
  preview(brand);
  expect(await screen.findByText('Only the server owner can create a Brand Kit.')).toBeInTheDocument();
  fireEvent.click(screen.getByText('Review checklist and details'));
  expect(screen.queryByRole('table', { name: 'Fields in the new copy' })).toBeNull();
  const report = readReviewDownload();
  expect(report).toContain('Status: Blocked');
  expect(report).toContain('Only the server owner can create a Brand Kit.');
  expect(report).toContain('After import: 0 kits');
  expect(report).not.toContain('Assign the new kit');
  expect(screen.queryByRole('button', { name: 'Apply to Destination' })).toBeNull();
  expect(fetcher.mock.calls).toHaveLength(1);
});

function addBlueprintFiles(...files: Array<Pick<File, 'name' | 'size' | 'text'>>) {
  fireEvent.change(screen.getByLabelText('Blueprint files'), { target: { files } });
}

const blueprintFile = (name: string, value: unknown) => ({
  name, size: 20, text: vi.fn(async () => JSON.stringify(value)),
});

it('stages multiple files locally and only saves the blueprint that was individually reviewed', async () => {
  const fetcher = vi.fn()
    .mockResolvedValueOnce(Response.json({ bundles: [] }))
    .mockResolvedValueOnce(Response.json({ bundles: [] }))
    .mockResolvedValueOnce(Response.json({ bundle: { ...portableBundle.data, id: 'added', version: 1 } }))
    .mockResolvedValueOnce(Response.json({ kits: [], canEdit: false }));
  vi.stubGlobal('fetch', fetcher);
  const { rerender } = render(<BlueprintsView guildId="dest" guildName="Destination" csrfToken="fixture" />);
  fireEvent.change(screen.getByLabelText('Or paste JSON'), { target: { value: '{ "my draft": true }' } });
  addBlueprintFiles(blueprintFile('style.json', brand), blueprintFile('release.json', portableBundle),
    { name: 'broken.json', size: 11, text: vi.fn(async () => 'not-json') });
  expect(await screen.findByRole('heading', { name: 'Staged files (3/8)' })).toBeInTheDocument();
  expect(screen.getByText(/Choose an Intendant blueprint JSON file/)).toBeInTheDocument();
  expect(fetcher).not.toHaveBeenCalled();

  fireEvent.click(screen.getByRole('button', { name: 'Select release.json' }));
  expect(screen.queryByRole('button', { name: 'Apply to Destination' })).toBeNull();
  fireEvent.click(screen.getByRole('button', { name: 'Preview import' }));
  const apply = await screen.findByRole('button', { name: 'Apply to Destination' });
  expect(fetcher.mock.calls).toHaveLength(1);

  fireEvent.click(apply);
  expect(await screen.findByText('New Content Bundle saved.')).toBeInTheDocument();
  expect(screen.getByText('Imported')).toBeInTheDocument();
  expect(screen.queryByRole('button', { name: 'Select release.json' })).toBeNull();
  expect(fetcher.mock.calls.filter(call => call[1].method === 'POST')).toHaveLength(1);
  expect(fetcher.mock.calls[2][0]).toBe('/api/guilds/dest/content-bundles');

  fireEvent.click(screen.getByRole('button', { name: 'Use pasted JSON' }));
  expect(screen.getByLabelText('Or paste JSON')).toHaveValue('{ "my draft": true }');
  fireEvent.click(screen.getByRole('button', { name: 'Select style.json' }));
  expect(screen.queryByRole('button', { name: 'Apply to Destination' })).toBeNull();
  fireEvent.click(screen.getByRole('button', { name: 'Preview import' }));
  expect(await screen.findByText('Blocked')).toBeInTheDocument();
  expect(screen.queryByRole('button', { name: 'Apply to Destination' })).toBeNull();
  expect(fetcher.mock.calls.filter(call => call[1].method === 'POST')).toHaveLength(1);
  expect(fetcher.mock.calls.every(call => !String(call[0]).includes('publish'))).toBe(true);

  fireEvent.click(screen.getByRole('button', { name: 'Clear imported' }));
  expect(screen.queryByText('Imported')).toBeNull();
  expect(screen.getByRole('heading', { name: 'Staged files (2/8)' })).toBeInTheDocument();
  expect(screen.getByText('Blocked')).toBeInTheDocument();
  expect(screen.getByText(/Choose an Intendant blueprint JSON file/)).toBeInTheDocument();

  rerender(<BlueprintsView guildId="another" guildName="Another Server" csrfToken="fixture" />);
  expect(screen.queryByRole('heading', { name: /Staged files/ })).toBeNull();
  expect(screen.getByLabelText('Or paste JSON')).toHaveValue('');
});

it('limits staged entries and never reads an oversized or overflow file', async () => {
  const fetcher = vi.fn();
  vi.stubGlobal('fetch', fetcher);
  render(<BlueprintsView guildId="dest" guildName="Destination" />);
  const oversized = { name: 'big.json', size: BLUEPRINT_PACK_LIMIT + 1, text: vi.fn(async () => '{}') };
  const overflow = blueprintFile('overflow.json', brand);
  addBlueprintFiles(oversized, ...Array.from({ length: 7 }, (_, i) => blueprintFile('extra-' + i + '.json', brand)), overflow);
  expect(await screen.findByRole('heading', { name: 'Staged files (8/8)' })).toBeInTheDocument();
  expect(screen.getByLabelText('Blueprint files')).toBeDisabled();
  expect(screen.getByText(/1 file was not staged/)).toBeInTheDocument();
  expect(screen.getByText('Blueprint file is too large.')).toBeInTheDocument();
  expect(oversized.text).not.toHaveBeenCalled();
  expect(overflow.text).not.toHaveBeenCalled();
  fireEvent.click(screen.getByRole('button', { name: 'Remove big.json' }));
  expect(screen.getByLabelText('Blueprint files')).toBeEnabled();
  expect(fetcher).not.toHaveBeenCalled();
});

it('exports a pack of independently selected snapshots and stages it without destination reads or writes', async () => {
  const fetcher = vi.fn()
    .mockResolvedValueOnce(Response.json({ kits: [{ ...brand.data, id: 'source_private_id', version: 4 }], canEdit: true }))
    .mockResolvedValueOnce(Response.json({ bundles: [{ ...portableBundle.data, id: 'another_private_id', version: 2 }] }))
    .mockResolvedValueOnce(Response.json({ bundles: [] }));
  vi.stubGlobal('fetch', fetcher);
  HTMLElement.prototype.scrollIntoView = vi.fn();
  const { rerender } = render(<BlueprintsView guildId="source" guildName="Source server" />);
  fireEvent.click(screen.getByRole('button', { name: 'Load saved settings' }));
  fireEvent.click(await screen.findByRole('button', { name: 'Prepare JSON' }));
  fireEvent.click(screen.getByRole('button', { name: 'Add to pack' }));
  expect(screen.getByRole('button', { name: 'In pack' })).toBeDisabled();
  fireEvent.keyDown(screen.getByRole('combobox', { name: 'Source' }), { key: 'ArrowDown' });
  fireEvent.click(await screen.findByRole('option', { name: 'Content Bundle' }));
  fireEvent.click(screen.getByRole('button', { name: 'Load saved settings' }));
  fireEvent.click(await screen.findByRole('button', { name: 'Prepare JSON' }));
  fireEvent.click(screen.getByRole('button', { name: 'Add to pack' }));
  const href = screen.getByRole('link', { name: 'Download pack' }).getAttribute('href')!;
  const json = decodeURIComponent(href.split(',')[1]);
  expect(readBlueprintFile(json)).toEqual({ packed: true, items: [brand, portableBundle] });
  expect(json).not.toContain('private_id');
  expect(fetcher).toHaveBeenCalledTimes(2);

  rerender(<BlueprintsView guildId="dest" guildName="Destination" csrfToken="fixture" />);
  expect(screen.queryByRole('link', { name: 'Download pack' })).toBeNull();
  addBlueprintFiles({ name: 'launch.json', size: json.length, text: async () => json });
  expect(await screen.findByRole('heading', { name: 'Staged files (2/8)' })).toBeInTheDocument();
  expect(fetcher).toHaveBeenCalledTimes(2);
  expect(screen.queryByRole('button', { name: 'Apply to Destination' })).toBeNull();
  fireEvent.click(screen.getByRole('button', { name: 'Select launch.json (2/2)' }));
  fireEvent.click(screen.getByRole('button', { name: 'Preview import' }));
  expect(await screen.findByRole('button', { name: 'Apply to Destination' })).toBeEnabled();
  expect(fetcher.mock.calls.map(call => call[0])).toEqual([
    '/api/guilds/source/brand-kits', '/api/guilds/source/content-bundles', '/api/guilds/dest/content-bundles',
  ]);
  expect(fetcher.mock.calls.every(call => call[1].method === undefined)).toBe(true);
});

it('does not partially stage a pack when a later item is invalid or there is not enough room', async () => {
  render(<BlueprintsView guildId="dest" guildName="Destination" isFixture />);
  addBlueprintFiles(blueprintFile('unsafe.json', {
    schema: 'intendant-blueprint-pack', version: 1, items: [brand, { ...brand, version: 99 }],
  }));
  expect(await screen.findByText(/Pack item 2: This blueprint version is not supported/)).toBeInTheDocument();
  expect(screen.queryByRole('button', { name: /Select unsafe/ })).toBeNull();
  addBlueprintFiles(...Array.from({ length: 6 }, (_, i) => blueprintFile('extra-' + i + '.json', brand)));
  expect(await screen.findByRole('heading', { name: 'Staged files (7/8)' })).toBeInTheDocument();
  const pack = buildBlueprintPack([brand, portableBundle]);
  addBlueprintFiles({ name: 'over-capacity.json', size: pack.length, text: async () => pack });
  expect(await screen.findByText(/only 1 slot is free. No items staged/)).toBeInTheDocument();
  expect(screen.queryByRole('button', { name: /Select over-capacity/ })).toBeNull();
});

it('rejects duplicate, oversized and unsupported packs while retaining legacy single files', () => {
  expect(readBlueprintFile(JSON.stringify(brand))).toEqual({ packed: false, items: [brand] });
  expect(() => buildBlueprintPack([brand, brand])).toThrow('repeats a blueprint');
  expect(() => readBlueprintFile(' '.repeat(BLUEPRINT_PACK_LIMIT + 1))).toThrow('too large');
  expect(() => readBlueprintFile(JSON.stringify({ schema: 'intendant-blueprint-pack', version: 2 }))).toThrow('version');
});
