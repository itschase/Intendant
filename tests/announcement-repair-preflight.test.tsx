// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest';
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import { AnnouncementsView } from '../src/components/AnnouncementsView';
import { FixturePreviewAdapter } from '../src/fixture/fixture-adapter';
import { buildDashboardPath } from '../src/lib/routing';

const guildId='100000000000000001';
const workspace={
  eventRules:[], recentDeliveries:[], receiverMode:'managed', receiverConfigured:true,
  intakeEnabled:false, dispatchEnabled:true, gatewayStatus:{ ready:false, reason:'no_enabled_rules' },
};

afterEach(()=>{
  cleanup();
  vi.unstubAllGlobals();
  localStorage.clear();
  sessionStorage.clear();
});

const pane=async()=>within(await screen.findByRole('region',{name:'Draft checks'}));
const welcomeToggle=()=>screen.getByRole('switch',{name:'Welcome announcement'});

async function openLive({ botAbsent=false, scopeBlocked=false }: {botAbsent?:boolean; scopeBlocked?:boolean}={}) {
  const adapter=new FixturePreviewAdapter('dual_operator','normal');
  const resources=await adapter.getEmbedsWorkspace(guildId);
  Object.defineProperty(adapter,'mode',{value:'live'});
  const fetcher=vi.fn(async (url:string, init?:RequestInit)=>{
    expect(init?.method??'GET').toBe('GET');
    if (url.endsWith('?resources=1')) return Response.json(botAbsent?{ ...resources, availableChannels:[], channelsStatus:'not_installed' }:resources);
    return Response.json(scopeBlocked?{
      ...workspace, receiverMode:'none', receiverConfigured:false, gatewayStatus:undefined, dispatchEnabled:false, dispatchBlockReason:'outside_managed_guild',
    }:workspace);
  });
  vi.stubGlobal('fetch',fetcher);
  render(<AnnouncementsView guildId={guildId} adapter={adapter} owner />);
  await screen.findByRole('switch',{name:'Welcome announcement'});
  return { fetcher };
}

it('keeps destination help available when editing with a verified missing bot',async()=>{
  const { fetcher }=await openLive({botAbsent:true});
  expect(screen.queryByRole('region',{name:'Draft checks'})).not.toBeInTheDocument();
  const draft=screen.getByRole('textbox',{name:/Message text/i});
  fireEvent.change(draft,{target:{value:'Keep my notes {member.name}'}});
  fireEvent.click(welcomeToggle());
  const preflight=await pane();
  expect(await preflight.findByText('Destinations unavailable')).toBeInTheDocument();
  const setup=preflight.getByRole('link',{name:'Check this server in Setup (new tab)'});
  expect(setup).toHaveAttribute('href',buildDashboardPath({ guildId,tab:'setup' }));
  expect(setup).toHaveAttribute('target','_blank');
  expect(draft).toHaveValue('Keep my notes {member.name}');
  expect(fetcher).toHaveBeenCalledTimes(2);
});

it('checks destination, content, and disable-only drafts without writing a fixture rule',async()=>{
  const adapter=new FixturePreviewAdapter('dual_operator','normal');
  const resources=await adapter.getEmbedsWorkspace(guildId);
  const storageKey='intendant:fixture:announcements:'+guildId;
  const chosen=resources.availableChannels.find(c=>c.botCanSend && !c.isThread)!;
  render(<AnnouncementsView guildId={guildId} adapter={adapter} owner />);
  fireEvent.click(await screen.findByRole('switch',{name:'Welcome announcement'}));
  const preflight=await pane();
  expect(await preflight.findByText('Destination needs attention')).toBeInTheDocument();
  expect(preflight.getByText('Choose a Discord channel from Destination.')).toBeInTheDocument();
  fireEvent.click(welcomeToggle());
  fireEvent.change(screen.getByRole('textbox',{name:/Message text/i}),{target:{value:'Prepare this while off'}});
  expect((await pane()).getByText('Choose a Discord channel from Destination.')).toBeInTheDocument();
  expect(screen.getByRole('button',{name:'Save announcement'})).toBeDisabled();
  expect(localStorage.getItem(storageKey)).toBeNull();
  cleanup();

  const seed=(channel_id:string)=>JSON.stringify({ ...workspace,eventRules:[
    { id:'announcement-join',kind:'join',name:'Welcome',enabled:1,channel_id,wait_for_screening:0 },
  ] });
  localStorage.setItem(storageKey,seed(chosen.id));
  render(<AnnouncementsView guildId={guildId} adapter={adapter} owner />);
  const draft=await screen.findByRole('textbox',{name:/Message text/i});
  fireEvent.change(draft,{target:{value:'Edited {member.name}'}});
  const saved=await pane();
  expect(saved.getByText('Draft ready to save')).toBeInTheDocument();
  fireEvent.change(draft,{target:{value:''}});
  expect(saved.getByText('Message or banner needs attention')).toBeInTheDocument();
  expect(localStorage.getItem(storageKey)).toBe(seed(chosen.id));
  cleanup();

  const missingDestination=seed('100000000000009999');
  localStorage.setItem(storageKey,missingDestination);
  render(<AnnouncementsView guildId={guildId} adapter={adapter} owner />);
  fireEvent.click(await screen.findByRole('switch',{name:'Welcome announcement'}));
  const revoking=await pane();
  expect(revoking.getByText('Ready to turn off')).toBeInTheDocument();
  expect(screen.getByRole('button',{name:'Save announcement'})).toBeEnabled();
  expect(localStorage.getItem(storageKey)).toBe(missingDestination);
  expect(revoking.queryByRole('link')).not.toBeInTheDocument();
});
