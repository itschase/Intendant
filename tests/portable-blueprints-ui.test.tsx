// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import { BlueprintsView } from '../src/components/BlueprintsView';
import { makeBrandBlueprint, makeCreatorBlueprint } from '../shared/portable-blueprints';
import { fetchBrandPlacement } from '../src/lib/brand-kits-client';
import { loadBrandWorkspace } from '../src/lib/brand-kits-workspace';
import { fixtureHubs, sampleHub } from '../src/lib/creator-hub-fixture';

afterEach(() => { cleanup(); localStorage.clear(); fixtureHubs.clear(); vi.unstubAllGlobals(); });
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
  expect(screen.getByRole('table')).toHaveTextContent('Source Creator');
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
  expect(screen.getByRole('table')).toHaveTextContent('2 posts');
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
