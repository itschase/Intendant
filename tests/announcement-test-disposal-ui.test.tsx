// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest';
import {cleanup,fireEvent,render,screen,waitFor,within} from '@testing-library/react';
import {afterEach,expect,it,vi} from 'vitest';
import {AnnouncementsView} from '../src/components/AnnouncementsView';
import {FixturePreviewAdapter} from '../src/fixture/fixture-adapter';
import {defaultAnnouncementArtwork} from '../shared/announcement-artwork';
import {announcementTestArtworkMime,unpackAnnouncementTestArtwork} from '../shared/announcement-test-artwork';

afterEach(()=>{cleanup();vi.unstubAllGlobals();sessionStorage.clear();localStorage.clear();});
it('manages the test independently without changing the live announcement destination',async()=>{
  const guildId='100000000000000001',channelId='100000000000000002',messageId='100000000000000003';
  const adapter=new FixturePreviewAdapter('dual_operator','normal');
  Object.defineProperty(adapter,'mode',{value:'live'});
  const url='https://discord.com/channels/'+guildId+'/'+channelId+'/'+messageId;
  const testReceipt={token:'receipt-from-server',expiresAt:Date.now()+60_000};
  const actions:Record<string,unknown>[]=[];
  vi.stubGlobal('fetch',vi.fn(async (endpoint:string,request?:RequestInit)=>{
    if(request?.method==='POST'){
      const input=JSON.parse(String(request.body)) as Record<string,unknown>;
      actions.push(input);
      return Response.json(input.testAction==='delete'?{deleted:true}:{testReceipt,messageUrl:url});
    }
    if(endpoint.endsWith('resources=1'))return Response.json({
      guild:{id:guildId,name:'Test guild'},channelsStatus:'available',mediaAssets:[],
      availableChannels:[{id:channelId,name:'test-only',botCanSend:true,botCanEmbed:true,botCanAttach:true,type:0}],
    });
    return Response.json({eventRules:[],recentDeliveries:[],intakeEnabled:false,dispatchEnabled:false});
  }));
  render(<AnnouncementsView guildId={guildId} adapter={adapter} owner/>);
  const picker=await screen.findByRole('combobox',{name:'Test channel'});
  await waitFor(()=>expect(picker).toBeEnabled());
  fireEvent.keyDown(picker,{key:'ArrowDown'});
  fireEvent.keyDown(await screen.findByRole('option',{name:'#test-only'}),{key:'Enter'});
  fireEvent.click(screen.getByRole('button',{name:'Send test'}));
  expect(await screen.findByRole('link',{name:'Open test in Discord'})).toHaveAttribute('href',url);
  expect(screen.getByRole('button',{name:'Send test'})).toBeDisabled();
  fireEvent.click(screen.getByRole('button',{name:'Replace with latest draft'}));
  expect(await screen.findByText('New test sent. Previous test removed.')).toBeVisible();
  expect(screen.getByRole('combobox',{name:'Destination'})).toHaveTextContent('Choose a channel');
  fireEvent.click(screen.getByRole('button',{name:'Delete test'}));
  fireEvent.click(within(await screen.findByRole('alertdialog')).getByRole('button',{name:'Delete test'}));
  expect(await screen.findByText('Test deleted.')).toBeVisible();
  expect(actions.map(action=>[action.testAction,action.testReceipt])).toEqual([
    ['send',undefined],['replace','receipt-from-server'],['delete','receipt-from-server'],
  ]);
});

it('labels test channels that cannot attach a banner or render a Classic banner embed',async()=>{
  const guildId='100000000000000001';
  const adapter=new FixturePreviewAdapter('dual_operator','normal');
  Object.defineProperty(adapter,'mode',{value:'live'});
  const requests:RequestInit[]=[];
  vi.stubGlobal('fetch',vi.fn(async (endpoint:string,request?:RequestInit)=>{
    if(request?.method==='POST')requests.push(request);
    if(endpoint.endsWith('resources=1'))return Response.json({
      guild:{id:guildId,name:'Test guild'},channelsStatus:'available',mediaAssets:[],
      availableChannels:[
        {id:'100000000000000002',name:'no-files',botCanSend:true,botCanEmbed:true,botCanAttach:false,type:0},
        {id:'100000000000000003',name:'no-embeds',botCanSend:true,botCanEmbed:false,botCanAttach:true,type:0},
      ],
    });
    return Response.json({eventRules:[{id:'announcement-join',name:'Welcome',kind:'join',enabled:0,channel_id:'',
      artwork_json:JSON.stringify({...defaultAnnouncementArtwork,placement:'embed'})}],recentDeliveries:[],intakeEnabled:false,dispatchEnabled:false});
  }));
  render(<AnnouncementsView guildId={guildId} adapter={adapter} owner/>);
  const picker=await screen.findByRole('combobox',{name:'Test channel'});
  await waitFor(()=>expect(picker).toBeEnabled());
  fireEvent.keyDown(picker,{key:'ArrowDown'});
  expect(await screen.findByRole('option',{name:/no-files.*Needs Attach Files/})).toHaveAttribute('aria-disabled','true');
  expect(screen.getByRole('option',{name:/no-embeds.*Needs Embed Links/})).toHaveAttribute('aria-disabled','true');
  expect(screen.getByRole('button',{name:'Send test'})).toBeDisabled();
  expect(requests.every(request=>JSON.parse(String(request.body)).preview===true)).toBe(true);
});

it('submits a browser-rendered banner in a single test request with no render RPC or live setting write',async()=>{
  const guildId='100000000000000001',channelId='100000000000000002';
  const adapter=new FixturePreviewAdapter('dual_operator','normal');
  Object.defineProperty(adapter,'mode',{value:'live'});
  const renderRequests:unknown[]=[];
  const image=Uint8Array.from({length:32},(_,i)=>i);
  const artwork=new Blob([image],{type:'image/webp'});
  class BrowserRenderer extends EventTarget{
    postMessage(request:unknown){renderRequests.push(request);queueMicrotask(()=>this.dispatchEvent(new MessageEvent('message',{data:{blob:artwork,avatar:'none'}})));}
    terminate(){}
  }
  vi.stubGlobal('Worker',BrowserRenderer);
  vi.stubGlobal('IntersectionObserver',undefined);
  const sent:RequestInit[]=[];
  const testUrl='https://discord.com/channels/'+guildId+'/'+channelId+'/100000000000000003';
  vi.stubGlobal('fetch',vi.fn(async (endpoint:string,request?:RequestInit)=>{
    if(request?.method==='POST'){
      sent.push(request);
      return Response.json({testReceipt:{token:'test-only',expiresAt:Date.now()+60000},messageUrl:testUrl});
    }
    if(endpoint.endsWith('resources=1'))return Response.json({guild:{id:guildId,name:'Fixture'},channelsStatus:'available',mediaAssets:[],
      availableChannels:[{id:channelId,name:'test-only',botCanSend:true,botCanEmbed:true,botCanAttach:true,type:0}]});
    return Response.json({eventRules:[{id:'announcement-join',name:'Welcome',kind:'join',enabled:0,channel_id:'',
      artwork_json:JSON.stringify({...defaultAnnouncementArtwork,width:1400,height:400})}],recentDeliveries:[]});
  }));
  render(<AnnouncementsView guildId={guildId} adapter={adapter} owner/>);
  const picker=await screen.findByRole('combobox',{name:'Test channel'});
  await waitFor(()=>expect(picker).toBeEnabled());
  fireEvent.keyDown(picker,{key:'ArrowDown'});
  fireEvent.keyDown(await screen.findByRole('option',{name:'#test-only'}),{key:'Enter'});
  fireEvent.click(screen.getByRole('button',{name:'Send test'}));
  expect(await screen.findByRole('link',{name:'Open test in Discord'})).toHaveAttribute('href',testUrl);
  expect(renderRequests).toHaveLength(1);
  expect(sent).toHaveLength(1);
  expect(new Headers(sent[0].headers).get('Content-Type')).toBe(announcementTestArtworkMime);
  const payload=unpackAnnouncementTestArtwork(new Uint8Array(await (sent[0].body as Blob).arrayBuffer()))!;
  expect(JSON.parse(new TextDecoder().decode(payload.metadata))).toMatchObject({testSend:true,testChannelId:channelId,artwork:{width:1400,height:400}});
  expect(payload.artwork).toEqual(image);
  expect(screen.getByRole('combobox',{name:'Destination'})).toHaveTextContent('Choose a channel');
});

it('recovers a refused test with one read, without sending or losing the draft',async()=>{
  const guildId='100000000000000001',channelId='100000000000000002',messageId='100000000000000003';
  const adapter=new FixturePreviewAdapter('dual_operator','normal');
  Object.defineProperty(adapter,'mode',{value:'live'});
  let resourceReads=0, settingsReads=0, sends=0;
  let resolveRefresh:(value:Response)=>void=()=>{};
  const channel={id:channelId,name:'rehearsal',botCanSend:true,botCanEmbed:true,botCanAttach:true,type:0};
  const resources={guild:{id:guildId,name:'Test guild'},channelsStatus:'available',mediaAssets:[],availableChannels:[channel]};
  vi.stubGlobal('fetch',vi.fn(async (endpoint:string,request?:RequestInit)=>{
    if(request?.method==='POST'){
      sends++;
      return sends===1?Response.json({code:'TEST_DESTINATION_DENIED',error:'Intendant cannot send this test to that channel.'},{status:403}):
        Response.json({testReceipt:{token:'sent',expiresAt:Date.now()+60_000},messageUrl:'https://discord.com/channels/'+guildId+'/'+channelId+'/'+messageId});
    }
    if(endpoint.endsWith('resources=1')){
      resourceReads++;
      if(resourceReads===1)return Response.json(resources);
      return new Promise<Response>(resolve=>{resolveRefresh=resolve;});
    }
    settingsReads++;
    return Response.json({eventRules:[],recentDeliveries:[]});
  }));
  render(<AnnouncementsView guildId={guildId} adapter={adapter} owner/>);
  const picker=await screen.findByRole('combobox',{name:'Test channel'});
  await waitFor(()=>expect(picker).toBeEnabled());
  fireEvent.keyDown(picker,{key:'ArrowDown'});
  fireEvent.keyDown(await screen.findByRole('option',{name:'#rehearsal'}),{key:'Enter'});
  const draft=screen.getByRole('textbox',{name:/message text/i});
  fireEvent.change(draft,{target:{value:'My unsaved welcome'}});
  const send=screen.getByRole('button',{name:'Send test'});
  fireEvent.click(send);
  expect(await screen.findByRole('link',{name:'Check test channel permissions (new tab)'})).toHaveAttribute('href',
    '/app/servers/'+guildId+'/channel-directory?channel='+channelId);
  expect(send).toBeDisabled();
  const refresh=screen.getByRole('button',{name:'Refresh channels'});
  fireEvent.click(refresh);
  await waitFor(()=>expect(resourceReads).toBe(2));
  expect(refresh).toBeDisabled();
  expect(send).toBeDisabled();
  resolveRefresh(Response.json({...resources,channelsStatus:'unavailable',channelsNote:'Discord channels are temporarily unavailable.'}));
  expect(await screen.findByText('Discord channels are temporarily unavailable.',{selector:'[role="status"]'})).toBeVisible();
  expect(send).toBeDisabled();
  expect(picker).toHaveTextContent('rehearsal');
  fireEvent.click(refresh);
  await waitFor(()=>expect(resourceReads).toBe(3));
  resolveRefresh(Response.json(resources));
  expect(await screen.findByText('Channels refreshed.')).toBeVisible();
  expect(send).toBeEnabled();
  expect(draft).toHaveValue('My unsaved welcome');
  expect(screen.getByRole('combobox',{name:'Destination'})).toHaveTextContent('Choose a channel');
  expect(settingsReads).toBe(1);
  expect(sends).toBe(1);
  fireEvent.click(send);
  expect(await screen.findByRole('link',{name:'Open test in Discord'})).toBeVisible();
  expect(sends).toBe(2);
});
