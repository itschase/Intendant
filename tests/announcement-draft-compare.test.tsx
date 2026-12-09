// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import { AnnouncementsView } from '../src/components/AnnouncementsView';
import { AnnouncementDraftCompare } from '../src/components/AnnouncementDraftCompare';
import { FixturePreviewAdapter } from '../src/fixture/fixture-adapter';
import { defaultAnnouncementArtwork } from '../shared/announcement-artwork';
import { defaultAnnouncementMessage } from '../shared/announcement-message';

const guildId='100000000000000001';
const storageKey='intendant:fixture:announcements:'+guildId;
const snapshot={enabled:false,channelId:'',dmEnabled:false,message:defaultAnnouncementMessage('join'),
  artwork:false,design:defaultAnnouncementArtwork};

afterEach(()=>{cleanup();localStorage.clear();sessionStorage.clear();vi.unstubAllGlobals();});

it('compares actual delivery, ordered message and banner values, not unrelated fields',()=>{
  const saved={...snapshot,channelId:'1',message:{...snapshot.message,draft:{...snapshot.message.draft,
    content:'Earlier text',linkButtons:[{id:'a',label:'Read this',url:'https://example.com'}]}}};
  const draft={...saved,enabled:true,channelId:'2',message:{...saved.message,draft:{...saved.message.draft,
    content:'Current text',linkButtons:[{id:'b',label:'Start here',url:'https://example.com'}]}},
    design:{...saved.design,width:1400}};
  const restore=vi.fn();
  render(<AnnouncementDraftCompare event="Welcome" saved={saved} draft={draft}
    channels={[{id:'1',name:'welcome'},{id:'2',name:'onboarding'}]} disabled={false} canRestore onRestore={restore}/>);
  fireEvent.click(screen.getByRole('button',{name:'Compare draft'}));
  const dialog=within(screen.getByRole('dialog',{name:'Compare Welcome announcement'}));
  for (const value of ['Automatic announcement','#welcome','#onboarding','Earlier text','Current text',
    'Read this','Start here','Width (px)','1400']) expect(dialog.getByText(value)).toBeInTheDocument();
  expect(dialog.queryByText('Direct message')).not.toBeInTheDocument();
  expect(dialog.queryByText('https://example.com')).not.toBeInTheDocument();
  fireEvent.click(dialog.getByRole('button',{name:'Keep editing'}));
  expect(restore).not.toHaveBeenCalled();
});

it('restores only the active event without saving or sending, and keeps another unsaved draft',async()=>{
  const base=defaultAnnouncementMessage('join');
  localStorage.setItem(storageKey,JSON.stringify({
    eventRules:[{id:'announcement-join',name:'Welcome',kind:'join',enabled:0,channel_id:'100000000000000010',
      wait_for_screening:0,message:{...base,draft:{...base.draft,content:'Saved Welcome'}}}],recentDeliveries:[],intakeEnabled:false,dispatchEnabled:false,
  }));
  const before=localStorage.getItem(storageKey);
  const fetchMock=vi.fn();
  vi.stubGlobal('fetch',fetchMock);
  render(<AnnouncementsView guildId={guildId} adapter={new FixturePreviewAdapter('dual_operator','normal')} owner />);
  const message=()=>screen.getByRole('textbox',{name:/Message text/i});
  const show=(name:string)=>fireEvent.mouseDown(screen.getByRole('tab',{name}),{button:0,ctrlKey:false});
  await waitFor(()=>expect(message()).toHaveValue('Saved Welcome'));
  show('Goodbye');
  fireEvent.change(message(),{target:{value:'Unsaved Goodbye'}});
  show('Welcome');
  fireEvent.change(message(),{target:{value:'Unsaved Welcome'}});
  fireEvent.click(screen.getByRole('button',{name:'Compare draft'}));
  const review=within(screen.getByRole('dialog'));
  expect(review.getByText('Saved Welcome')).toBeVisible();
  expect(review.getByText('Unsaved Welcome')).toBeVisible();
  fireEvent.click(review.getByRole('button',{name:'Restore last saved'}));
  expect(message()).toHaveValue('Saved Welcome');
  expect(screen.getByRole('button',{name:'Save announcement'})).toBeDisabled();
  expect(screen.getByText('Last saved settings restored to this draft.')).toBeVisible();
  show('Goodbye');
  expect(message()).toHaveValue('Unsaved Goodbye');
  expect(localStorage.getItem(storageKey)).toBe(before);
  expect(fetchMock).not.toHaveBeenCalled();
});
