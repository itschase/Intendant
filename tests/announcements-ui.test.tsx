// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeAll, expect, it } from 'vitest';
import { AnnouncementsView } from '../src/components/AnnouncementsView';
import { FixturePreviewAdapter } from '../src/fixture/fixture-adapter';
import { buildDashboardPath, parseDashboardUrl } from '../src/lib/routing';

beforeAll(()=>{Object.defineProperty(HTMLElement.prototype,'scrollIntoView',{configurable:true,value:()=>undefined});});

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
const destination=()=>screen.getByRole('combobox',{name:'Destination'});
const choose=async(label:string,option:string|RegExp)=>{const field=screen.getByRole('combobox',{name:label});field.focus();fireEvent.keyDown(field,{key:'ArrowDown'});fireEvent.keyDown(await screen.findByRole('option',{name:option}),{key:'Enter'});};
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
  expect(screen.getAllByRole('tab').slice(0,4).map(tab=>tab.getAttribute('aria-label'))).toEqual(['Welcome','Goodbye','Boost','Ban']);
  expect(screen.queryByRole('button',{name:/rule/i})).not.toBeInTheDocument();
  expect(screen.queryByRole('link',{name:/Embed Studio/i})).not.toBeInTheDocument();
  await waitFor(()=>expect(destination()).toBeEnabled());
  await choose('Destination','#'+channel.name);
  fireEvent.change(text(),{target:{value:'Hi {member.name} from Welcome'}});
  fireEvent.click(enabled('Welcome'));
  show('Goodbye');
  expect(text()).toHaveValue('{member.name} left **{server.name}**.');
  expect(enabled('Goodbye')).not.toBeChecked();
  await choose('Destination','#'+channel.name);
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
  expect(screen.getByRole('tab',{name:'Welcome'})).toHaveAccessibleDescription('Saved on');
  expect(screen.getByRole('tab',{name:'Goodbye'})).toHaveAccessibleDescription('Saved off');
  expect(screen.getByRole('tab',{name:'Ban'})).toHaveAccessibleDescription('Not set');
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
  await choose('Destination','#'+channel.name);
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

it('copies only the saved message into another event draft and protects unsaved text', async () => {
  const {channel,open,id}=await setup();
  open(); await tabs();
  expect(screen.getByText('Greet a member when they join the server.')).toBeInTheDocument();
  expect(screen.queryByText('Copy a saved message')).not.toBeInTheDocument();
  await waitFor(()=>expect(destination()).toBeEnabled());
  await choose('Destination','#'+channel.name);
  fireEvent.change(text(),{target:{value:'Saved {member.name}'}});
  fireEvent.click(enabled('Welcome'));
  fireEvent.click(save());
  await screen.findByText('Welcome saved. No message was sent.');
  const storageKey='intendant:fixture:announcements:'+id;
  const original=localStorage.getItem(storageKey);
  fireEvent.change(text(),{target:{value:'Unpublished Welcome change'}});

  show('Boost');
  expect(screen.getByText('Thank a member when they start boosting the server.')).toBeInTheDocument();
  await choose('Destination','#'+channel.name);
  fireEvent.click(banner());
  fireEvent.change(text(),{target:{value:'Existing Boost draft'}});
  fireEvent.click(screen.getByText('Copy a saved message'));
  await choose('Copy message from','Welcome');
  const copy=screen.getByRole('button',{name:'Copy to message draft'});
  fireEvent.click(copy);
  fireEvent.click(within(screen.getByRole('alertdialog')).getByRole('button',{name:'Keep editing'}));
  expect(text()).toHaveValue('Existing Boost draft');
  await waitFor(()=>expect(copy).toHaveFocus());
  fireEvent.click(copy);
  fireEvent.click(within(screen.getByRole('alertdialog')).getByRole('button',{name:'Replace message'}));
  expect(text()).toHaveValue('Saved {member.name}');
  await waitFor(()=>expect(screen.getByText('Message',{exact:true})).toHaveFocus());
  expect(destination()).toHaveTextContent(channel.name);
  expect(banner()).toBeChecked();
  expect(enabled('Boost')).not.toBeChecked();
  expect(localStorage.getItem(storageKey)).toBe(original);
  show('Welcome');
  expect(text()).toHaveValue('Unpublished Welcome change');
});

it('imports a saved Welcome design into Goodbye while keeping wording and settings unless explicitly selected',async()=>{
  const {channel,open,id}=await setup(); open(); await tabs();
  await waitFor(()=>expect(destination()).toBeEnabled());
  await choose('Destination','#'+channel.name);
  fireEvent.click(banner());
  show('Canvas');
  fireEvent.change(screen.getByRole('spinbutton',{name:'Banner corner radius (px)'}),{target:{value:'24'}});
  await choose('Canvas preset',/Square/);
  show('Text');
  fireEvent.change(screen.getByRole('textbox',{name:'Title text'}),{target:{value:'Welcome wording'}});
  fireEvent.click(save());
  expect(await screen.findByText('Welcome saved. No message was sent.')).toBeInTheDocument();
  fireEvent.click(banner());
  fireEvent.click(save());
  expect(await screen.findByText('Welcome saved. No message was sent.')).toBeInTheDocument();
  const savedState=localStorage.getItem('intendant:fixture:announcements:'+id);
  show('Goodbye');
  fireEvent.change(text(),{target:{value:'See you next time!'}});
  expect(banner()).not.toBeChecked();
  expect(screen.getByRole('region',{name:'Import banner design'})).toBeVisible();
  await choose('Saved banner','Welcome');
  expect(screen.getByRole('combobox',{name:'Import option'})).toHaveTextContent('Design only (keep wording)');
  fireEvent.click(screen.getByRole('button',{name:'Import into banner draft'}));
  expect(screen.getByText(/Welcome banner imported into this draft/)).toBeInTheDocument();
  expect(banner()).not.toBeChecked();
  expect(localStorage.getItem('intendant:fixture:announcements:'+id)).toBe(savedState);
  fireEvent.click(banner());
  show('Canvas');
  expect(screen.getByRole('combobox',{name:'Canvas preset'})).toHaveTextContent('560 x 560');
  expect(screen.getByRole('spinbutton',{name:'Banner corner radius (px)'})).toHaveValue(24);
  show('Text');
  expect(screen.getByRole('textbox',{name:'Title text'})).not.toHaveValue('Welcome wording');
  await choose('Saved banner','Welcome');
  await choose('Import option','Design and source wording');
  fireEvent.click(screen.getByRole('button',{name:'Import into banner draft'}));
  expect(screen.getByRole('textbox',{name:'Title text'})).toHaveValue('Welcome wording');
  fireEvent.click(screen.getByRole('button',{name:'Undo'}));
  expect(screen.getByRole('textbox',{name:'Title text'})).not.toHaveValue('Welcome wording');
  show('Canvas');
  expect(screen.queryByText('Image format')).not.toBeInTheDocument();
  expect(screen.getByText(/always rendered as lossless WebP/)).toBeInTheDocument();
  show('Photos');
  expect(screen.queryByRole('spinbutton',{name:'Banner corner radius (px)'})).not.toBeInTheDocument();
  show('Canvas');
  expect(destination()).toHaveTextContent('Choose a channel');
  expect(text()).toHaveValue('See you next time!');
  expect(enabled('Goodbye')).not.toBeChecked();
  fireEvent.click(screen.getByRole('button',{name:'Undo'}));
  expect(screen.getByRole('spinbutton',{name:'Banner corner radius (px)'})).not.toHaveValue(24);
  fireEvent.click(screen.getByRole('button',{name:'Discard changes'}));
  expect(banner()).not.toBeChecked();
});

it('uses English banner labels, smart insertion, a transparent accent, and an event line above the name',async()=>{
  const {channel,open,id}=await setup();open();await tabs();
  await waitFor(()=>expect(destination()).toBeEnabled());
  await choose('Destination','#'+channel.name);
  fireEvent.click(banner());
  await choose('Accent placement','Bottom edge');
  fireEvent.change(screen.getByRole('spinbutton',{name:'Accent opacity (%)'}),{target:{value:'0'}});
  show('Text');
  fireEvent.click(screen.getByRole('button',{name:'Event above name'}));
  const title=screen.getByRole<HTMLInputElement>('textbox',{name:'Title text'});
  fireEvent.change(title,{target:{value:'Meet'}});title.focus();title.setSelectionRange(4,4);fireEvent.select(title);
  await choose('Insert a variable into title text',/Display name/);
  expect(title).toHaveValue('Meet {member.name}');
  expect(screen.getByText('Meet Aster Lin')).toBeInTheDocument();
  expect(screen.getByRole('combobox',{name:'Line order'})).toHaveTextContent('Subtitle above title');
  await choose('Text alignment','Center');
  await choose('Vertical alignment','Top');
  fireEvent.click(save());
  await screen.findByText('Welcome saved. No message was sent.');
  const data=JSON.parse(localStorage.getItem('intendant:fixture:announcements:'+id)!);
  expect(JSON.parse(data.eventRules[0].artwork_json)).toMatchObject({accentOpacity:0,textOrder:'subtitle-first',
    verticalAlign:'top',textAlign:'center',title:'Meet {member.name}',subtitle:'{event.title}',titleStyle:{fontWeight:900}});
});

it('saves different title and subtitle colors without replacing the authored text',async()=>{
  const {channel,open,id}=await setup();open();await tabs();
  await waitFor(()=>expect(destination()).toBeEnabled());
  await choose('Destination','#'+channel.name);
  fireEvent.click(banner());
  show('Text');
  const title=screen.getByRole('textbox',{name:'Title text'});
  fireEvent.change(title,{target:{value:'Hello, {member.name}'}});
  fireEvent.click(screen.getByRole('button',{name:'Warm gold'}));
  expect(title).toHaveValue('Hello, {member.name}');
  const hex=screen.getByRole('textbox',{name:'Title color hex'});
  fireEvent.change(hex,{target:{value:'#45B7FF'}});
  fireEvent.blur(hex);
  expect(screen.getByRole('textbox',{name:'Subtitle color hex'})).toHaveValue('#FBBF60');
  expect(screen.getByText('Hello, Aster Lin')).toHaveStyle({color:'#45B7FF'});
  fireEvent.click(save());
  await screen.findByText('Welcome saved. No message was sent.');
  const data=JSON.parse(localStorage.getItem('intendant:fixture:announcements:'+id)!);
  expect(JSON.parse(data.eventRules[0].artwork_json)).toMatchObject({titleColor:'#45B7FF',subtitleColor:'#FBBF60',title:'Hello, {member.name}'});
});

it('offers optional DM delivery only for Welcome and Ban, defaults it off, and keeps banned UI copy absent', async () => {
  const { channel, open, id } = await setup();
  open();
  await tabs();
  await waitFor(() => expect(destination()).toBeEnabled());
  const welcomeDm = screen.getByRole('switch', { name: 'Welcome direct message' });
  expect(welcomeDm).not.toBeChecked();
  await choose('Destination', '#' + channel.name);
  fireEvent.click(welcomeDm);
  fireEvent.click(save());
  expect(await screen.findByText('Welcome saved. No message was sent.')).toBeInTheDocument();

  const saved = JSON.parse(localStorage.getItem('intendant:fixture:announcements:' + id)!);
  expect(saved.eventRules[0].dm_enabled).toBe(1);

  show('Goodbye');
  expect(screen.queryByRole('switch', { name: /direct message/i })).not.toBeInTheDocument();
  show('Boost');
  expect(screen.queryByRole('switch', { name: /direct message/i })).not.toBeInTheDocument();
  show('Ban');
  expect(screen.getByRole('switch', { name: 'Ban direct message' })).not.toBeChecked();

  expect(document.body.textContent ?? '').not.toMatch(/\bdispatcher\b|not confirmed|saving a preview does not send|ask the operator/i);
});


it('puts testing after delivery history and keeps test channels separate and unsaved',async()=>{
  const {channel,open,id}=await setup(); open(); await tabs();
  const delivery=screen.getByText('Delivery history',{exact:true});
  const testing=screen.getByText('Test announcement',{exact:true});
  expect(delivery.compareDocumentPosition(testing) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  await waitFor(()=>expect(screen.getByRole('combobox',{name:'Test channel'})).toBeEnabled());
  await choose('Test channel','#'+channel.name);
  expect(destination()).toHaveTextContent('Choose a channel');
  fireEvent.click(screen.getByRole('button',{name:'Send test'}));
  expect(await screen.findByText('Test preview only. Nothing was sent to Discord.')).toBeVisible();
  expect(localStorage.getItem('intendant:fixture:announcements:'+id)).toBeNull();
  for (const event of ['Goodbye','Boost','Ban']) {
    show(event);
    expect(screen.getByText(new RegExp('Send the current '+event+' draft'))).toBeInTheDocument();
    expect(screen.getByRole('button',{name:'Send test'})).toBeDisabled();
  }
  show('Welcome');
  expect(screen.getByRole('button',{name:'Send test'})).toBeEnabled();
});
