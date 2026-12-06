// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest';
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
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
  const fetcher=vi.fn(async (url:string, init?:RequestInit)=>{
    expect(init?.method??'GET').toBe('GET');
    if (url.endsWith('?resources=1')) return Response.json(resources);
    if (url.endsWith('historyOffset=20')) return Response.json({ ...workspace, recentDeliveries:[row('failed')] });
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
