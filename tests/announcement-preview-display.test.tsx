// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest';
import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import { backgroundEnlargement } from '../src/lib/banner-preview';
import { AnnouncementsView } from '../src/components/AnnouncementsView';
import { FixturePreviewAdapter } from '../src/fixture/fixture-adapter';
import { defaultAnnouncementArtwork } from '../shared/announcement-artwork';

it('reports source enlargement for the actual photo fit and zoom',()=>{
  expect(backgroundEnlargement(1400,400,700,700,{fit:'cover',zoom:100})).toBe(2);
  expect(backgroundEnlargement(1400,400,700,700,{fit:'contain',zoom:100})).toBeCloseTo(0.57);
  expect(backgroundEnlargement(1400,400,1400,400,{fit:'stretch',zoom:125})).toBe(1.25);
});

const guildId='100000000000000001';
const storageKey='intendant:fixture:announcements:'+guildId;
const workspace={
  eventRules:[{id:'announcement-join',name:'Welcome',kind:'join',enabled:0,channel_id:'',wait_for_screening:0,
    artwork_json:JSON.stringify({ ...defaultAnnouncementArtwork,width:400,height:220,canvasRadius:30,title:'Before edit' })}],
  recentDeliveries:[],intakeEnabled:false,dispatchEnabled:false,
};

afterEach(()=>{ cleanup(); vi.unstubAllGlobals(); localStorage.clear(); sessionStorage.clear(); });

it('fits without upscaling, then exposes an accessible horizontally scrollable 1:1 view of only the current exact render',async()=>{
  const adapter=new FixturePreviewAdapter('dual_operator','normal');
  Object.defineProperty(adapter,'mode',{value:'live'});
  class MockRenderUrl extends URL {
    static createObjectURL(){return 'blob:exact-preview';}
    static revokeObjectURL(){}
  }
  vi.stubGlobal('URL',MockRenderUrl);
  const finish:Array<(response:Response)=>void>=[];
  const fetcher=vi.fn(async(url:string, request?:RequestInit)=>{
    if(request?.method==='POST') {
      expect(JSON.parse(String(request.body))).toMatchObject({preview:true});
      return new Promise<Response>(resolve=>finish.push(resolve));
    }
    if(url.endsWith('resources=1'))return Response.json({guild:{id:guildId,name:'Test server'},availableChannels:[],mediaAssets:[],channelsStatus:'available'});
    return Response.json(workspace);
  });
  vi.stubGlobal('fetch',fetcher);
  render(<AnnouncementsView guildId={guildId} adapter={adapter} owner />);
  const renderExact=await screen.findByRole('button',{name:'Render exact'});
  const viewport=screen.getByRole('region',{name:'Banner image viewport'});
  const surface=viewport.firstElementChild as HTMLElement;
  expect(surface).toHaveStyle('width: min(100%, 400px)');
  expect(surface).toHaveClass('banner-transparency-grid');
  expect(screen.getByText('Editable canvas preview')).toBeInTheDocument();
  expect(screen.queryByRole('button',{name:'Actual pixels (1:1)'})).not.toBeInTheDocument();

  await within(viewport).findByText('Example Operator / Test server');
  fireEvent.click(renderExact);
  expect(await screen.findByText('Simulated layout while the exact preview renders.')).toBeInTheDocument();
  await act(async()=>finish[0](new Response(new Uint8Array([1,2,3]),{headers:{'Content-Type':'image/webp'}})));
  const image=await within(viewport).findByAltText('Rendered announcement banner');
  expect(screen.getByText('Exact Discord attachment preview')).toBeInTheDocument();
  expect(image).toHaveAttribute('width','400');
  expect(surface).toHaveStyle('width: min(100%, 400px)');
  expect(viewport).not.toHaveAttribute('tabindex');
  fireEvent.click(screen.getByRole('button',{name:'Actual pixels (1:1)'}));
  expect(surface).toHaveStyle({width:'400px'});
  expect(viewport).toHaveAttribute('tabindex','0');
  expect(screen.getByText(/one CSS pixel per image pixel/)).toBeInTheDocument();
  expect(screen.getByRole('link',{name:'Download preview'})).toHaveAttribute('download','join-banner.webp');
  expect(finish).toHaveLength(1);
  const phone=screen.getByRole('button',{name:'Phone width'});
  fireEvent.click(phone);
  expect(phone).toHaveAttribute('aria-pressed','true');
  expect(viewport).toHaveStyle('max-width: 320px');
  expect(surface).toHaveStyle('width: min(100%, 400px)');
  expect(finish).toHaveLength(1);
  fireEvent.click(phone);
  expect(viewport.style.maxWidth).toBe('');

  fireEvent.mouseDown(screen.getByRole('tab',{name:'Text'}),{button:0,ctrlKey:false});
  fireEvent.change(screen.getByRole('textbox',{name:'Title text'}),{target:{value:'Current draft'}});
  expect(within(viewport).getByText('Current draft')).toBeInTheDocument();
  expect(screen.getByText(/last exact preview is out of date/)).toBeInTheDocument();
  expect(within(viewport).queryByAltText('Rendered announcement banner')).not.toBeInTheDocument();
  expect(screen.queryByRole('button',{name:'Actual pixels (1:1)'})).not.toBeInTheDocument();
  expect(screen.queryByRole('link',{name:'Download preview'})).not.toBeInTheDocument();
  expect(finish).toHaveLength(1);
});

it('labels the fixture canvas as simulated and exposes no exact render or download control',async()=>{
  localStorage.setItem(storageKey,JSON.stringify(workspace));
  render(<AnnouncementsView guildId={guildId} adapter={new FixturePreviewAdapter('dual_operator','normal')} owner />);
  expect(await screen.findByText('Simulated layout. Exact output is unavailable in fixture mode.')).toBeInTheDocument();
  expect(screen.queryByRole('button',{name:'Render exact'})).not.toBeInTheDocument();
  expect(screen.queryByRole('link',{name:'Download preview'})).not.toBeInTheDocument();
});

it('moves Welcome independently from the primary name in the editable preview',async()=>{
  const row=workspace.eventRules[0];
  localStorage.setItem(storageKey,JSON.stringify({...workspace,eventRules:[{...row,artwork_json:JSON.stringify({
    ...JSON.parse(row.artwork_json), title:'Sample Member',subtitle:'WELCOME',
  })}]}));
  render(<AnnouncementsView guildId={guildId} adapter={new FixturePreviewAdapter('dual_operator','normal')} owner />);
  const viewport=await screen.findByRole('region',{name:'Banner image viewport'});
  fireEvent.mouseDown(screen.getByRole('tab',{name:'Text'}),{button:0,ctrlKey:false});
  const positioning=screen.getByText('Fine positioning');
  (positioning.parentElement as HTMLDetailsElement).open=true;
  const input=screen.getByRole('spinbutton',{name:'Subtitle horizontal offset (px)'});
  fireEvent.change(input,{target:{value:'24'}});
  expect((within(viewport).getByText('WELCOME') as HTMLElement).style.translate).toBe('6cqw 0cqw');
  expect((within(viewport).getByText('Sample Member') as HTMLElement).style.translate).toBe('0cqw 0cqw');
  fireEvent.click(screen.getByRole('button',{name:'Reset text position'}));
  expect((within(viewport).getByText('WELCOME') as HTMLElement).style.translate).toBe('0cqw 0cqw');
});
