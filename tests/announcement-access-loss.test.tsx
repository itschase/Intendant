// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest';
import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import { AnnouncementsView } from '../src/components/AnnouncementsView';
import { FixturePreviewAdapter } from '../src/fixture/fixture-adapter';
import { announcementReceiptLookupHeader } from '../shared/announcement-history';

const guild = '100000000000000001';
const channel = '100000000000000101';
const msg = '100000000000000102';
const row = { rule_id:'announcement-join', event_key:'one', channel_id:channel, queued_at:42,
  discord_message_id:msg, status:'sent', error_code:null };
const empty = { eventRules:[], recentDeliveries:[], intakeEnabled:false, dispatchEnabled:false };
const prior = {...empty, moreDeliveries:true, recentDeliveries:[row]};
const retry = () => screen.getByRole('button',{name:'Retry access check'});
const draft = () => screen.getByRole('textbox',{name:/Message text/i});
function openHistory() {
  const details=screen.getByText('Delivery history').closest('details')!;
  details.open=true;
  return within(details);
}
async function example() {
  const adapter=new FixturePreviewAdapter('dual_operator','normal');
  const resources=await adapter.getEmbedsWorkspace(guild);
  Object.defineProperty(adapter,'mode',{value:'live'});
  return {adapter,resources};
}
afterEach(()=>{cleanup();vi.unstubAllGlobals();localStorage.clear();sessionStorage.clear();});

it.each([401,403])('closes a previously authorized workspace on a %i read and only shows fresh data after retry',async (status)=>{
  const {adapter,resources}=await example();
  let denied=false, recovered=false;
  const fetcher=vi.fn(async (url:string,init?:RequestInit)=>{
    expect(init?.method??'GET').toBe('GET');
    if(url.endsWith('resources=1')) return Response.json(resources);
    if(denied&&!recovered) return Response.json({code:status===401?'UNAUTHENTICATED':'OWNER_REQUIRED'},{status});
    return Response.json(recovered?empty:prior);
  });
  vi.stubGlobal('fetch',fetcher);
  render(<AnnouncementsView guildId={guild} adapter={adapter} owner />);
  await screen.findByText('Delivery history');
  fireEvent.change(draft(),{target:{value:'Do not expose stale text'}});
  denied=true;
  fireEvent.click(openHistory().getByRole('button',{name:'Next'}));
  expect(await screen.findByRole('alert')).toHaveTextContent(status===401?/sign in again/i:/owner access could not be confirmed/i);
  expect(screen.queryByText('Delivery history')).not.toBeInTheDocument();
  expect(screen.queryByDisplayValue('Do not expose stale text')).not.toBeInTheDocument();
  expect(screen.queryByRole('link',{name:/discord message/i})).not.toBeInTheDocument();
  recovered=true;
  fireEvent.click(retry());
  await screen.findByText('Delivery history');
  expect(draft()).not.toHaveValue('Do not expose stale text');
  expect(openHistory().getByText(/No delivery entries/)).toBeInTheDocument();
});

it('protects the entire workspace when a receipt read denies access',async()=>{
  const {adapter,resources}=await example();
  vi.stubGlobal('fetch',vi.fn(async (url:string,init?:RequestInit)=>{
    if(new Headers(init?.headers).has(announcementReceiptLookupHeader)) return Response.json({code:'OWNER_REQUIRED'},{status:403});
    return url.endsWith('resources=1')?Response.json(resources):Response.json(prior);
  }));
  render(<AnnouncementsView guildId={guild} adapter={adapter} owner />);
  await screen.findByText('Delivery history');
  const lookup=openHistory().getByText('Find a recent message receipt').closest('details')!;
  lookup.open=true;
  fireEvent.change(within(lookup).getByLabelText('Discord message ID'),{target:{value:msg}});
  fireEvent.click(within(lookup).getByRole('button',{name:'Look up receipt'}));
  expect(await screen.findByRole('button',{name:'Retry access check'})).toBeInTheDocument();
  expect(screen.queryByText('Delivery history')).not.toBeInTheDocument();
});

it('does not paint a late response after the resources read denies access',async()=>{
  const {adapter}=await example();
  let release!: (response: Response) => void;
  const delayed=new Promise<Response>(resolve=>{release=resolve;});
  vi.stubGlobal('fetch',vi.fn(async (url:string)=>
    url.endsWith('resources=1') ? Response.json({code:'GUILD_ACCESS_DENIED'},{status:403}) : delayed));
  render(<AnnouncementsView guildId={guild} adapter={adapter} owner />);
  await screen.findByRole('button',{name:'Retry access check'});
  await act(async()=>release(Response.json(prior)));
  expect(screen.queryByText('Delivery history')).not.toBeInTheDocument();
  expect(retry()).toBeInTheDocument();
});

it('keeps the draft for destination-specific write errors but closes on explicit ownership denial',async()=>{
  const {adapter,resources}=await example();
  const enabled={id:'announcement-join',name:'Welcome',kind:'join',enabled:1,channel_id:channel,wait_for_screening:0};
  let code='DESTINATION_DENIED';
  vi.stubGlobal('fetch',vi.fn(async (url:string,init?:RequestInit)=>{
    if(init?.method==='PATCH') return Response.json({code,error:code==='DESTINATION_DENIED'?'Channel cannot be used.':'No longer the owner.'},{status:403});
    if(url.endsWith('resources=1')) return Response.json(resources);
    return Response.json({...prior,eventRules:[enabled]});
  }));
  render(<AnnouncementsView guildId={guild} adapter={adapter} owner />);
  const toggle=await screen.findByRole('switch',{name:'Welcome announcement'});
  fireEvent.click(toggle);
  const save=screen.getByRole('button',{name:'Save announcement'});
  fireEvent.click(save);
  expect(await screen.findByText('Channel cannot be used.')).toBeInTheDocument();
  expect(toggle).not.toBeChecked();
  expect(screen.getByText('Delivery history')).toBeInTheDocument();
  code='OWNER_REQUIRED';
  fireEvent.click(save);
  expect(await screen.findByRole('button',{name:'Retry access check'})).toBeInTheDocument();
  expect(screen.queryByText('Delivery history')).not.toBeInTheDocument();
});
