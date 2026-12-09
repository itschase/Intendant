// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeAll, expect, it } from 'vitest';
import { useState } from 'react';
import { AnnouncementMessageBuilder } from '../src/components/AnnouncementMessageBuilder';
import { defaultAnnouncementMessage, validateAnnouncementMessage } from '../shared/announcement-message';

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
