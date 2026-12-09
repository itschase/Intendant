// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest';
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';
import { defaultAnnouncementArtwork } from '../shared/announcement-artwork';
import { reuseAnnouncementAppearance } from '../shared/announcement-appearance';
import { defaultAnnouncementMessage } from '../shared/announcement-message';
import { AnnouncementsView } from '../src/components/AnnouncementsView';
import { FixturePreviewAdapter } from '../src/fixture/fixture-adapter';

const layer = (text:string,color:string,x:number) =>
  ({ kind:'text' as const, x, y:10, width:60, height:20, color,opacity:100, text });

describe('reusing announcement appearance',()=>{
  it('reuses styling without copying target text, fallback, or message placement',()=>{
    expect(reuseAnnouncementAppearance({
      ...defaultAnnouncementArtwork, width:1000,title:'Source',subtitle:'Do not copy',
      background:'#55cc99',placement:'above',sendWithoutArtworkOnFailure:true,
    },{
      ...defaultAnnouncementArtwork,title:'Keep this',subtitle:'',placement:'embed',
    })).toMatchObject({ design:{
      width:1000,background:'#55cc99',title:'Keep this',subtitle:'',placement:'embed',
    } });
    const next=reuseAnnouncementAppearance({...defaultAnnouncementArtwork,sendWithoutArtworkOnFailure:true},defaultAnnouncementArtwork);
    expect('design' in next && next.design.sendWithoutArtworkOnFailure).toBeUndefined();
  });

  it('maps existing custom text into corresponding source positions and refuses incompatible layouts',()=>{
    const source={...defaultAnnouncementArtwork,layers:[layer('Source one','#FFCC33',5),layer('Source two','#FF00AA',14)]};
    const target={...defaultAnnouncementArtwork,layers:[layer('Keep one','#FFFFFF',2),layer('Keep two','#FFFFFF',12)]};
    expect(reuseAnnouncementAppearance(source,target)).toMatchObject({design:{layers:[
      {text:'Keep one',color:'#FFCC33',x:5},{text:'Keep two',color:'#FF00AA',x:14},
    ]}});
    expect(reuseAnnouncementAppearance(source,{...target,layers:target.layers.slice(0,1)})).toHaveProperty('error');
    expect(reuseAnnouncementAppearance(source,defaultAnnouncementArtwork)).toHaveProperty('error');
    expect(target.layers[0]).toMatchObject({text:'Keep one',x:2});
  });
});

afterEach(()=>{cleanup();localStorage.clear();sessionStorage.clear();});

it('stages appearance on a selected event, not on the source or unselected drafts, without saving or posting',async()=>{
  const guildId='100000000000000001',channelId='100000000000000002';
  const message=defaultAnnouncementMessage('leave');
  message.draft.content='This goodbye is already written.';
  const makeRule=(kind:'join'|'leave',title:string,width:number)=>({
    id:'announcement-'+kind,name:kind==='join'?'Welcome':'Goodbye',kind,enabled:0,channel_id:channelId,
    wait_for_screening:0, message:kind==='leave'?message:undefined,
    artwork_json:JSON.stringify({...defaultAnnouncementArtwork,title,width}),
  });
  const key='intendant:fixture:announcements:'+guildId;
  const original=JSON.stringify({eventRules:[makeRule('join','Welcome as written',960),makeRule('leave','Goodbye as written',720)],
    recentDeliveries:[],intakeEnabled:false,dispatchEnabled:false});
  localStorage.setItem(key,original);
  render(<AnnouncementsView guildId={guildId} adapter={new FixturePreviewAdapter('dual_operator','normal')} owner />);
  const trigger=await screen.findByText('Apply this appearance to other announcements');
  const panel=trigger.closest('details')!;
  panel.open=true;
  fireEvent.click(within(panel).getByRole('checkbox',{name:'Goodbye'}));
  fireEvent.click(within(panel).getByRole('button',{name:'Apply to selected drafts'}));
  expect(within(panel).getByRole('status')).toHaveTextContent('Appearance applied to Goodbye.');
  expect(localStorage.getItem(key)).toBe(original);
  fireEvent.mouseDown(screen.getByRole('tab',{name:'Goodbye'}),{button:0,ctrlKey:false});
  expect(screen.getByRole('textbox',{name:'Message text'})).toHaveValue('This goodbye is already written.');
  expect(screen.getByRole('spinbutton',{name:'Width (px)'})).toHaveValue(960);
  fireEvent.mouseDown(screen.getByRole('tab',{name:'Text'}),{button:0,ctrlKey:false});
  expect(screen.getByRole('textbox',{name:'Title text'})).toHaveValue('Goodbye as written');
  expect(localStorage.getItem(key)).toBe(original);
});
