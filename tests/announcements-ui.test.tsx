// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, expect, it } from 'vitest';
import { AnnouncementsView } from '../src/components/AnnouncementsView';
import { FixturePreviewAdapter } from '../src/fixture/fixture-adapter';
import { buildDashboardPath, parseDashboardUrl } from '../src/lib/routing';

const guildId = '100000000000000001';
afterEach(() => { cleanup(); localStorage.clear(); sessionStorage.clear(); });

async function setup() {
  const adapter=new FixturePreviewAdapter('dual_operator','normal');
  const id=(await adapter.listGuilds())[0].id;
  const ws=await adapter.getEmbedsWorkspace(id);
  const channel=ws.availableChannels.find(c=>!c.isThread&&c.botCanSend&&c.botCanAttach&&c.botCanEmbed)!;
  expect(channel).toBeDefined();
  const open=()=>render(<AnnouncementsView guildId={id} adapter={adapter} owner />);
  return {id,channel,open};
}
const show=(name:string)=>fireEvent.mouseDown(screen.getByRole('tab',{name}),{button:0,ctrlKey:false});
const tabs=()=>screen.findByRole('tablist',{name:'Announcement types'});
const text=()=>screen.getByRole('textbox',{name:/Message text/i});
const destination=()=>screen.getByLabelText('Destination');
const save=()=>screen.getByRole('button',{name:'Save announcement'});
const banner=()=>screen.getByRole('switch',{name:'Attach a generated banner'});
const enabled=(name:string)=>screen.getByRole('switch',{name:name+' announcement'});

it('routes a server announcements workspace directly and keeps settings owner-only', () => {
  const path=buildDashboardPath({guildId,tab:'announcements'});
  expect(parseDashboardUrl(path).tab).toBe('announcements');
  render(<AnnouncementsView guildId={guildId} adapter={new FixturePreviewAdapter('dual_operator','normal')} owner={false}/>);
  expect(screen.getByText('Only the server owner can manage announcements.')).toBeInTheDocument();
  expect(screen.queryByRole('tablist')).not.toBeInTheDocument();
});

it('keeps exactly four event tabs, an inline builder, and independent drafts and saved toggles',async()=>{
  const {channel,open,id}=await setup();
  const app=open();
  await tabs();
  expect(screen.getAllByRole('tab').slice(0,4).map(tab=>tab.textContent?.trim())).toEqual(['Welcome','Goodbye','Boost','Ban']);
  expect(screen.queryByRole('button',{name:/rule/i})).not.toBeInTheDocument();
  expect(screen.queryByRole('link',{name:/Embed Studio/i})).not.toBeInTheDocument();
  await waitFor(()=>expect(destination()).toBeEnabled());
  fireEvent.change(destination(),{target:{value:channel.id}});
  fireEvent.change(text(),{target:{value:'Hi {member.name} from Welcome'}});
  fireEvent.click(enabled('Welcome'));
  show('Goodbye');
  expect(text()).toHaveValue('{member.name} left **{server.name}**.');
  expect(enabled('Goodbye')).not.toBeChecked();
  fireEvent.change(destination(),{target:{value:channel.id}});
  fireEvent.change(text(),{target:{value:'Bye {member.name} from Goodbye'}});
  fireEvent.click(save());
  expect(await screen.findByText('Goodbye saved. No message was sent.')).toBeInTheDocument();
  show('Welcome');
  expect(text()).toHaveValue('Hi {member.name} from Welcome');
  expect(enabled('Welcome')).toBeChecked();
  fireEvent.click(save());
  expect(await screen.findByText('Welcome saved. No message was sent.')).toBeInTheDocument();
  const state=JSON.parse(localStorage.getItem('intendant:fixture:announcements:'+id)!);
  expect(state.eventRules.map((row:{id:string;enabled:number})=>[row.id,row.enabled])).toEqual([['announcement-join',1],['announcement-leave',0]]);
  expect(state.recentDeliveries).toEqual([]);
  app.unmount(); open(); await tabs();
  expect(text()).toHaveValue('Hi {member.name} from Welcome');
  expect(enabled('Welcome')).toBeChecked();
  show('Goodbye');
  expect(text()).toHaveValue('Bye {member.name} from Goodbye');
  expect(enabled('Goodbye')).not.toBeChecked();
});

it('stores an inline Classic embed and reopens it without a manual template',async()=>{
  const {open,channel}=await setup();
  const first=open(); await tabs();
  await waitFor(()=>expect(destination()).toBeEnabled());
  fireEvent.change(destination(),{target:{value:channel.id}});
  show('Classic embed');
  fireEvent.click(screen.getByRole('button',{name:'Add embed'}));
  fireEvent.change(screen.getByLabelText('Embed title'),{target:{value:'Hello {member.name}'}});
  fireEvent.change(screen.getByRole('textbox',{name:/Embed description/i}),{target:{value:'Welcome to {server.name}.'}});
  expect(screen.queryByLabelText('Published message revision')).not.toBeInTheDocument();
  fireEvent.click(save());
  expect(await screen.findByText('Welcome saved. No message was sent.')).toBeInTheDocument();
  first.unmount(); open(); await tabs();
  expect(screen.getByRole('tab',{name:'Classic embed'})).toHaveAttribute('aria-selected','true');
  expect(screen.getByLabelText('Embed title')).toHaveValue('Hello {member.name}');
});

it('copies artwork without overwriting the destination, message, or enable state',async()=>{
  const {channel,open}=await setup(); open(); await tabs();
  await waitFor(()=>expect(destination()).toBeEnabled());
  fireEvent.change(destination(),{target:{value:channel.id}});
  fireEvent.click(banner());
  fireEvent.change(screen.getByLabelText('Banner corner radius (px)'),{target:{value:'24'}});
  fireEvent.change(screen.getByLabelText('Canvas preset'),{target:{value:'560x560'}});
  fireEvent.click(save());
  expect(await screen.findByText('Welcome saved. No message was sent.')).toBeInTheDocument();
  fireEvent.click(banner());
  fireEvent.click(save());
  expect(await screen.findByText('Welcome saved. No message was sent.')).toBeInTheDocument();
  show('Boost');
  fireEvent.change(text(),{target:{value:'Thanks for your support!'}});
  fireEvent.click(banner());
  fireEvent.change(screen.getByLabelText('Reuse a saved design'),{target:{value:'join'}});
  expect(screen.getByLabelText('Banner corner radius (px)')).toHaveValue(24);
  expect(screen.getByLabelText('Canvas preset')).toHaveValue('560x560');
  expect(destination()).toHaveValue('');
  expect(text()).toHaveValue('Thanks for your support!');
  expect(enabled('Boost')).not.toBeChecked();
  fireEvent.click(screen.getByRole('button',{name:'Undo'}));
  expect(screen.getByLabelText('Banner corner radius (px)')).not.toHaveValue(24);
  fireEvent.click(screen.getByRole('button',{name:'Discard changes'}));
  expect(banner()).not.toBeChecked();
});
