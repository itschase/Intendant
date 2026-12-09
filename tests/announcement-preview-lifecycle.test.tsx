// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest';
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import { AnnouncementsView } from '../src/components/AnnouncementsView';
import { FixturePreviewAdapter } from '../src/fixture/fixture-adapter';
import { defaultAnnouncementArtwork, parseAnnouncementArtwork, resolveAnnouncementArtworkText } from '../shared/announcement-artwork';

const guildId='100000000000000001';
const sampleMember='Élise Álvarez';
const initialTitle='{member.name}\nBienvenue !';
const original={...defaultAnnouncementArtwork,layout:'text-only' as const,format:'png' as const,canvasRadius:24,
  width:560,height:560,title:initialTitle,subtitle:'Zürich · São Paulo',titleColor:'#F0D583',subtitleColor:'#8FD4E8'};
const changedTitle='Élan créatif\nBienvenue {member.name} !';
const showTab=(name:string)=>fireEvent.mouseDown(screen.getByRole('tab',{name}),{button:0,ctrlKey:false});
const button=(name:string)=>screen.getByRole('button',{name});
const download=()=>screen.queryByRole('link',{name:'Download preview'});

function mount(){
  const adapter=new FixturePreviewAdapter('dual_operator','normal');
  Object.defineProperty(adapter,'mode',{value:'live'});
  const fixtureSession=adapter.getSession.bind(adapter);
  vi.spyOn(adapter,'getSession').mockImplementation(async()=>{
    const session=await fixtureSession();
    return {...session,csrfToken:'fake-csrf',user:session.user?{...session.user,globalName:sampleMember,username:'elise',avatarHash:null}:null};
  });
  const blobs=new Map<string,Blob>(),revoke=vi.fn();
  class RenderURL extends URL {
    static createObjectURL(blob:Blob){const url='blob:exact-artwork-'+(blobs.size+1);blobs.set(url,blob);return url;}
    static revokeObjectURL= revoke;
  }
  vi.stubGlobal('URL',RenderURL);
  const renders:Array<{body:Record<string,unknown>;signal:AbortSignal|null|undefined;resolve:(reply:Response)=>void}>=[];
  vi.stubGlobal('fetch',vi.fn(async(url:string,request?:RequestInit)=>{
    if(request?.method==='POST'){
      const body=JSON.parse(String(request.body)) as Record<string,unknown>;
      if(body.preview!==true)throw new Error('Test must not save or send Discord messages.');
      return new Promise<Response>(resolve=>{renders.push({body,signal:request.signal,resolve});});
    }
    if(url.endsWith('resources=1'))return Response.json({guild:{id:guildId,name:'Studio de Zürich'},availableChannels:[],mediaAssets:[],channelsStatus:'available',channelsNote:''});
    return Response.json({eventRules:[{id:'announcement-join',kind:'join',name:'Welcome',enabled:0,channel_id:'',wait_for_screening:0,
      artwork_json:JSON.stringify(original)}],recentDeliveries:[],intakeEnabled:false,dispatchEnabled:false});
  }));
  render(<AnnouncementsView adapter={adapter} guildId={guildId} owner/>);
  return {renders,blobs,revoke,async finish(index:number){
    const artwork=parseAnnouncementArtwork(renders[index].body.artwork)!;
    const variables={member:sampleMember,server:'Studio de Zürich',rule:'Welcome',values:{'member.name':sampleMember}};
    // Running the real renderer in the Node test gives us genuine lossless WebP bytes.
    // Keep Worker-only declarations out of this UI test's browser TS project.
    const {renderAnnouncementArtwork}=await import('../worker/lib/announcement-artwork' as string);
    const raster=await renderAnnouncementArtwork(artwork,{...resolveAnnouncementArtworkText(artwork,variables),variables}) as
      {bytes:Uint8Array;contentType:string};
    const bytes=Uint8Array.from(raster.bytes);
    await act(async()=>renders[index].resolve(new Response(bytes,{headers:{'Content-Type':raster.contentType,'X-Intendant-Preview-Avatar':'none'}})));
    return Array.from(bytes);
  }};
}

afterEach(()=>{cleanup();vi.restoreAllMocks();vi.unstubAllGlobals();sessionStorage.clear();});

it('renders the accented multiline draft, honors independent colors, and downloads only current exact 1:1 bytes',async()=>{
  const fixture=mount();
  const exact=await screen.findByRole('button',{name:'Render exact'});
  const editable=await screen.findByText((_,element)=>element?.tagName==='P'&&element.textContent===sampleMember+'\nBienvenue !');
  expect(editable.style.color).toBe('rgb(240, 213, 131)');
  expect(screen.getByText('Zürich · São Paulo').style.color).toBe('rgb(143, 212, 232)');
  fireEvent.click(exact);
  await waitFor(()=>expect(fixture.renders).toHaveLength(1));
  expect(fixture.renders[0].body).toMatchObject({preview:true,kind:'join',artwork:{width:560,height:560,title:initialTitle,titleColor:'#F0D583',subtitleColor:'#8FD4E8'}});
  const oldBytes=await fixture.finish(0);
  const first=await screen.findByAltText('Rendered announcement banner');
  const oldUrl=first.getAttribute('src')!;
  expect(download()).toHaveAttribute('href',oldUrl);
  expect(String.fromCharCode(...oldBytes.slice(8,16))).toBe('WEBPVP8L');
  expect(download()).toHaveAttribute('download','join-banner.webp');
  expect(first.parentElement).toHaveClass('banner-transparency-grid');
  expect(Array.from(new Uint8Array(await fixture.blobs.get(oldUrl)!.arrayBuffer()))).toEqual(oldBytes);
  fireEvent.click(button('Actual pixels (1:1)'));
  expect(first.parentElement).toHaveStyle({width:'560px'});
  expect(first).toHaveAttribute('width','560');
  expect(first).toHaveAttribute('height','560');
  showTab('Text');
  const title=screen.getByRole('textbox',{name:'Title text'});
  expect(title).toHaveValue(initialTitle);
  fireEvent.change(title,{target:{value:changedTitle}});
  expect(title).toHaveValue(changedTitle);
  fireEvent.click(button('Warm gold'));
  expect(download()).not.toBeInTheDocument();
  fireEvent.click(button('Render exact'));
  await waitFor(()=>expect(fixture.renders).toHaveLength(2));
  expect(fixture.renders[1].body).toMatchObject({artwork:{title:changedTitle,titleColor:'#FFF5DB',subtitleColor:'#FBBF60'}});
  const currentBytes=await fixture.finish(1);
  await waitFor(()=>expect(download()).toHaveAttribute('href','blob:exact-artwork-2'));
  expect(download()).toHaveAttribute('href',screen.getByAltText('Rendered announcement banner').getAttribute('src'));
  expect(currentBytes).not.toEqual(oldBytes);
  expect(Array.from(new Uint8Array(await fixture.blobs.get('blob:exact-artwork-2')!.arrayBuffer()))).toEqual(currentBytes);
  expect(fixture.revoke).toHaveBeenCalledWith(oldUrl);
});

it('retains the draft and offers a retry when the exact render fails',async()=>{
  const fixture=mount();
  fireEvent.click(await screen.findByRole('button',{name:'Render exact'}));
  await waitFor(()=>expect(fixture.renders).toHaveLength(1));
  await act(async()=>fixture.renders[0].resolve(new Response('Worker unavailable',{status:503})));
  expect(await screen.findByText(/exact preview \(HTTP 503\)/)).toHaveTextContent('Your draft is still available.');
  expect(download()).not.toBeInTheDocument();
  fireEvent.click(button('Retry exact preview'));
  await waitFor(()=>expect(fixture.renders).toHaveLength(2));
  expect(fixture.renders[1].body).toEqual(fixture.renders[0].body);
  await fixture.finish(1);
  expect(await screen.findByRole('link',{name:'Download preview'})).toBeInTheDocument();
});

it('cannot make an out-of-order render downloadable after the draft changes or the event switches',async()=>{
  const fixture=mount();
  fireEvent.click(await screen.findByRole('button',{name:'Render exact'}));
  await waitFor(()=>expect(fixture.renders).toHaveLength(1));
  showTab('Text');
  fireEvent.click(button('Ice blue'));
  await waitFor(()=>expect(fixture.renders[0].signal?.aborted).toBe(true));
  expect(download()).not.toBeInTheDocument();
  await fixture.finish(0);
  expect(fixture.blobs.size).toBe(0);
  expect(download()).not.toBeInTheDocument();
  fireEvent.click(button('Render exact'));
  await waitFor(()=>expect(fixture.renders).toHaveLength(2));
  showTab('Goodbye');
  await fixture.finish(1);
  expect(fixture.renders[1].signal?.aborted).toBe(true);
  expect(screen.queryByAltText('Rendered announcement banner')).not.toBeInTheDocument();
  expect(download()).not.toBeInTheDocument();
});

it('downloads the full-width browser render without calling the unavailable preview API',async()=>{
  const posted: Array<{ design: {width:number;height:number}; variables:{member:string} }>=[];
  const image=new Blob([Uint8Array.of(82,73,70,70,0,0,0,0,87,69,66,80,86,80,56,76)],{type:'image/webp'});
  class LocalRenderer extends EventTarget {
    postMessage(request: (typeof posted)[number]){
      posted.push(request);
      queueMicrotask(()=>this.dispatchEvent(new MessageEvent('message',{data:{blob:image,avatar:'none'}})));
    }
    terminate(){}
  }
  vi.stubGlobal('Worker',LocalRenderer);
  const fixture=mount();
  fireEvent.click(await screen.findByRole('button',{name:'Render exact'}));
  expect(await screen.findByRole('link',{name:'Download preview'})).toHaveAttribute('href','blob:exact-artwork-1');
  expect(posted).toHaveLength(1);
  expect(posted[0]).toMatchObject({design:{width:560,height:560},variables:{member:sampleMember}});
  expect(fixture.renders).toHaveLength(0);
  expect(fixture.blobs.get('blob:exact-artwork-1')).toBe(image);
});
