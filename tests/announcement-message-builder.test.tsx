// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeAll, expect, it, vi } from 'vitest';
import { useState } from 'react';
import { AnnouncementMessageBuilder } from '../src/components/AnnouncementMessageBuilder';
import { defaultAnnouncementMessage, validateAnnouncementMessage, type AnnouncementMessage } from '../shared/announcement-message';

beforeAll(()=>{Object.defineProperty(HTMLElement.prototype,'scrollIntoView',{configurable:true,value:()=>undefined});});
afterEach(cleanup);

function ComposerFixture() {
  const [value, onChange] = useState(() => ({...defaultAnnouncementMessage('join'),mode:'classic' as const}));
  return <AnnouncementMessageBuilder value={value} onChange={next=>onChange({...next,mode:'classic'})}
    hasArtwork={false} variables={{ 'member.name':'Aster' }}/>;
}

it('replaces the selected message text and preserves an embed added while the picker held focus',async()=>{
  render(<ComposerFixture/>);
  const message=screen.getByRole<HTMLTextAreaElement>('textbox',{name:'Message text'});
  message.focus();
  fireEvent.change(message,{target:{value:'Hi placeholder, welcome!'}});
  message.setSelectionRange(3,14);
  fireEvent.select(message);
  const add=screen.getByRole('button',{name:'Add embed'});
  add.focus();
  fireEvent.click(add);
  expect(screen.getByRole('textbox',{name:'Embed title'})).toBeInTheDocument();
  await selectDisplayName();
  const insert=screen.getByRole('button',{name:'Insert variable'});
  insert.focus();
  fireEvent.click(insert);
  expect(message).toHaveValue('Hi {member.name}, welcome!');
  expect(screen.getByRole('textbox',{name:'Embed title'})).toBeInTheDocument();
  await waitFor(()=>expect(message).toHaveFocus());
  expect([message.selectionStart,message.selectionEnd]).toEqual([16,16]);
});

async function selectDisplayName() {
  const dropdown=screen.getByRole('combobox',{name:'Announcement variables'});
  dropdown.focus();
  fireEvent.keyDown(dropdown,{key:'ArrowDown'});
  fireEvent.keyDown(await screen.findByRole('option',{name:/Display name/}),{key:'Enter'});
  await waitFor(()=>expect(dropdown).toHaveFocus());
}

it('does not insert into a different field if the chosen field has been removed',async()=>{
  render(<ComposerFixture/>);
  const message=screen.getByRole<HTMLTextAreaElement>('textbox',{name:'Message text'});
  const original=message.value;
  fireEvent.click(screen.getByRole('button',{name:'Add embed'}));
  screen.getByRole('textbox',{name:'Embed title'}).focus();
  const remove=screen.getByRole('button',{name:'Remove embed 1'});
  remove.focus();
  fireEvent.click(remove);
  await selectDisplayName();
  fireEvent.click(screen.getByRole('button',{name:'Insert variable'}));
  expect(message).toHaveValue(original);
  expect(screen.getByText('Select a visible message field first.')).toBeInTheDocument();
});

function EditableFixture({initial}:{initial:AnnouncementMessage}) {
  const [value,onChange]=useState(initial);
  return <AnnouncementMessageBuilder value={value} onChange={onChange} hasArtwork={false} variables={{}}/>;
}

it('focuses the exact Classic field and opens collapsed image settings from the phone preview',()=>{
  const initial=defaultAnnouncementMessage('join');
  initial.mode='classic';
  initial.draft.embeds=[
    {id:'first',title:'First embed',fields:[]},
    {id:'second',title:'Second embed',imageUrl:'https://example.com/banner.webp',fields:[]},
  ];
  render(<EditableFixture initial={initial}/>);
  const preview=screen.getByTestId('discord-message-preview');
  fireEvent.click(screen.getByRole('button',{name:'Mobile'}));
  expect(preview).toHaveAttribute('data-preview-width','mobile');
  expect(within(preview).queryByRole('button',{name:'Edit embed title'})).not.toBeInTheDocument();
  fireEvent.click(screen.getByRole('button',{name:'Edit from preview'}));
  fireEvent.click(within(preview).getAllByRole('button',{name:'Edit embed title'})[1]);
  const title=screen.getByDisplayValue('Second embed');
  expect(title).toHaveFocus();
  fireEvent.change(title,{target:{value:'New second title'}});
  expect(within(preview).getByText('New second title')).toBeVisible();
  const imageUrl=screen.getAllByRole('textbox',{name:'Image URL',hidden:true})[1];
  expect(imageUrl.closest('details')).not.toHaveAttribute('open');
  fireEvent.click(within(preview).getByRole('button',{name:'Edit embed image'}));
  expect(imageUrl.closest('details')).toHaveAttribute('open');
  expect(imageUrl).toHaveFocus();
});

it('edits nested V2 fields and returns native preview links in clean mode',()=>{
  const initial=defaultAnnouncementMessage('join');
  initial.mode='components_v2';
  initial.draft.componentsV2=[
    {id:'container',type:'container',blocks:[
      {id:'nested-text',type:'text_display',content:'[Read me](https://example.com/)'},
      {id:'row',type:'action_row',buttons:[{id:'button',label:'Open lobby',url:'https://example.com/lobby'}]},
    ]},
    {id:'separate-text',type:'text_display',content:'Outside container'},
  ];
  render(<EditableFixture initial={initial}/>);
  const preview=screen.getByTestId('discord-message-preview');
  expect(within(preview).getByRole('link',{name:'Open lobby'})).toHaveAttribute('href','https://example.com/lobby');
  const edit=screen.getByRole('button',{name:'Edit from preview'});
  fireEvent.click(edit);
  expect(within(preview).queryByRole('link',{name:'Open lobby'})).not.toBeInTheDocument();
  expect(within(preview).queryByRole('link',{name:'Read me'})).not.toBeInTheDocument();
  fireEvent.click(within(preview).getAllByRole('button',{name:'Edit text display'})[0]);
  expect(screen.getByDisplayValue('[Read me](https://example.com/)')).toHaveFocus();
  fireEvent.click(within(preview).getByRole('button',{name:'Edit button Open lobby'}));
  expect(screen.getByRole('textbox',{name:'Button label'})).toHaveFocus();
  fireEvent.click(edit);
  expect(within(preview).getByRole('link',{name:'Read me'})).toBeVisible();
});

it('reorders V2 siblings via the preview arrows and keyboard without moving other groups',()=>{
  const initial=defaultAnnouncementMessage('join');
  initial.mode='components_v2';
  initial.draft.componentsV2=[
    {id:'intro',type:'text_display',content:'Opening'},
    {id:'group',type:'container',blocks:[
      {id:'alpha',type:'text_display',content:'Inside first'},
      {id:'beta',type:'text_display',content:'Inside second'},
    ]},
    {id:'outro',type:'text_display',content:'Closing'},
  ];
  render(<EditableFixture initial={initial}/>);
  fireEvent.click(screen.getByRole('button',{name:'Edit from preview'}));
  const preview=screen.getByTestId('discord-message-preview');
  expect(preview.textContent).toMatch(/Opening.*Inside first.*Inside second.*Closing/s);
  const outro=within(preview).getByRole('button',{name:'Move text 3 up in preview'});
  fireEvent.click(outro);
  expect(preview.textContent).toMatch(/Opening.*Closing.*Inside first.*Inside second/s);
  const closing=within(preview).getByText('Closing').closest<HTMLElement>('[data-announcement-preview-block]')!;
  expect(within(closing).getByRole('button',{name:'Reorder text 2',exact:true})).toHaveFocus();
  const nested=within(preview).getByText('Inside first').closest<HTMLElement>('[data-announcement-preview-block]')!;
  const nestedGrip=within(nested).getByRole('button',{name:'Reorder text 1'});
  nestedGrip.focus();
  fireEvent.keyDown(nestedGrip,{key:'ArrowDown'});
  expect(preview.textContent).toMatch(/Opening.*Closing.*Inside second.*Inside first/s);
  expect(nestedGrip).toHaveFocus();
  expect(screen.getByText('Text moved to position 2 of 2.')).toBeInTheDocument();
  fireEvent.click(screen.getByRole('button',{name:'Undo message edit'}));
  expect(preview.textContent).toMatch(/Opening.*Closing.*Inside first.*Inside second/s);
  fireEvent.click(screen.getByRole('button',{name:'Undo message edit'}));
  expect(preview.textContent).toMatch(/Opening.*Inside first.*Inside second.*Closing/s);
  fireEvent.click(screen.getByRole('button',{name:'Redo message edit'}));
  expect(preview.textContent).toMatch(/Opening.*Closing.*Inside first.*Inside second/s);
});

it('drags a preview block after the grip takes focus from a text field',()=>{
  const initial=defaultAnnouncementMessage('join');
  initial.mode='components_v2';
  initial.draft.componentsV2=[{id:'one',type:'text_display',content:'First'},{id:'two',type:'text_display',content:'Second'}];
  render(<EditableFixture initial={initial}/>);
  fireEvent.click(screen.getByRole('button',{name:'Edit from preview'}));
  const preview=screen.getByTestId('discord-message-preview');
  const second=within(preview).getByText('Second');
  const hit=vi.fn(()=>second);
  const saved=Object.getOwnPropertyDescriptor(document,'elementFromPoint');
  Object.defineProperty(document,'elementFromPoint',{configurable:true,value:hit});
  try {
    screen.getByDisplayValue('First').focus();
    const grip=within(preview).getByRole('button',{name:'Reorder text 1'});
    const send=(node:EventTarget,type:string,y:number)=>fireEvent(node,Object.assign(new Event(type,{bubbles:true}),
      {pointerId:1,isPrimary:true,button:0,clientX:0,clientY:y}));
    send(grip,'pointerdown',0);
    grip.focus();
    send(document,'pointermove',20);
    expect(second.closest('[data-announcement-preview-block]')).toHaveAttribute('data-drop-edge','after');
    send(document,'pointerup',20);
    expect(preview.textContent).toMatch(/Second.*First/s);
    expect(grip).toHaveFocus();
  } finally {
    if(saved)Object.defineProperty(document,'elementFromPoint',saved);
    else Reflect.deleteProperty(document,'elementFromPoint');
  }
});

it('undoes grouped typing and structural changes, and clears redo after a new edit',()=>{
  const initial=defaultAnnouncementMessage('join');
  initial.mode='classic';
  initial.draft.content='Hi';
  render(<EditableFixture initial={initial}/>);
  const message=screen.getByRole('textbox',{name:'Message text'});
  const undo=screen.getByRole('button',{name:'Undo message edit'}),redo=screen.getByRole('button',{name:'Redo message edit'});
  expect(undo).toBeDisabled();
  message.focus();
  fireEvent.change(message,{target:{value:'Hi A'}});
  fireEvent.change(message,{target:{value:'Hi Ada'}});
  const add=screen.getByRole('button',{name:'Add embed'});
  add.focus();
  fireEvent.click(add);
  expect(screen.getByRole('textbox',{name:'Embed title'})).toBeVisible();
  fireEvent.click(undo);
  expect(screen.queryByRole('textbox',{name:'Embed title'})).not.toBeInTheDocument();
  expect(message).toHaveValue('Hi Ada');
  fireEvent.click(undo);
  expect(message).toHaveValue('Hi');
  fireEvent.click(redo);
  expect(message).toHaveValue('Hi Ada');
  expect(redo).toBeEnabled();
  message.focus();
  fireEvent.change(message,{target:{value:'Hi Lin'}});
  expect(redo).toBeDisabled();
});

const server='100000000000000001', channel='100000000000000015';
function LinkFixture({placement,artwork=false}:{placement:'classic'|'row'|'section';artwork?:boolean}) {
  const [value,onChange]=useState(() => {
    const base=defaultAnnouncementMessage('join');
    base.mode=placement==='classic'?'classic':'components_v2';
    if(placement==='classic')base.draft.linkButtons=[{id:'btn',label:'',url:''}];
    if(placement==='row')base.draft.componentsV2=[{id:'row',type:'container',blocks:[{id:'buttons',type:'action_row',buttons:[{id:'btn',label:'Read first',url:''}]}]}];
    if(placement==='section')base.draft.componentsV2=[{id:'section',type:'section',texts:['Hello'],accessory:{type:'link_button',label:'',url:''}}];
    return base;
  });
  return <><AnnouncementMessageBuilder value={value} onChange={onChange} guildId={server} linkChannels={[{id:channel,name:'start-here',defaultMemberRestricted:true}]}
    hasArtwork={artwork} variables={{'member.mention':'<@100000000000000099>','server.name':'Fixture'}}/><output data-testid="saved-draft">{JSON.stringify(value)}</output></>;
}

it.each(['classic','row','section'] as const)('picks a native server link in %s and preserves an authored label',async placement=>{
  render(<LinkFixture placement={placement}/>);
  const target=screen.getByRole('combobox',{name:'Link to channel'});
  target.focus();
  fireEvent.keyDown(target,{key:'ArrowDown'});
  const search=await screen.findByRole('combobox',{name:'Search channels'});
  fireEvent.change(search,{target:{value:'start'}});
  fireEvent.keyDown(await screen.findByRole('option',{name:/start-here/}),{key:'Enter'});
  expect(target).toHaveTextContent('start-here');
  expect(screen.getByText(/Members with only @everyone can’t open #start-here/)).toBeVisible();
  const label=placement==='row'?'Read first':'#start-here';
  expect(screen.getByRole('textbox',{name:'Button label'})).toHaveValue(label);
  const draft=JSON.parse(screen.getByTestId('saved-draft').textContent??'null');
  const output=validateAnnouncementMessage(draft,{'member.mention':'<@100000000000000099>','server.name':'Fixture'},false);
  expect(output.errors).toEqual([]);
  expect(JSON.stringify(output.discordPayload)).toContain(JSON.stringify({type:2,style:5,label,url:'https://discord.com/channels/'+server+'/'+channel}));
});

it('adds one top-level wide gallery for the generated banner',()=>{
  render(<LinkFixture placement="row" artwork/>);
  fireEvent.click(screen.getByRole('button',{name:'Add wide banner'}));
  const draft=JSON.parse(screen.getByTestId('saved-draft').textContent??'null');
  expect(draft.draft.componentsV2.at(-1)).toMatchObject({type:'media_gallery',items:[{url:'{announcement.image}'}]});
  expect(screen.queryByRole('button',{name:'Add wide banner'})).not.toBeInTheDocument();
});
