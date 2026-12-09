// @vitest-environment node
import { expect, it, vi } from 'vitest';
import { defaultAnnouncementArtwork } from '../shared/announcement-artwork';
import { photoDefaults } from '../shared/announcement-design';
import { handleAnnouncements } from '../worker/routes/announcements';
import type { Env } from '../worker/types';

const guild='100000000000000001', owner='200000000000000001';
vi.mock('../worker/routes/auth',()=>({resolveAuthenticatedSession:async()=>({session:{user_id:owner,username:'example',global_name:'Example operator'}})}));
vi.mock('../worker/routes/guilds',()=>({authorizeGuildLive:async()=>({ok:true,guild:{id:guild,owner:true,name:'Fixture server'}})}));
vi.mock('../worker/lib/http',async original=>({...await original<typeof import('../worker/lib/http')>(),verifySameOrigin:()=>true,verifyCsrfHeader:async()=>true}));

const prepare=vi.fn();
const env={DB:{prepare}} as unknown as Env;
function request(body:Record<string,unknown>) {
  return new Request('https://intendant.test/api/guilds/'+guild+'/announcements',{method:'POST',body:JSON.stringify(body)});
}
const textArt={...defaultAnnouncementArtwork,width:400,height:220,layout:'text-only',title:'{member.name}',subtitle:'{server.members} in {server.name}'};

it('renders all visual cases as exact WebP; nickname and count produce different pixels',async()=>{
  const fetcher=vi.fn();
  const render=async(previewCase?:string)=>{
    const response=await handleAnnouncements(request({preview:true,artwork:textArt,previewCase}),env,guild,fetcher);
    expect(response.status).toBe(200);
    expect(response.headers.get('Content-Type')).toBe('image/webp');
    expect(response.headers.get('Cache-Control')).toBe('no-store');
    return new Uint8Array(await response.arrayBuffer());
  };
  const standard=await render();
  expect(await render('long-nickname')).not.toEqual(standard);
  expect(await render('large-count')).not.toEqual(standard);
  const missing=await handleAnnouncements(request({preview:true,artwork:{...textArt,layout:'left',avatar:photoDefaults},previewCase:'missing-avatar'}),env,guild,fetcher);
  expect(missing.status).toBe(200);
  expect(missing.headers.get('X-Intendant-Preview-Avatar')).toBe('initials');
  expect(fetcher).not.toHaveBeenCalled();
  expect(prepare).not.toHaveBeenCalled();
});

it('rejects unrecognized samples and any sample on a save or test send',async()=>{
  const fetcher=vi.fn();
  for(const body of [{preview:true,previewCase:'custom'}, {preview:true,previewCase:'__proto__'},
    {testSend:true,previewCase:'long-nickname'}, {enabled:true,previewCase:'large-count'}]) {
    const response=await handleAnnouncements(request(body),env,guild,fetcher);
    expect(response.status).toBe(400);
    expect(await response.json()).toMatchObject({code:'INVALID_PREVIEW_CASE'});
  }
  const supplied=await handleAnnouncements(request({preview:true,previewCase:'missing-avatar',previewAvatarPng:'ignored'}),env,guild,fetcher);
  expect(await supplied.json()).toMatchObject({code:'INVALID_PREVIEW_AVATAR'});
  expect(fetcher).not.toHaveBeenCalled();
  expect(prepare).not.toHaveBeenCalled();
});
