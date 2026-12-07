// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest';
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import { AnnouncementsView } from '../src/components/AnnouncementsView';
import { AnnouncementDeliveryIssues } from '../src/components/AnnouncementDeliveryIssues';
import { FixturePreviewAdapter } from '../src/fixture/fixture-adapter';

const guildId = '100000000000000001';
const channelId = '100000000000000002';
const ready = {
  eventRules: [],
  recentDeliveries: [],
  receiverConfigured: true,
  receiverMode: 'managed',
  intakeEnabled: true,
  dispatchEnabled: true,
  gatewayStatus: { ready: true, reason: 'ready' },
};

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  localStorage.clear();
  sessionStorage.clear();
});

async function open(workspace: unknown) {
  const adapter = new FixturePreviewAdapter('dual_operator', 'normal');
  const resources = await adapter.getEmbedsWorkspace(guildId);
  Object.defineProperty(adapter, 'mode', { value: 'live' });
  let current = workspace;
  const fetcher = vi.fn(async (input: string) => {
    if (input.endsWith('?resources=1')) return Response.json(resources);
    return current instanceof Response ? current : Response.json(current);
  });
  vi.stubGlobal('fetch', fetcher);
  render(<AnnouncementsView guildId={guildId} adapter={adapter} owner />);
  await screen.findByRole('switch',{name:'Welcome announcement'});
  return { setWorkspace: (next: unknown) => { current = next; }, fetcher };
}

it('keeps status out of the editor and links to Issues without losing the draft', async () => {
  const { fetcher } = await open({ ...ready, dispatchEnabled: false, dispatchBlockReason: 'outside_managed_guild' });
  expect(screen.queryByRole('region',{name:'Delivery status'})).not.toBeInTheDocument();
  const link=screen.getByRole('link',{name:'View announcement delivery in Diagnostics (new tab)'});
  expect(link).toHaveAttribute('href', '/app/servers/'+guildId+'/issues#announcement-delivery');
  expect(link).toHaveAttribute('target','_blank');
  expect(screen.queryByText('Delivery not enabled for this server')).not.toBeInTheDocument();
  expect(screen.queryByText(/Next steps|Last checked|Refresh delivery status/)).not.toBeInTheDocument();
  const draft=screen.getByRole('textbox',{name:/Message text/i});
  fireEvent.change(draft,{target:{value:'Keep this draft {member.name}'}});
  expect(draft).toHaveValue('Keep this draft {member.name}');
  expect(screen.getByText('Unsaved settings · Saved: Off')).toBeInTheDocument();
  expect(fetcher).toHaveBeenCalledTimes(2);
});

it('checks scoped readiness in Issues and clears details after denied access',async()=>{
  let forbidden=false;
  const fetcher=vi.fn(async()=>forbidden?new Response(null,{status:403}):Response.json({...ready,dispatchEnabled:false,
    dispatchBlockReason:'outside_managed_guild'}));
  vi.stubGlobal('fetch',fetcher);
  render(<AnnouncementDeliveryIssues guildId={guildId} fixture={false}/>);
  const issue=within(screen.getByRole('region',{name:'Announcement delivery'}));
  expect(await issue.findByText('Delivery not enabled for this server')).toBeInTheDocument();
  expect(issue.getByText('Connected')).toBeInTheDocument();
  expect(issue.getByText(/isn’t set up to post in this server yet/)).toBeInTheDocument();
  expect(fetcher).toHaveBeenCalledExactlyOnceWith('/api/guilds/'+guildId+'/announcements?readiness=1',expect.objectContaining({credentials:'same-origin'}));
  forbidden=true;
  fireEvent.click(issue.getByRole('button',{name:'Refresh delivery status'}));
  expect(await issue.findByText('Owner access required')).toBeInTheDocument();
  expect(issue.queryByText('Connected')).not.toBeInTheDocument();
});

it('does not report an external receiver as a verified Gateway',async()=>{
  vi.stubGlobal('fetch',vi.fn(async()=>Response.json({...ready,receiverMode:'external',gatewayStatus:undefined})));
  render(<AnnouncementDeliveryIssues guildId={guildId} fixture={false}/>);
  expect(await screen.findByText('Delivery connection not verified')).toBeInTheDocument();
  expect(screen.getByText('External')).toBeInTheDocument();
  expect(screen.getByText(/Check the external receiver separately/)).toBeInTheDocument();
});

it('distinguishes pending, interrupted, and sent receipts and links only the sent message', async () => {
  const basic = { channel_id: channelId, error_code: null, discord_message_id: null, queued_at: 10 };
  await open({
    ...ready,
    recentDeliveries: [
      { ...basic, rule_id: 'announcement-join', event_key: 'one', status: 'pending' },
      { ...basic, rule_id: 'announcement-leave', event_key: 'two', status: 'ambiguous', error_code: 'SEND_INTERRUPTED', discord_message_id: '100000000000000003', attempted_at: 20, attempt_count: 2 },
      { ...basic, rule_id: 'announcement-boost', event_key: 'three', status: 'sent', discord_message_id: '100000000000000004', attempted_at: 30, attempt_count: 1 },
      { ...basic, rule_id: 'announcement-ban', event_key: 'four', status: 'sent', discord_message_id: 'invalid' },
    ],
  });
  const panel = screen.getByText('Delivery history').closest('details')!;
  panel.open = true;
  const history = within(panel);
  expect(history.getByText(/Welcome.*Queued/i)).toBeInTheDocument();
  expect(history.getByText(/Goodbye.*Outcome unknown/i)).toBeInTheDocument();
  expect(history.getByText(/Last attempt.*2 attempts/i)).toBeInTheDocument();
  expect(history.getByText(/Boost.*Sent/i)).toBeInTheDocument();
  expect(history.getByText(/Ban.*Receipt not verified/i)).toBeInTheDocument();
  expect(history.getByRole('link', { name: 'Open Discord message' })).toHaveAttribute('href', 'https://discord.com/channels/'+guildId+'/'+channelId+'/100000000000000004');
});

it('keeps the fixture editor free of duplicate status',async()=>{
  render(<AnnouncementsView guildId={guildId} adapter={new FixturePreviewAdapter('dual_operator','normal')} owner />);
  expect(await screen.findByRole('switch',{name:'Welcome announcement'})).toBeInTheDocument();
  expect(screen.queryByText('Preview only')).not.toBeInTheDocument();
  expect(screen.getByRole('link',{name:'View announcement delivery in Diagnostics (new tab)'})).toBeInTheDocument();
});

it('focuses the delivery heading when opened from a troubleshooting shortcut', () => {
  const priorUrl = window.location.href;
  window.history.replaceState({}, '', '/app/servers/' + guildId + '/issues#announcement-delivery');
  try {
    render(<AnnouncementDeliveryIssues guildId={guildId} fixture />);
    expect(screen.getByRole('heading', { name: 'Announcement delivery' })).toHaveFocus();
  } finally {
    window.history.replaceState({}, '', priorUrl);
  }
});
