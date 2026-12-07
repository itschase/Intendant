// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest';
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import { CreatorSourcesView } from '../src/components/CreatorSourcesView';
import { CreatorHubView } from '../src/components/CreatorHubView';
import { SocialAlertsView } from '../src/components/SocialAlertsView';
import { FixturePreviewAdapter } from '../src/fixture/fixture-adapter';
import { fixtureHubs, sampleHub } from '../src/lib/creator-hub-fixture';
import { readCreatorSourceDraft } from '../src/lib/creator-sources';

const guildId = '100000000000000001';
const anotherGuild = '100000000000000002';
const adapter = new FixturePreviewAdapter('dual_operator', 'normal');
const openSameTab = (link: HTMLElement) => {
  // jsdom cannot navigate between documents; preserve the staging action and mount the real destination.
  document.addEventListener('click', event => event.preventDefault(), { once: true });
  fireEvent.click(link);
};
const seed = (urls: string[]) => {
  fixtureHubs.set(guildId, { version: 1, hub: { title: 'Configured profiles', sections: urls.map((profileUrl, index) => ({
    ...sampleHub.hub.sections[0], platform: 'YouTube', handle: '@brand' + index, mode: 'links', profileUrl, cards: [],
  })) } });
};

afterEach(() => {
  cleanup();
  fixtureHubs.clear();
  sessionStorage.clear();
  vi.unstubAllGlobals();
});

it('combines exact saved identities, finds configured sources, and opens real scoped alert records', async () => {
  seed(['https://www.twitch.tv/alderstreamer/videos', 'https://www.youtube.com/@brand']);
  render(<CreatorSourcesView guildId={guildId} isFixture adapter={adapter} />);
  const twitch = await screen.findByRole('article', { name: 'Twitch: @brand0' });
  expect(within(twitch).getByRole('link', { name: 'Open Hub (profile link)' })).toHaveAttribute('href', '/app/servers/' + guildId + '/creator-hub');
  expect(within(twitch).getByRole('link', { name: /AlderStreamer Twitch Live Alerts/ })).toHaveAttribute('href', expect.stringMatching('/app/servers/' + guildId + '/social/'));
  expect(within(twitch).queryByRole('link', { name: 'Prepare alert' })).toBeNull();
  fireEvent.change(screen.getByRole('searchbox'), { target: { value: 'youtube' } });
  expect(screen.getAllByRole('article')).toHaveLength(1);
  expect(screen.getByRole('article')).toHaveAccessibleName('YouTube: @brand1');
});

it('prefills and consumes a scoped Hub draft without writing or calling any live API', async () => {
  seed([]);
  const fetcher = vi.fn();
  vi.stubGlobal('fetch', fetcher);
  const library = render(<CreatorSourcesView guildId={guildId} isFixture adapter={adapter} />);
  const row = await screen.findByRole('article', { name: /Twitch:/ });
  openSameTab(within(row).getByRole('link', { name: 'Prepare Hub profile' }));
  expect(readCreatorSourceDraft(anotherGuild, 'creator-hub')).toBeNull();
  expect(readCreatorSourceDraft(guildId, 'social')).toBeNull();
  library.unmount();
  render(<CreatorHubView guildId={guildId} csrfToken={null} isFixture />);
  expect(screen.getByRole('textbox', { name: 'Social profile URL' })).toHaveValue('https://www.twitch.tv/alderstreamer');
  expect(readCreatorSourceDraft(guildId, 'creator-hub')).toBeNull();
  expect(screen.getByRole('button', { name: /^Save$/ })).toBeDisabled();
  expect(fetcher).not.toHaveBeenCalled();
});

it('prefills the actual alert composer and still requires a new explicit destination', async () => {
  seed(['https://www.youtube.com/@brand']);
  const library = render(<CreatorSourcesView guildId={guildId} isFixture adapter={adapter} />);
  const row = await screen.findByRole('article', { name: 'YouTube: @brand0' });
  openSameTab(within(row).getByRole('link', { name: 'Prepare alert' }));
  library.unmount();
  const onCreateRule = vi.fn();
  const workspace = await adapter.getSocialWorkspace(guildId);
  render(<SocialAlertsView workspace={workspace} loading={false} error={null} actionError={null} isFixture mutating={false}
    selectedRuleId={null} onRefresh={() => {}} onProviderFilterChange={() => {}} onSelectRule={() => {}}
    onCreateRule={onCreateRule} onUpdateRule={vi.fn()} onDeleteRule={vi.fn()} onTestRule={vi.fn()} onCheckRuleNow={async () => null} />);
  const dialog = await screen.findByRole('dialog', { name: 'Create social alert' });
  expect(within(dialog).getByRole('textbox', { name: 'Profile or feed URL' })).toHaveValue('https://www.youtube.com/@brand');
  fireEvent.click(within(dialog).getByRole('button', { name: 'Save alert' }));
  expect(within(dialog).getByText('Select a Discord destination channel.')).toBeVisible();
  expect(readCreatorSourceDraft(guildId, 'social')).toBeNull();
  expect(onCreateRule).not.toHaveBeenCalled();
});

it('preserves a working side when alerts fail to load', async () => {
  seed(['https://www.instagram.com/brand']);
  render(<CreatorSourcesView guildId={guildId} isFixture adapter={{ getSocialWorkspace: async () => { throw Error('offline'); } }} />);
  expect(await screen.findByText(/Social Alerts could not be loaded/)).toBeVisible();
  expect(screen.getByRole('article', { name: 'Instagram: @brand0' })).toBeVisible();
  expect(screen.queryByRole('link', { name: 'Prepare alert' })).toBeNull();
});
