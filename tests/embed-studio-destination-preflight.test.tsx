// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest';
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, beforeAll, expect, it, vi } from 'vitest';
import { EmbedStudioView } from '../src/components/EmbedStudioView';
import { FixturePreviewAdapter } from '../src/fixture/fixture-adapter';
import type { EmbedsWorkspaceResponse } from '../shared/types';

const guildId='100000000000000001';
beforeAll(()=>{Object.defineProperty(HTMLElement.prototype,'scrollIntoView',{configurable:true,value:()=>undefined});});
afterEach(()=>{cleanup();vi.unstubAllGlobals();});

async function open(channelsStatus: EmbedsWorkspaceResponse['channelsStatus']='available', firstCanSend=true) {
  const workspace=await new FixturePreviewAdapter('dual_operator','normal').getEmbedsWorkspace(guildId);
  const template=workspace.templates.find(item=>item.revisions.length>0)!;
  expect(template).toBeDefined();
  const rev=template.revisions[0];
  const payload={ content:'Published copy', embeds:[{id:'e',title:'One embed',fields:[]}], componentsV2:[], linkButtons:[],
    attachments:[{mediaAssetId:'test-media',filename:'card.webp'}] };
  workspace.templates=[{...template,messageMode:'classic',publishedRevisionId:rev.id,revisions:[{...rev,messageMode:'classic',payload}]}];
  workspace.mediaAssets=[{id:'test-media',guildId,name:'Test media',kind:'attachment',sourceType:'uploaded',
    previewUrl:'/media/test.webp',discordFetchUrl:'https://example.test/card.webp',contentType:'image/webp',byteSize:90,width:20,height:20,cardConfig:null,createdAt:rev.createdAt}];
  const cap={botCanSend:true,botCanEmbed:true,botCanAttach:true,botCanManageWebhooks:true};
  workspace.channelsStatus=channelsStatus;
  workspace.availableChannels=channelsStatus==='available'?[
    {id:'100000000000000101',name:'general',type:0,isThread:false,...cap,botCanSend:firstCanSend},
    {id:'100000000000000102',name:'updates',type:0,isThread:false,...cap},
    {id:'100000000000000103',name:'restricted thread',type:11,isThread:true,parentId:'100000000000000101',...cap,botCanSend:false,botCanEmbed:false,botCanAttach:false},
    {id:'100000000000000104',name:'other thread',type:11,isThread:true,parentId:'100000000000000102',...cap},
  ]:[];
  const hook={guildId,discordWebhookId:'100000000000000109', name:'Other webhook',avatarUrl:null,
    managedByIntendant:false,status:'active' as const,verifiedAt:null,rotatedAt:null,createdAt:rev.createdAt,updatedAt:rev.createdAt};
  workspace.webhooks=[
    {...hook,id:'other',channelId:'100000000000000102',channelName:'updates'},
    {...hook,id:'same',name:'Same channel webhook',channelId:'100000000000000101',channelName:'general'},
    {...hook,id:'disabled',name:'Disabled webhook',channelId:'100000000000000101',channelName:'general',status:'disabled'},
  ];
  const save=vi.fn(async()=>{});
  const send=vi.fn(async()=>({ok:true}));
  const fetcher=vi.fn(async()=>{throw new Error('Preflight must not make a network call.');});
  vi.stubGlobal('fetch',fetcher);
  render(<EmbedStudioView workspace={workspace} selectedTemplateId={template.id} onSelectTemplate={()=>{}}
    error={null} loading={false} mutating={false} searchQuery="" showArchived={false} previewWidth="mobile" isFixture botHasAdministrator={true}
    onSearchChange={()=>{}} onShowArchivedChange={()=>{}} onPreviewWidthChange={()=>{}} onRefresh={()=>{}}
    onCreateTemplate={async()=>null} onUpdateTemplate={save} onPublishRevision={async()=>{}} onDuplicateTemplate={async()=>{}}
    onExportTemplate={async()=>null} onPublishToDiscord={send} onEditPublication={async()=>({ok:true})} onDeletePublication={async()=>{}}
    onReconcilePublication={async()=>{}} onSchedulePublication={async()=>{}} onToggleScheduledJob={async()=>{}} onDeleteScheduledJob={async()=>{}}
    onCreateManagedWebhook={async()=>{}} onVerifyExistingWebhook={async()=>{}} onUploadMedia={async()=>{}} onDeleteMedia={async()=>{}} />);
  return {box:within(screen.getByRole('region',{name:'Destination preflight'})),fetcher,save,send};
}

async function pick(label:string,option:string|RegExp) {
  const field=screen.getByRole('combobox',{name:label});
  field.focus();
  fireEvent.keyDown(field,{key:'ArrowDown'});
  fireEvent.keyDown(await screen.findByRole('option',{name:option}),{key:'Enter'});
}

it('checks the selected thread against its parent and uses published content for permission guidance',async()=>{
  const {box,fetcher,save,send}=await open();
  expect(box.getByRole('status')).toHaveTextContent('No destination blocker found');
  const draft=screen.getByRole('textbox',{name:'Message content above embeds'});
  fireEvent.change(draft,{target:{value:'Unsaved draft copy'}});
  const threadField=screen.getByRole('combobox',{name:'Optional active thread'});
  threadField.focus();
  fireEvent.keyDown(threadField,{key:'ArrowDown'});
  expect(await screen.findByRole('option',{name:/restricted thread/})).toBeVisible();
  expect(screen.queryByRole('option',{name:/other thread/})).not.toBeInTheDocument();
  fireEvent.keyDown(screen.getByRole('option',{name:/restricted thread/}),{key:'Enter'});
  expect(box.getByText(/Send Messages in Threads/)).toBeInTheDocument();
  expect(box.getByText(/selected revision contains embeds.*Embed Links/)).toBeInTheDocument();
  expect(box.getByText(/selected revision contains attachments.*Attach Files/)).toBeInTheDocument();
  fireEvent.click(screen.getByRole('combobox',{name:'Channel'}));
  fireEvent.click(await screen.findByRole('option',{name:'#updates'}));
  expect(box.getByText(/selected thread belongs to a different channel/)).toBeInTheDocument();
  expect(screen.getByRole('combobox',{name:'Optional active thread'})).toHaveTextContent('Previous thread (different channel)');
  await pick('Optional active thread',/other thread/);
  expect(box.getByRole('status')).toHaveTextContent('No destination blocker found');
  expect(draft).toHaveValue('Unsaved draft copy');
  for (const call of [fetcher,save,send]) expect(call).not.toHaveBeenCalled();
});

it('advises when saved webhook is wrong, inactive, or not managed, without applying bot-only permissions',async()=>{
  const {box,send}=await open();
  await pick('Optional active thread',/restricted thread/);
  await pick('Sender identity','Use / create managed webhook');
  expect(box.getByText(/belongs to #updates/)).toBeInTheDocument();
  expect(box.queryByText(/Send Messages in Threads|Embed Links|Attach Files/)).not.toBeInTheDocument();
  await pick('Verified webhook',/Disabled webhook/);
  expect(box.getByText(/marked disabled/)).toBeInTheDocument();
  await pick('Verified webhook',/Same channel webhook/);
  expect(box.getByText(/not managed by Intendant/)).toBeInTheDocument();
  await pick('Sender identity','Use verified existing webhook');
  expect(box.getByRole('status')).toHaveTextContent('No destination blocker found');
  expect(send).not.toHaveBeenCalled();
});

it.each(['unavailable','not_installed'] as const)('does not treat %s channel data as live eligibility',async(value)=>{
  const {box,fetcher,send}=await open(value);
  expect(box.getByRole('status')).toHaveTextContent(value==='unavailable'?'Destination checks incomplete':'Destination needs attention');
  expect(box.getByText(value==='unavailable'?/Channel access could not be checked/:/not installed on this server/)).toBeInTheDocument();
  expect(fetcher).not.toHaveBeenCalled();
  expect(send).not.toHaveBeenCalled();
});

it('links a blocked route to channel verification in a new tab without posting',async()=>{
  const {box,fetcher,send}=await open('available',false);
  const repair=box.getByRole('link',{name:'Check channel permissions (new tab)'});
  expect(repair).toHaveAttribute('href','/app/servers/'+guildId+'/channel-directory?channel=100000000000000101');
  expect(repair).toHaveAttribute('target','_blank');
  expect(fetcher).not.toHaveBeenCalled();
  expect(send).not.toHaveBeenCalled();
});
