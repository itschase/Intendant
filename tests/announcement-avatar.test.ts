import { expect, it } from 'vitest';
import { decodeDiscordAvatar } from '../worker/lib/announcement-avatar-decode';
import { decodePreviewAvatarPng, loadDiscordBannerAvatar } from '../worker/lib/announcement-inputs';
import type { FetchLike } from '../worker/lib/discord-api';

const data=(base64:string)=>Uint8Array.from(atob(base64),char=>char.charCodeAt(0));
const adam7='iVBORw0KGgoAAAANSUhEUgAAAAMAAAADCAYAAAEhL4UpAAAAJUlEQVR4nBXHsQ0AAAyDMO5kzon5L1UXZICMfmjWZvjnCzPNajhpgxHR8uwzZQAAAABJRU5ErkJggg==';
const rgba16='iVBORw0KGgoAAAANSUhEUgAAAAEAAAABEAYAAABPhRjKAAAAEUlEQVR4nGP4/7+hgYHBwQEAFToDfyb2k6kAAAAASUVORK5CYII=';
const sampleWebp='UklGRh4AAABXRUJQVlA4TBEAAAAvA4AAAAfQwmJ0uv+BiOh/AAA=';
const user='500000000000000001', guild='100000000000000001', hash='a'.repeat(32);

it('paints common Adam7 and 16-bit PNG avatars with the right alpha',async()=>{
  const packed=await decodeDiscordAvatar(data(adam7));
  expect(packed).toMatchObject({width:3,height:3});
  expect(Array.from(packed!.rgba.slice((1*3+2)*4,(1*3+3)*4))).toEqual([180,90,100,0]);
  expect(Array.from(packed!.rgba.slice((2*3+1)*4,(2*3+2)*4))).toEqual([90,180,100,255]);
  const deep=await decodeDiscordAvatar(data(rgba16));
  expect(Array.from(deep!.rgba)).toEqual([255,128,0,64]);
});

it('loads a valid WebP when CDN negotiation returns those bytes at a PNG URL',async()=>{
  const fetcher:FetchLike=async()=>new Response(data(sampleWebp),{headers:{'Content-Type':'image/webp'}});
  const result=await loadDiscordBannerAvatar(user,{avatarHash:hash},guild,256,fetcher);
  expect(result.avatarMode).toBe('profile');
  expect(result.avatar).toMatchObject({width:4,height:3});
  expect(Array.from(result.avatar!.rgba.slice(0,4))).toEqual([24,133,211,255]);
});

it('recovers a JPEG response by asking Discord to transcode to its WebP rendition',async()=>{
  const seen:string[]=[];
  const fetcher:FetchLike=async(input)=>{
    const url=new URL(String(input));seen.push(url.pathname);
    // A JPEG signature/negotiation triggers a bounded retry at the documented WebP path.
    return url.pathname.endsWith('.webp')
      ? new Response(data(sampleWebp),{headers:{'Content-Type':'image/webp'}})
      : new Response(Uint8Array.of(0xff,0xd8,0xff,0xe0,0x00,0x10),{headers:{'Content-Type':'image/jpeg'}});
  };
  const result=await loadDiscordBannerAvatar(user,{avatarHash:hash},guild,256,fetcher);
  expect(seen).toEqual(['/avatars/'+user+'/'+hash+'.png','/avatars/'+user+'/'+hash+'.webp']);
  expect(result.avatarMode).toBe('profile');
});

it('bounds size and follows at most one checked Discord avatar redirect',async()=>{
  const untrusted:string[]=[];
  const fetcher:FetchLike=async(input)=>{
    const url=new URL(String(input));untrusted.push(url.hostname);
    return new Response(null,{status:302,headers:{Location:'https://elsewhere.invalid/unsupported.png'}});
  };
  const unavailable=await loadDiscordBannerAvatar(user,{avatarHash:hash},guild,256,fetcher);
  expect(unavailable).toEqual({avatar:null,avatarMode:'initials'});
  expect(untrusted.length).toBeLessThanOrEqual(6);
  expect(untrusted).not.toContain('elsewhere.invalid');
  const large=data(sampleWebp);
  large[21]=0xff;large[22]|=0x3f; // enlarge the declared WebP lossless frame before decoding
  expect(await decodeDiscordAvatar(large)).toBeNull();
});

it('validates raw preview PNG data and rejects an encoded WebP, data URL, or oversized payload',async()=>{
  const supplied=await decodePreviewAvatarPng(adam7);
  expect(supplied).toMatchObject({width:3,height:3});
  expect(await decodePreviewAvatarPng(sampleWebp)).toBeNull();
  expect(await decodePreviewAvatarPng('data:image/png;base64,'+adam7)).toBeNull();
  expect(await decodePreviewAvatarPng('A'.repeat(350_004))).toBeNull();
});
