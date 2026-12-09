// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest';
import {cleanup,fireEvent,render,screen} from '@testing-library/react';
import {afterEach,beforeAll,expect,it,vi} from 'vitest';
import {useState} from 'react';
import {AnnouncementMessageBuilder} from '../src/components/AnnouncementMessageBuilder';
import {defaultAnnouncementMessage,validateAnnouncementMessage,type AnnouncementMessage} from '../shared/announcement-message';

const guildId='100000000000000001',channelId='100000000000000002',messageId='100000000000000003';
const ignored='100000000000000004',hiddenChannel='100000000000000005';
const load=vi.fn();
beforeAll(()=>{Object.defineProperty(HTMLElement.prototype,'scrollIntoView',{configurable:true,value:()=>undefined});});
afterEach(cleanup);

function Fixture({format}:{format:'classic'|'section'}){
  const [value,onChange]=useState<AnnouncementMessage>(()=>{
    const draft=defaultAnnouncementMessage('join');
    if(format==='classic'){
      draft.mode='classic';draft.draft.linkButtons=[{id:'choose',label:'Existing label',url:''}];
    }else{
      draft.mode='components_v2';draft.draft.componentsV2=[{id:'s',type:'section',texts:['Hello'],accessory:{type:'link_button',label:'',url:''}}];
    }
    return draft;
  });
  const [ready,setReady]=useState(false);
  return <><AnnouncementMessageBuilder value={value} onChange={onChange} hasArtwork={false} variables={{}} guildId={guildId}
    linkChannels={[{id:channelId,name:'roles',defaultMemberRestricted:true}]}
    rolePickerLinks={{status:ready?'ready':'idle',load:()=>{load();setReady(true);},targets:[
      {title:'Name colors',kind:'colors',channelId,messageId},
      {title:'Hidden picker',kind:'roles',channelId:hiddenChannel,messageId:ignored},
    ]}}/><output data-testid="draft">{JSON.stringify(value)}</output></>;
}

it.each(['classic','section'] as const)('turns published Role Pickers into native link buttons in %s, retaining authored labels',async format=>{
  load.mockClear();
  render(<Fixture format={format}/>);
  expect(load).not.toHaveBeenCalled();
  fireEvent.keyDown(screen.getByRole('combobox',{name:'Button destination'}),{key:'ArrowDown'});
  fireEvent.click(await screen.findByRole('option',{name:'Role picker'}));
  expect(load).toHaveBeenCalledOnce();
  fireEvent.keyDown(await screen.findByRole('combobox',{name:'Published role picker'}),{key:'ArrowDown'});
  expect(screen.queryByRole('option',{name:/Hidden picker/})).not.toBeInTheDocument();
  fireEvent.click(await screen.findByRole('option',{name:/Name colors/}));
  const draft=JSON.parse(screen.getByTestId('draft').textContent!);
  expect(JSON.stringify(validateAnnouncementMessage(draft,{},false).discordPayload)).toContain(JSON.stringify({
    type:2,style:5,label:format==='classic'?'Existing label':'Choose a color',url:'https://discord.com/channels/'+guildId+'/'+channelId+'/'+messageId,
  }));
  expect(screen.getByText(/can.t open #roles/)).toBeVisible();
});
