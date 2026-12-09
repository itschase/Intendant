// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest';
import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, beforeAll, expect, it, vi } from 'vitest';
import { AnnouncementsView } from '../src/components/AnnouncementsView';
import { FixturePreviewAdapter } from '../src/fixture/fixture-adapter';
import { defaultAnnouncementArtwork } from '../shared/announcement-artwork';

beforeAll(()=>{Object.defineProperty(HTMLElement.prototype,'scrollIntoView',{configurable:true,value:()=>undefined});});
afterEach(()=>{cleanup();vi.unstubAllGlobals();});

it('updates the banner mock immediately and includes only a selected case in its exact render',async()=>{
  const guildId='100000000000000001';
  const adapter=new FixturePreviewAdapter('dual_operator','normal');
  Object.defineProperty(adapter,'mode',{value:'live'});
  class MockRenderUrl extends URL {
    static createObjectURL(){return 'blob:scenario-preview';}
    static revokeObjectURL(){}
  }
  vi.stubGlobal('URL',MockRenderUrl);
  const requests:Record<string,unknown>[]=[];
  vi.stubGlobal('fetch',vi.fn(async(url:string,request?:RequestInit)=>{
    if(request?.method==='POST'){
      requests.push(JSON.parse(String(request.body)));
      return new Response(new Uint8Array([1,2,3]),{headers:{'Content-Type':'image/webp','X-Intendant-Preview-Avatar':'initials'}});
    }
    if(url.endsWith('resources=1'))return Response.json({guild:{id:guildId,name:'Fixture'},availableChannels:[],mediaAssets:[],channelsStatus:'available'});
    return Response.json({eventRules:[{id:'announcement-join',name:'Welcome',kind:'join',enabled:0,channel_id:'',wait_for_screening:0,
      artwork_json:JSON.stringify({...defaultAnnouncementArtwork,title:'{member.name}',subtitle:'{server.members}'})}],recentDeliveries:[],intakeEnabled:false,dispatchEnabled:false});
  }));
  render(<AnnouncementsView guildId={guildId} adapter={adapter} owner/>);
  const viewport=within(await screen.findByRole('region',{name:'Banner image viewport'}));
  const choose=async(name:string)=>{
    const field=screen.getByRole('combobox',{name:'Banner preview sample'});
    field.focus();
    fireEvent.keyDown(field,{key:'ArrowDown'});
    fireEvent.keyDown(await screen.findByRole('option',{name}),{key:'Enter'});
  };
  await choose('Long nickname');
  expect(viewport.getByText(/unreasonably long display name/i)).toBeVisible();
  await choose('Large member count');
  expect(viewport.getByText('999999')).toBeVisible();
  expect(requests).toHaveLength(0);
  await choose('Missing avatar');
  await act(async()=>fireEvent.click(screen.getByRole('button',{name:'Render exact'})));
  await viewport.findByAltText('Rendered announcement banner');
  expect(requests).toHaveLength(1);
  expect(requests[0]).toMatchObject({preview:true,previewCase:'missing-avatar'});
  expect(requests[0]).not.toHaveProperty('previewAvatarPng');
  expect(screen.queryByText(/Discord did not return a usable profile image/)).not.toBeInTheDocument();
});
