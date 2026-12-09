// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest';
import { cleanup,fireEvent,render,screen } from '@testing-library/react';
import { afterEach,beforeEach,expect,it,vi } from 'vitest';
import { AnnouncementsView } from '../src/components/AnnouncementsView';
import { FixturePreviewAdapter } from '../src/fixture/fixture-adapter';
import { bannerBrowserAvatarPng } from '../src/lib/banner-browser-avatar';
import { renderExactBanner } from '../src/lib/banner-exact-render';

vi.mock('../src/lib/banner-exact-render',()=>({renderExactBanner:vi.fn()}));
beforeEach(()=>{vi.mocked(renderExactBanner).mockReset().mockReturnValue(undefined);});

vi.mock('../src/lib/banner-browser-avatar',()=>({bannerBrowserAvatarPng:vi.fn()}));
afterEach(()=>{cleanup();vi.unstubAllGlobals();vi.restoreAllMocks();sessionStorage.clear();});

function mount(useBrowser:boolean){
  const avatar='a'.repeat(32), user='900000000000000001';
  const adapter=new FixturePreviewAdapter('dual_operator','normal');
  Object.defineProperty(adapter,'mode',{value:'live'});
  const priorSession=adapter.getSession.bind(adapter);
  vi.spyOn(adapter,'getSession').mockImplementation(async()=>{const result=await priorSession();return {...result,csrfToken:'fixture',
    user:result.user?{...result.user,id:user,avatarHash:avatar}:result.user};});
  const renders:Record<string,unknown>[]=[];
  class PreviewURL extends URL { static createObjectURL(){return 'blob:test-banner';} static revokeObjectURL(){} }
  vi.stubGlobal('URL',PreviewURL);
  vi.mocked(bannerBrowserAvatarPng).mockResolvedValue(useBrowser?'cG5n':undefined);
  const fetcher=vi.fn(async (path:string,init?:RequestInit)=>{
    if(init?.method==='POST'){
      const input=JSON.parse(String(init.body));
      renders.push(input);
      return new Response(new Uint8Array([1,2,3]),{headers:{'Content-Type':'image/webp','X-Intendant-Preview-Avatar':input.previewAvatarPng?'browser':'initials'}});
    }
    if(path.endsWith('resources=1'))return Response.json({guild:{id:'100000000000000001',name:'Test'},availableChannels:[],mediaAssets:[],channelsStatus:'available',channelsNote:''});
    return Response.json({eventRules:[],recentDeliveries:[],intakeEnabled:false,dispatchEnabled:false});
  });
  vi.stubGlobal('fetch',fetcher);
  render(<AnnouncementsView adapter={adapter} guildId="100000000000000001" owner/>);
  return renders;
}
it('reuses the viewer photo in exact preview only when the Worker had to use initials',async()=>{
  const renders=mount(true);
  fireEvent.click(await screen.findByRole('switch',{name:'Attach a generated banner'}));
  fireEvent.click(screen.getByRole('button',{name:'Render exact'}));
  const image=await screen.findByAltText('Rendered announcement banner');
  expect(image).toBeInTheDocument();
  expect(screen.getByRole('link',{name:'Download preview'})).toHaveAttribute('href',image.getAttribute('src'));
  expect(renders).toHaveLength(2);
  expect(renders[0]).not.toHaveProperty('previewAvatarPng');
  expect(renders[1]).toMatchObject({preview:true,previewAvatarPng:'cG5n'});
  expect(screen.queryByText(/this render uses initials/i)).not.toBeInTheDocument();
});
it('shows a downloadable render with an honest fallback notice when both photo routes fail',async()=>{
  const renders=mount(false);
  fireEvent.click(await screen.findByRole('switch',{name:'Attach a generated banner'}));
  fireEvent.click(screen.getByRole('button',{name:'Render exact'}));
  expect(await screen.findByText(/this render uses initials/i)).toBeInTheDocument();
  expect(screen.getByRole('link',{name:'Download preview'})).toHaveAttribute('href','blob:test-banner');
  expect(renders).toHaveLength(1);
});

it('automatically displays the exact downloadable bytes once the banner is visible',async()=>{
  class VisibleObserver {
    callback:(entries:{isIntersecting:boolean}[])=>void;
    constructor(callback:VisibleObserver['callback']){this.callback=callback;}
    observe(){this.callback([{isIntersecting:true}]);}
    disconnect(){}
  }
  vi.stubGlobal('IntersectionObserver',VisibleObserver);
  vi.mocked(renderExactBanner).mockResolvedValue({blob:new Blob([Uint8Array.of(1,2,3)],{type:'image/webp'}),avatar:'initials'});
  const renders=mount(false);
  fireEvent.click(await screen.findByRole('switch',{name:'Attach a generated banner'}));
  const rendered=await screen.findByAltText('Rendered announcement banner',{}, {timeout:2800});
  expect(screen.getByRole('link',{name:'Download preview'})).toHaveAttribute('href',rendered.getAttribute('src'));
  expect(renderExactBanner).toHaveBeenCalledOnce();
  expect(renders).toHaveLength(0);
});

it('inspects the exact raster at its original dimensions without adding a rounded clip',async()=>{
  const renders=mount(false);
  fireEvent.click(await screen.findByRole('switch',{name:'Attach a generated banner'}));
  fireEvent.click(screen.getByRole('button',{name:'Render exact'}));
  const image=await screen.findByAltText('Rendered announcement banner');
  const button=screen.getByRole('button',{name:'Actual pixels (1:1)'});
  expect(button).toHaveAttribute('aria-pressed','false');
  expect(image).not.toHaveClass('rounded-md');
  expect(image.parentElement?.parentElement).not.toHaveClass('rounded-md');
  const {width,height}=renders[0].artwork as {width:number;height:number};
  expect(image).toHaveAttribute('width',String(width));
  expect(image).toHaveAttribute('height',String(height));
  fireEvent.click(button);
  expect(button).toHaveAttribute('aria-pressed','true');
  expect(image.parentElement).toHaveStyle({width:width+'px'});
  fireEvent.click(screen.getByRole('button',{name:'Fit'}));
  expect(image.parentElement).toHaveStyle({width:'min(100%, '+width+'px)'});
  expect(screen.getByRole('link',{name:'Download preview'})).toHaveAttribute('href',image.getAttribute('src'));
  expect(renders).toHaveLength(1);
});
