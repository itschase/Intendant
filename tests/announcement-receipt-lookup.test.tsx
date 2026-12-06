// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest';
import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import { AnnouncementsView } from '../src/components/AnnouncementsView';
import { FixturePreviewAdapter } from '../src/fixture/fixture-adapter';
import { announcementReceiptLookupHeader } from '../shared/announcement-history';

const guildId='100000000000000001';
const channel='100000000000000101';
const messageId='100000000000000102';
const missId='100000000000000103';
const receipt={rule_id:'announcement-join',channel_id:channel,queued_at:42,discord_message_id:messageId};
const workspace={eventRules:[],recentDeliveries:[],intakeEnabled:false,dispatchEnabled:false};

afterEach(()=>{cleanup();vi.unstubAllGlobals();localStorage.clear();sessionStorage.clear();});

async function openLookup() {
  const outer=(await screen.findByText('Delivery history')).closest('details')!;
  outer.open=true;
  const inner=within(outer).getByText('Find a recent message receipt').closest('details')!;
  inner.open=true;
  return within(inner);
}

it('uses one explicit lookup request without putting IDs in its URL and never replaces editor drafts',async()=>{
  const adapter=new FixturePreviewAdapter('dual_operator','normal');
  const resources=await adapter.getEmbedsWorkspace(guildId);
  Object.defineProperty(adapter,'mode',{value:'live'});
  const requests: Array<{id:string; signal?:AbortSignal|null; resolve:(response:Response)=>void}>=[];
  const fetcher=vi.fn(async (url:string,init?:RequestInit)=>{
    const id=new Headers(init?.headers).get(announcementReceiptLookupHeader);
    if (id!==null) {
      expect(url).toBe('/api/guilds/'+guildId+'/announcements');
      expect(init?.method??'GET').toBe('GET');
      return new Promise<Response>(resolve=>requests.push({id,signal:init?.signal,resolve}));
    }
    return url.endsWith('resources=1')?Response.json(resources):Response.json(workspace);
  });
  vi.stubGlobal('fetch',fetcher);
  render(<AnnouncementsView guildId={guildId} adapter={adapter} owner />);
  const lookup=await openLookup();
  const draft=screen.getByRole('textbox',{name:/Message text/i});
  fireEvent.change(draft,{target:{value:'Keep my draft'}});
  const field=lookup.getByLabelText('Discord message ID');
  const button=lookup.getByRole('button',{name:'Look up receipt'});
  fireEvent.change(field,{target:{value:'short'}});
  expect(button).toBeDisabled();
  fireEvent.change(field,{target:{value:messageId}});
  expect(requests).toHaveLength(0);
  fireEvent.click(button);
  expect(requests).toHaveLength(1);
  expect(requests[0].id).toBe(messageId);
  await act(async()=>requests[0].resolve(Response.json({receipt})));
  expect(await lookup.findByText('Recorded sent receipt found: Welcome')).toBeInTheDocument();
  expect(lookup.getByRole('link',{name:'Open matched Discord message'})).toHaveAttribute('href',
    'https://discord.com/channels/'+guildId+'/'+channel+'/'+messageId);
  fireEvent.change(field,{target:{value:missId}});
  expect(lookup.queryByRole('link')).not.toBeInTheDocument();
  fireEvent.click(lookup.getByRole('button',{name:'Look up receipt'}));
  fireEvent.change(field,{target:{value:messageId}});
  expect(requests[1].signal?.aborted).toBe(true);
  await act(async()=>requests[1].resolve(Response.json({receipt:{...receipt,discord_message_id:missId}})));
  expect(lookup.queryByRole('link')).not.toBeInTheDocument();
  expect(requests).toHaveLength(2);
  fireEvent.change(field,{target:{value:missId}});
  fireEvent.click(lookup.getByRole('button',{name:'Look up receipt'}));
  await act(async()=>requests[2].resolve(Response.json({receipt:null})));
  expect(lookup.getByText(/does not mean the message was not sent/)).toBeInTheDocument();
  expect(draft).toHaveValue('Keep my draft');
  expect(requests).toHaveLength(3);
});

it('never presents a fixture receipt as a Discord link or a real send',async()=>{
  localStorage.setItem('intendant:fixture:announcements:'+guildId,JSON.stringify({...workspace,
    recentDeliveries:[{...receipt,event_key:'synthetic',status:'sent',error_code:null}],
  }));
  const fetcher=vi.fn(async()=>{throw new Error('No network calls in a fixture.');});
  vi.stubGlobal('fetch',fetcher);
  render(<AnnouncementsView guildId={guildId} adapter={new FixturePreviewAdapter('dual_operator','normal')} owner />);
  const lookup=await openLookup();
  fireEvent.change(lookup.getByLabelText('Discord message ID'),{target:{value:messageId}});
  fireEvent.click(lookup.getByRole('button',{name:'Look up receipt'}));
  expect(lookup.getByText('Sample receipt found: Welcome')).toBeInTheDocument();
  expect(lookup.queryByRole('link')).not.toBeInTheDocument();
  expect(fetcher).not.toHaveBeenCalled();
});
