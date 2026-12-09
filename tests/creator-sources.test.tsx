// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest';
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import { CreatorSourcesView } from '../src/components/CreatorSourcesView';
import { CreatorHubView } from '../src/components/CreatorHubView';
import { SocialAlertsView } from '../src/components/SocialAlertsView';
import { FixturePreviewAdapter } from '../src/fixture/fixture-adapter';
import { fixtureHubs, sampleHub } from '../src/lib/creator-hub-fixture';
import { readCreatorSourceDraft, saveCreatorSourceDraft } from '../src/lib/creator-sources';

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

it('finds records with real reuse opportunities and distinguishes saved alert overlaps', async () => {
  seed(['https://www.twitch.tv/alderstreamer', 'https://www.youtube.com/@reuse', 'https://www.instagram.com/reuse']);
  const workspace = await adapter.getSocialWorkspace(guildId);
  const active = workspace.rules.find(rule => rule.provider === 'twitch')!;
  const fetcher = vi.fn();
  vi.stubGlobal('fetch', fetcher);
  const ruleCopies = [
    { ...active, id: 'matching', name: 'Same event and destination', enabled: true },
    { ...active, id: 'paused', name: 'Paused copy', enabled: false },
    { ...active, id: 'thread', name: 'Different thread', threadId: '400000000000000003', enabled: true },
    { ...active, id: 'foreign', name: 'Foreign accidental record', guildId: anotherGuild, enabled: true },
  ];
  render(<CreatorSourcesView guildId={guildId} isFixture adapter={{ getSocialWorkspace: async () => ({
    ...workspace, rules: [{ ...active, enabled: true }, ...ruleCopies],
  }) }} />);
  const filters = await screen.findByRole('group', { name: 'Filter creator sources' });
  fireEvent.click(within(filters).getByRole('button', { name: /Ready for an alert/ }));
  expect(screen.getAllByRole('article')).toHaveLength(1);
  expect(screen.getByRole('article', { name: 'YouTube: @brand1' })).toBeVisible();
  fireEvent.click(within(filters).getByRole('button', { name: /Review overlaps/ }));
  const twitch = screen.getByRole('article', { name: 'Twitch: @brand0' });
  expect(within(twitch).getAllByText(/at the same destination as another enabled alert/)).toHaveLength(2);
  expect(within(twitch).queryByText(/Foreign accidental record/)).toBeNull();
  expect(within(twitch).getByText(/Thread 400000000000000003/)).toBeVisible();
  fireEvent.change(screen.getByRole('searchbox'), { target: { value: 'same destination' } });
  expect(screen.getByRole('article', { name: 'Twitch: @brand0' })).toBeVisible();
  expect(fetcher).not.toHaveBeenCalled();
});

it('does not offer an alert draft when no eligible destination was established', async () => {
  seed(['https://www.youtube.com/@reuse']);
  const workspace = await adapter.getSocialWorkspace(guildId);
  render(<CreatorSourcesView guildId={guildId} isFixture adapter={{ getSocialWorkspace: async () => ({
    ...workspace, channelsStatus: 'unavailable', availableChannels: [],
  }) }} />);
  const row = await screen.findByRole('article', { name: 'YouTube: @brand0' });
  expect(within(row).getByText('No eligible alert channel was verified.')).toBeVisible();
  expect(within(row).queryByRole('link', { name: 'Prepare alert' })).toBeNull();
});

it('does not silently replace a different source waiting in the destination workspace', () => {
  expect(saveCreatorSourceDraft(guildId, 'creator-hub', 'https://www.youtube.com/@first')).toBe(true);
  expect(saveCreatorSourceDraft(guildId, 'creator-hub', 'https://www.youtube.com/@different')).toBe(false);
  expect(readCreatorSourceDraft(guildId, 'creator-hub')?.url).toBe('https://www.youtube.com/@first');
  expect(saveCreatorSourceDraft(anotherGuild, 'creator-hub', 'https://www.youtube.com/@different')).toBe(true);
  expect(saveCreatorSourceDraft(guildId, 'social', 'https://www.youtube.com/@different')).toBe(true);
});

it('shows joint feed and alert evidence, keeps old delivery separate, and only reloads on request', async () => {
  const url = 'https://www.twitch.tv/alderstreamer';
  const checked = '2026-12-07T23:30:00Z';
  const delivered = '2026-12-07T23:12:00Z';
  fixtureHubs.set(guildId, {
    version: 1, hub: { title: 'Configured', sections: [{ ...sampleHub.hub.sections[0], platform: 'Twitch', handle: '@streamer', profileUrl: url, mode: 'automatic' }] },
    refresh: { enabled: true, status: 'source_unavailable', publicationId: null, nextCheckAt: null,
      lastCheckedAt: checked, lastSuccessAt: delivered, sources: [{ sourceUrl: url, status: 'unavailable', lastCheckedAt: checked, lastSuccessAt: delivered }] },
  });
  const existing = await adapter.getSocialWorkspace(guildId);
  const rule = existing.rules.find(row => row.provider === 'twitch')!;
  const read = vi.fn(async () => ({
    ...existing, capabilities: existing.capabilities.map(row => row.provider === 'twitch' ? { ...row, ready: true } : row),
    rules: [{ ...rule, enabled: true, lastDeliveredAt: delivered, lastReceivedAt: checked,
      source: { ...rule.source, subscriptionStatus: 'revoked' as const, lastCheckedAt: checked } }],
  }));
  render(<CreatorSourcesView guildId={guildId} isFixture adapter={{ getSocialWorkspace: read }} />);
  const row = await screen.findByRole('article', { name: 'Twitch: @streamer' });
  expect(within(row).getByText('Last feed check failed')).toBeVisible();
  expect(within(row).getByText('Alert source connection needed')).toBeVisible();
  expect(within(row).getByText('Last good check:')).toBeVisible();
  expect(within(row).getByText('Last delivery:')).toBeVisible();
  fireEvent.click(screen.getByRole('button', { name: /Needs attention/ }));
  expect(read).toHaveBeenCalledTimes(1);
  fireEvent.click(screen.getByRole('button', { name: 'Reload source status' }));
  expect(await screen.findByText('Alert source connection needed')).toBeVisible();
  expect(read).toHaveBeenCalledTimes(2);
});

it('does not combine another profile’s check or treat a missing thread as a permission denial', async () => {
  const url = 'https://www.twitch.tv/alderstreamer';
  fixtureHubs.set(guildId, {
    version: 1, hub: { title: 'Configured', sections: [{ ...sampleHub.hub.sections[0], platform: 'Twitch', handle: '@streamer', profileUrl: url, mode: 'automatic' }] },
    refresh: { enabled: true, status: 'current', publicationId: null, nextCheckAt: null,
      lastCheckedAt: '2026-12-07T23:30:00Z', lastSuccessAt: '2026-12-07T23:30:00Z',
      sources: [{ sourceUrl: 'https://www.twitch.tv/another', status: 'current', lastCheckedAt: '2026-12-07T23:30:00Z', lastSuccessAt: '2026-12-07T23:30:00Z' }] },
  });
  const existing = await adapter.getSocialWorkspace(guildId);
  const rule = existing.rules.find(row => row.provider === 'twitch')!;
  render(<CreatorSourcesView guildId={guildId} isFixture adapter={{ getSocialWorkspace: async () => ({
    ...existing, capabilities: existing.capabilities.map(row => row.provider === 'twitch' ? { ...row, ready: true } : row),
    rules: [{ ...rule, enabled: true, threadId: '100000000000004444', lastError: null,
      source: { ...rule.source, subscriptionStatus: 'active', leaseExpiresAt: null, lastError: null } }],
  }) }} />);
  const row = await screen.findByRole('article', { name: 'Twitch: @streamer' });
  expect(within(row).getByText('No profile-specific feed check')).toBeVisible();
  expect(within(row).getByText('Destination not in this check')).toBeVisible();
  expect(within(row).queryByText('Destination permissions need review')).toBeNull();
});

it('uses extra profiles as shared sources and promotes one without duplicating its link', async () => {
  fixtureHubs.set(guildId, { version: 1, hub: {
    title: 'Profile links', sections: [],
    profileLinks: [{ label: 'Video channel', url: 'https://www.youtube.com/@extra' }, { label: 'Main Twitch', url: 'https://twitch.tv/alderstreamer/videos' }],
  } });
  const fetcher = vi.fn();
  vi.stubGlobal('fetch', fetcher);
  const library = render(<CreatorSourcesView guildId={guildId} isFixture adapter={adapter} />);
  const row = await screen.findByRole('article', { name: 'YouTube: Video channel' });
  const twitch = screen.getAllByRole('article', { name: /^Twitch:/ });
  expect(twitch).toHaveLength(1);
  expect(within(twitch[0]).getByRole('link', { name: /AlderStreamer Twitch Live Alerts/ })).toBeVisible();
  expect(within(row).getByRole('link', { name: 'Prepare alert' })).toBeVisible();
  openSameTab(within(row).getByRole('link', { name: 'Feature in Hub' }));
  library.unmount();
  render(<CreatorHubView guildId={guildId} csrfToken={null} isFixture />);
  const field = screen.getByRole('textbox', { name: 'Social profile URL' });
  expect(field).toHaveValue('https://www.youtube.com/@extra');
  fireEvent.click(screen.getByRole('button', { name: 'Add profile' }));
  expect(await screen.findByRole('group', { name: 'Account 1 settings' })).toBeVisible();
  const account = within(screen.getByRole('group', { name: 'Account 1 settings' }));
  const color = account.getByRole('textbox', { name: 'Accent color' });
  expect(color).toHaveValue('#FF0033');
  fireEvent.change(color, { target: { value: '#123456' } });
  expect(color).toHaveValue('#123456');
  fireEvent.click(account.getByRole('button', { name: 'Use platform color' }));
  expect(color).toHaveValue('#FF0033');
  fireEvent.click(screen.getByRole('button', { name: /^Save$/ }));
  expect(await screen.findByText('Fixture saved locally.')).toBeVisible();
  expect(fixtureHubs.get(guildId)?.hub.profileLinks?.map(link => link.label)).toEqual(['Main Twitch']);
  expect(fetcher).not.toHaveBeenCalled();
});

it('prevents an alert from being saved with a bot that cannot write to the selected destination', async () => {
  const workspace = await adapter.getSocialWorkspace(guildId);
  const channel = {...workspace.availableChannels.find(row=>!row.isThread)!,botCanSend:false,categoryName:'Creator operations'};
  const onCreateRule=vi.fn();
  render(<SocialAlertsView workspace={{...workspace,availableChannels:[channel]}} loading={false} error={null} isFixture mutating={false}
    selectedRuleId={null} onRefresh={()=>{}} onProviderFilterChange={()=>{}} onSelectRule={()=>{}}
    onCreateRule={onCreateRule} onUpdateRule={vi.fn()} onDeleteRule={vi.fn()} onTestRule={vi.fn()} onCheckRuleNow={async()=>null} />);
  fireEvent.click(screen.getByRole('button',{name:'Create alert'}));
  const dialog=await screen.findByRole('dialog',{name:'Create social alert'});
  fireEvent.click(within(dialog).getByRole('combobox',{name:'Discord destination channel'}));
  fireEvent.click(await screen.findByRole('option',{name:/Bot cannot send/i}));
  expect(within(dialog).getByText(/Intendant cannot post here directly/)).toBeVisible();
  const repair=within(dialog).getByRole('link',{name:'Check channel permissions (new tab)'});
  expect(repair).toHaveAttribute('href','/app/servers/'+guildId+'/channel-directory?channel='+channel.id);
  expect(repair).toHaveAttribute('target','_blank');
  expect(within(dialog).getByRole('button',{name:'Save alert'})).toBeDisabled();
  expect(onCreateRule).not.toHaveBeenCalled();
});

it('does not move an existing bot alert to a channel where the bot cannot post', async () => {
  const workspace = await adapter.getSocialWorkspace(guildId);
  const rule = {...workspace.rules[0],senderMode:'bot' as const,webhookId:null};
  const channel = {...workspace.availableChannels.find(row=>!row.isThread&&row.id!==rule.channelId)!,botCanSend:false,categoryName:'Creator operations'};
  const onUpdateRule=vi.fn();
  render(<SocialAlertsView workspace={{...workspace,rules:[rule],availableChannels:[...workspace.availableChannels.filter(x=>x.id!==channel.id),channel]}} loading={false} error={null} isFixture mutating={false}
    selectedRuleId={null} onRefresh={()=>{}} onProviderFilterChange={()=>{}} onSelectRule={()=>{}}
    onCreateRule={vi.fn()} onUpdateRule={onUpdateRule} onDeleteRule={vi.fn()} onTestRule={vi.fn()} onCheckRuleNow={async()=>null} />);
  fireEvent.click(screen.getByRole('button',{name:'Edit delivery'}));
  const dialog=await screen.findByRole('dialog',{name:'Edit alert delivery'});
  expect(within(dialog).getByRole('button',{name:'Save delivery'})).toBeEnabled();
  fireEvent.click(within(dialog).getByRole('combobox',{name:'Discord destination channel'}));
  fireEvent.click(await screen.findByRole('option',{name:/Bot cannot send/i}));
  expect(within(dialog).getByText(/Intendant cannot post here directly/)).toBeVisible();
  expect(within(dialog).getByRole('button',{name:'Save delivery'})).toBeDisabled();
  expect(onUpdateRule).not.toHaveBeenCalled();
});
