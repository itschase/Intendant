// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import { AnnouncementsView } from '../src/components/AnnouncementsView';
import { FixturePreviewAdapter } from '../src/fixture/fixture-adapter';
import { defaultAnnouncementMessage } from '../shared/announcement-message';

const guild='100000000000000001';
afterEach(()=>{cleanup();vi.unstubAllGlobals();localStorage.clear();sessionStorage.clear();});

it('loads a saved version into the current event draft without writing or switching live settings',async()=>{
  const adapter=new FixturePreviewAdapter('dual_operator','normal');
  const resources=await adapter.getEmbedsWorkspace(guild);
  const channel=resources.availableChannels.find(row=>row.botCanSend&&!row.isThread)!;
  Object.defineProperty(adapter,'mode',{value:'live'});
  const saved=defaultAnnouncementMessage('join');saved.draft.content='Published current';
  const version=defaultAnnouncementMessage('join');version.draft.content='Saved earlier';
  const requests=vi.fn(async (url:string,init?:RequestInit)=>{
    expect(init?.method??'GET').toBe('GET');
    if(url.endsWith('resources=1'))return Response.json({...resources,guild:{id:guild,name:'Fixture server'}});
    if(url.endsWith('settingsHistory=join&version=7'))return Response.json({settings:{
      enabled:false,waitForScreening:true,dmEnabled:false,channelId:channel.id,message:version,artwork:null,disabledArtwork:null,
    }});
    if(url.endsWith('settingsHistory=join'))return Response.json({versions:[{version:7,recorded_at:Date.now(),enabled:0,channel_id:channel.id}]});
    return Response.json({eventRules:[{id:'announcement-join',name:'Welcome',kind:'join',enabled:1,channel_id:channel.id,
      wait_for_screening:0,message:saved}],recentDeliveries:[],intakeEnabled:false,dispatchEnabled:false});
  });
  vi.stubGlobal('fetch',requests);
  const view=render(<AnnouncementsView guildId={guild} adapter={adapter} owner />);
  const message=()=>screen.getByRole('textbox',{name:/Message text/i});
  await waitFor(()=>expect(message()).toHaveValue('Published current'));
  expect(requests.mock.calls.some(([url])=>url.includes('settingsHistory'))).toBe(false);
  fireEvent.click(screen.getByRole('button',{name:'Version history'}));
  fireEvent.click(await screen.findByRole('button',{name:'Load version 7 into draft'}));
  await waitFor(()=>expect(message()).toHaveValue('Saved earlier'));
  expect(screen.getByText('Saved version loaded into this draft. Review and save to apply it.')).toBeVisible();
  expect(screen.getByRole('button',{name:'Save announcement'})).toBeEnabled();
  view.unmount();
  render(<AnnouncementsView guildId={guild} adapter={adapter} owner />);
  await waitFor(()=>expect(message()).toHaveValue('Published current'));
  expect(requests.mock.calls.every(([,init])=>(init?.method??'GET')==='GET')).toBe(true);
});
