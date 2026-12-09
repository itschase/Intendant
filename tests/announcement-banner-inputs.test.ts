import { expect, it } from 'vitest';
import { defaultAnnouncementArtwork } from '../shared/announcement-artwork';
import { photoDefaults } from '../shared/announcement-design';
import { loadBannerInputs } from '../worker/lib/announcement-inputs';

const png='iVBORw0KGgoAAAANSUhEUgAAAAEAAAABEAYAAABPhRjKAAAAEUlEQVR4nGP4/7+hgYHBwQEAFToDfyb2k6kAAAAASUVORK5CYII=';
const guild='100000000000011111', other='100000000000011112';
const design={...defaultAnnouncementArtwork,layout:'text-only' as const,
  backgroundImage:{...photoDefaults,assetId:'bg',overlayOpacity:0,overlayColor:'#000000'},
  layers:['left','center','right'].map(assetId=>({kind:'image' as const,assetId,x:0,y:0,width:20,height:20,color:'#000000',opacity:100})),
};

it('keeps confirmed image inputs when a concurrent preview evicts the shared cache, but does not reuse a removed image',async()=>{
  let waiting=false;
  let resume!:()=>void;
  const wait=new Promise<void>(resolve=>{resume=resolve;});
  let deleted=false;
  const db={prepare:(sql:string)=>({bind:(scope:string,...ids:string[])=>({
    all:async()=>{
      const metadataOnly=sql.startsWith('SELECT id FROM');
      if(scope===guild && metadataOnly && waiting)await wait;
      return {results:ids.filter(id=>scope!==guild||id!=='bg'||!deleted).map(id=>({id,name:id,data_base64:png,content_type:'image/png'}))};
    },
  })})} as unknown as D1Database;
  const load=(scope:string)=>loadBannerInputs(db,scope,design,guild,{},()=>{throw new Error('No avatar request expected.');});
  expect((await load(guild)).missing).toBe(false);
  waiting=true;
  const first=load(guild);
  expect((await load(other)).missing).toBe(false);
  resume();
  expect(Object.keys((await first).imageLayers).sort()).toEqual(['bg','center','left','right']);
  expect((await load(guild)).missing).toBe(false);
  deleted=true;
  const afterRemoval=await load(guild);
  expect(afterRemoval.missing).toBe(true);
  expect(afterRemoval.background).toBeNull();
});
