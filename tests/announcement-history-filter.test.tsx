// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest';
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import { announcementHistoryCursorHeader, parseAnnouncementHistoryCursor } from '../shared/announcement-history';
import { AnnouncementsView } from '../src/components/AnnouncementsView';
import { FixturePreviewAdapter } from '../src/fixture/fixture-adapter';

const guildId = '100000000000000001';
const messageId = '100000000000000004';
const workspace = { eventRules: [], receiverConfigured: false, intakeEnabled: false, dispatchEnabled: false };
const row = (status:string, id:string|null=null) =>
  ({ rule_id:'announcement-join', event_key:status+(id??''), channel_id:'100000000000000002', status, discord_message_id:id, error_code:null, queued_at:10 });

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  localStorage.clear();
  sessionStorage.clear();
});

async function historyPanel() {
  const details=(await screen.findByText('Delivery history')).closest('details')!;
  details.open=true;
  return within(details);
}

it('filters only loaded receipts, verifies sent IDs, and preserves the filter across deliberate pagination', async () => {
  const adapter = new FixturePreviewAdapter('dual_operator','normal');
  const resources = await adapter.getEmbedsWorkspace(guildId);
  Object.defineProperty(adapter,'mode',{value:'live'});
  let failedPage=false;
  const fetcher=vi.fn(async (url:string, init?:RequestInit)=>{
    expect(init?.method??'GET').toBe('GET');
    if (url.endsWith('?resources=1')) return Response.json(resources);
    if (url.endsWith('historyOffset=20')) {
      expect(url).not.toContain('future-status');
      expect(parseAnnouncementHistoryCursor(new Headers(init?.headers).get(announcementHistoryCursorHeader)??''))
        .toMatchObject({ event_key:'future-status', rule_id:'announcement-join', queued_at:10 });
      if (!failedPage) {
        failedPage=true;
        return Response.json({message:'History temporarily unavailable.'},{status:503});
      }
      return Response.json({ ...workspace, recentDeliveries:[row('failed')] });
    }
    return Response.json({ ...workspace, moreDeliveries:true, recentDeliveries:[
      row('sent',messageId), row('sent','malformed'), row('failed'), row('ambiguous'), row('pending'), row('sending'), row('cancelled'), row('future-status'),
    ] });
  });
  vi.stubGlobal('fetch',fetcher);
  render(<AnnouncementsView guildId={guildId} adapter={adapter} owner />);
  const history=await historyPanel();
  const filters=within(history.getByRole('group',{name:'Filter history by outcome'}));
  const choose=(name:string)=>fireEvent.click(filters.getByRole('button',{name}));
  expect(history.getByRole('status')).toHaveTextContent('Showing 8 of 8 entries on this page.');
  const initialRequests=fetcher.mock.calls.length;
  const draft=screen.getByRole('textbox',{name:/Message text/i});
  fireEvent.change(draft,{target:{value:'Local draft'}});
  choose('Needs attention');
  expect(history.getByRole('status')).toHaveTextContent('Showing 4 of 8');
  expect(history.getByText(/Receipt not verified/)).toBeInTheDocument();
  expect(history.getByText(/Outcome unknown/)).toBeInTheDocument();
  expect(history.getByText(/Unrecognized status/)).toBeInTheDocument();
  expect(history.queryByRole('link',{name:'Open Discord message'})).not.toBeInTheDocument();
  choose('Queued or sending');
  expect(history.getByRole('status')).toHaveTextContent('Showing 2 of 8');
  choose('Cancelled');
  expect(history.getByRole('status')).toHaveTextContent('Showing 1 of 8');
  choose('Confirmed sent');
  expect(history.getByRole('status')).toHaveTextContent('Showing 1 of 8');
  expect(history.getByRole('link',{name:'Open Discord message'})).toHaveAttribute('href',expect.stringContaining(messageId));
  expect(fetcher.mock.calls.length).toBe(initialRequests);
  expect(draft).toHaveValue('Local draft');

  fireEvent.click(history.getByRole('button',{name:'Next'}));
  expect(await history.findByText('Page 1 (could not load page 2)')).toBeInTheDocument();
  expect(history.getByRole('button',{name:'Next'})).toBeDisabled();
  fireEvent.click(screen.getByRole('button',{name:'Retry',exact:true}));
  expect(await history.findByText('No deliveries match this filter on this page.')).toBeInTheDocument();
  expect(history.getByRole('status')).toHaveTextContent('Showing 0 of 1 entry on this page.');
  const paginationRequests=fetcher.mock.calls.length;
  fireEvent.click(history.getByRole('button',{name:'Clear filter'}));
  expect(filters.getByRole('button',{name:'All'})).toHaveAttribute('aria-pressed','true');
  expect(filters.getByRole('button',{name:'All'})).toHaveFocus();
  expect(history.getByRole('status')).toHaveTextContent('Showing 1 of 1 entry on this page.');
  expect(history.getByText('Page 2')).toBeInTheDocument();
  expect(fetcher.mock.calls.length).toBe(paginationRequests);
});

it('does not represent fixture history as confirmed live Discord delivery', async () => {
  localStorage.setItem('intendant:fixture:announcements:'+guildId,JSON.stringify({ ...workspace, recentDeliveries:[row('sent',messageId)] }));
  render(<AnnouncementsView guildId={guildId} adapter={new FixturePreviewAdapter('dual_operator','normal')} owner />);
  const history=await historyPanel();
  fireEvent.click(history.getByRole('button',{name:'Sample sent'}));
  expect(history.getByRole('status')).toHaveTextContent('Showing 1 of 1 entry');
  expect(history.queryByRole('button',{name:'Confirmed sent'})).not.toBeInTheDocument();
  expect(history.queryByRole('link',{name:'Open Discord message'})).not.toBeInTheDocument();
});

it('isolates one member event and delivery outcome without changing the editor or requesting more history', async () => {
  const fetcher=vi.fn();
  vi.stubGlobal('fetch',fetcher);
  const deliver=(event:string,status:string,id:string|null=null)=>({
    ...row(status,id),rule_id:'announcement-'+event,event_key:event+':'+status,
  });
  localStorage.setItem('intendant:fixture:announcements:'+guildId,JSON.stringify({
    ...workspace,recentDeliveries:[
      deliver('join','sent',messageId), deliver('leave','failed'), deliver('boost','pending'),
      deliver('ban','failed'), deliver('ban','sent',messageId),
    ],
  }));
  render(<AnnouncementsView guildId={guildId} adapter={new FixturePreviewAdapter('dual_operator','normal')} owner />);
  const history=await historyPanel();
  const events=within(history.getByRole('group',{name:'Filter history by event'}));
  const outcomes=within(history.getByRole('group',{name:'Filter history by outcome'}));
  const initialRequests=fetcher.mock.calls.length;
  const draft=screen.getByRole('textbox',{name:/Message text/i});
  fireEvent.change(draft,{target:{value:'My untouched Welcome draft'}});
  fireEvent.click(events.getByRole('button',{name:'Ban'}));
  expect(history.getByRole('status')).toHaveTextContent('Showing 2 of 5');
  expect(history.queryByText(/Goodbye.+Failed/)).not.toBeInTheDocument();
  fireEvent.click(outcomes.getByRole('button',{name:'Needs attention'}));
  expect(history.getByRole('status')).toHaveTextContent('Showing 1 of 5');
  expect(history.getByText(/Ban.+Failed/)).toBeInTheDocument();
  fireEvent.click(events.getByRole('button',{name:'Boost'}));
  expect(history.getByText('No deliveries match this filter on this page.')).toBeInTheDocument();
  fireEvent.click(history.getByRole('button',{name:'Clear filter'}));
  expect(events.getByRole('button',{name:'All events'})).toHaveAttribute('aria-pressed','true');
  expect(outcomes.getByRole('button',{name:'All'})).toHaveAttribute('aria-pressed','true');
  expect(history.getByRole('status')).toHaveTextContent('Showing 5 of 5');
  expect(draft).toHaveValue('My untouched Welcome draft');
  expect(fetcher.mock.calls.length).toBe(initialRequests);
});

it('opens selected-event evidence from the editor without reloading, posting, or changing a draft', async () => {
  const fetcher=vi.fn();
  vi.stubGlobal('fetch',fetcher);
  localStorage.setItem('intendant:fixture:announcements:'+guildId,JSON.stringify({
    ...workspace,recentDeliveries:[
      {...row('sent',messageId),rule_id:'announcement-ban',event_key:'ban'},
      {...row('sending'),event_key:'join'},
    ],
  }));
  render(<AnnouncementsView guildId={guildId} adapter={new FixturePreviewAdapter('dual_operator','normal')} owner />);
  const evidence=await screen.findByRole('region',{name:'Welcome delivery evidence'});
  expect(within(evidence).getByText('On this history page: Sending')).toBeInTheDocument();
  expect(within(evidence).getByText(/Discord has not confirmed/)).toBeInTheDocument();
  const requests=fetcher.mock.calls.length;
  const draft=screen.getByRole('textbox',{name:/Message text/i});
  fireEvent.change(draft,{target:{value:'Existing message draft'}});
  const summary=screen.getByText('Delivery history');
  expect(summary.closest('details')).not.toHaveAttribute('open');
  fireEvent.click(within(evidence).getByRole('button',{name:'Review Welcome history'}));
  expect(summary.closest('details')).toHaveAttribute('open');
  expect(summary).toHaveFocus();
  const history=within(summary.closest('details')!);
  expect(history.getByRole('status')).toHaveTextContent('Showing 1 of 2');
  expect(history.getByRole('button',{name:'Welcome'})).toHaveAttribute('aria-pressed','true');
  expect(history.queryByRole('link',{name:'Open Discord message'})).not.toBeInTheDocument();
  expect(draft).toHaveValue('Existing message draft');
  expect(fetcher.mock.calls.length).toBe(requests);
});

it('does not infer the absence of Discord events from an empty loaded history page', async () => {
  render(<AnnouncementsView guildId={guildId} adapter={new FixturePreviewAdapter('dual_operator','normal')} owner />);
  const evidence=await screen.findByRole('region',{name:'Welcome delivery evidence'});
  expect(within(evidence).getByText(/No matching delivery recorded/)).toBeInTheDocument();
  expect(within(evidence).getByText(/does not show whether Discord sent an event/)).toBeInTheDocument();
});

it('separates a rate-limited retry from normal queueing and terminal failure', async () => {
  const fetcher=vi.fn();
  vi.stubGlobal('fetch',fetcher);
  const deadline=Date.parse('2026-12-06T09:05:00Z');
  localStorage.setItem('intendant:fixture:announcements:'+guildId,JSON.stringify({
    ...workspace,recentDeliveries:[
      {...row('pending'),event_key:'retry',error_code:'DISCORD_RATE_LIMITED',next_attempt_at:deadline},
      {...row('pending'),rule_id:'announcement-boost',event_key:'plain-queue',next_attempt_at:deadline},
      {...row('failed'),rule_id:'announcement-leave',event_key:'stopped',error_code:'DISCORD_RATE_LIMITED',next_attempt_at:deadline},
    ],
  }));
  render(<AnnouncementsView guildId={guildId} adapter={new FixturePreviewAdapter('dual_operator','normal')} owner />);
  const evidence=await screen.findByRole('region',{name:'Welcome delivery evidence'});
  expect(within(evidence).getByText('On this history page: Waiting to retry')).toBeInTheDocument();
  expect(within(evidence).getByText(/Retry no earlier than/).querySelector('time'))
    .toHaveAttribute('datetime',new Date(deadline).toISOString());
  const history=await historyPanel();
  fireEvent.click(history.getByRole('button',{name:'Queued or sending'}));
  expect(history.getByText(/Welcome.+Waiting to retry/)).toBeInTheDocument();
  expect(history.getByText(/Boost.+Queued/)).toBeInTheDocument();
  expect(history.getAllByText(/Retry no earlier than/)).toHaveLength(1);
  fireEvent.click(history.getByRole('button',{name:'Needs attention'}));
  expect(history.getByText(/Goodbye.+Rate-limit retries exhausted/)).toBeInTheDocument();
  expect(history.queryByText(/Retry no earlier than/)).not.toBeInTheDocument();
  expect(history.getByText(/will not retry automatically/)).toBeInTheDocument();
  expect(fetcher).not.toHaveBeenCalled();
});

it('shows the current event’s repair reason without changing or resending the rule', async () => {
  const fetcher=vi.fn();
  vi.stubGlobal('fetch',fetcher);
  localStorage.setItem('intendant:fixture:announcements:'+guildId,JSON.stringify({
    ...workspace,recentDeliveries:[{...row('failed'),error_code:'ANNOUNCEMENT_OWNER_CHANGED'}],
  }));
  render(<AnnouncementsView guildId={guildId} adapter={new FixturePreviewAdapter('dual_operator','normal')} owner />);
  const evidence=await screen.findByRole('region',{name:'Welcome delivery evidence'});
  expect(within(evidence).getByText(/current server owner must review and save/)).toBeVisible();
  const history=await historyPanel();
  expect(history.getByText(/current server owner must review and save/)).toBeVisible();
  expect(fetcher).not.toHaveBeenCalled();
});

it('shows when and where the selected event was delivered without needing to open history', async () => {
  const adapter = new FixturePreviewAdapter('dual_operator','normal');
  const resources = await adapter.getEmbedsWorkspace(guildId);
  Object.defineProperty(adapter,'mode',{value:'live'});
  const historicalChannel = '100000000000000002';
  const savedChannel = '100000000000000005';
  const queued = Date.UTC(2026,11,5,19,10);
  const attempted = queued + 1200;
  const fetcher = vi.fn(async (url:string, init?:RequestInit) => {
    expect(init?.method??'GET').toBe('GET');
    if(url.endsWith('?resources=1')) return Response.json({
      ...resources, availableChannels:[{id:historicalChannel,name:'old-welcome',type:0,botCanSend:true}],
    });
    return Response.json({ ...workspace, eventRules:[{
      id:'announcement-join', name:'Welcome', kind:'join', enabled:1, channel_id:savedChannel, wait_for_screening:0,
    }], recentDeliveries:[
      {...row('sent',messageId), queued_at:queued, attempted_at:attempted},
      {...row('sent',messageId), rule_id:'announcement-ban', event_key:'malformed-path', channel_id:'../not-a-channel'},
    ] });
  });
  vi.stubGlobal('fetch',fetcher);
  render(<AnnouncementsView guildId={guildId} adapter={adapter} owner />);
  const evidence=within(await screen.findByRole('region',{name:'Welcome delivery evidence'}));
  expect(await evidence.findByText(/Recorded destination: #old-welcome/)).toHaveTextContent('The current saved destination is different.');
  expect(evidence.getByText(/Queued/).querySelector('time')).toHaveAttribute('datetime',new Date(queued).toISOString());
  expect(evidence.getByText(/Last attempt/).querySelectorAll('time')[1]).toHaveAttribute('datetime',new Date(attempted).toISOString());
  expect(evidence.getByRole('link',{name:'Open recorded Discord message'}))
    .toHaveAttribute('href','https://discord.com/channels/'+guildId+'/'+historicalChannel+'/'+messageId);
  expect(screen.getByText('Delivery history').closest('details')).not.toHaveAttribute('open');
  const reads=fetcher.mock.calls.length;
  fireEvent.mouseDown(screen.getByRole('tab',{name:'Ban'}),{button:0,ctrlKey:false});
  const ban=within(await screen.findByRole('region',{name:'Ban delivery evidence'}));
  expect(ban.queryByRole('link')).not.toBeInTheDocument();
  const history=await historyPanel();
  const eventFilters=within(history.getByRole('group',{name:'Filter history by event'}));
  fireEvent.click(eventFilters.getByRole('button',{name:'Ban'}));
  expect(history.queryByRole('link')).not.toBeInTheDocument();
  expect(fetcher.mock.calls).toHaveLength(reads);
});
