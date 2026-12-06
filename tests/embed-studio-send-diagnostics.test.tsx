// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest';
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeAll, expect, it, vi } from 'vitest';
import { EmbedStudioView } from '../src/components/EmbedStudioView';
import { FixturePreviewAdapter } from '../src/fixture/fixture-adapter';

const guildId='100000000000000001';
const result=()=>screen.findByRole('alert',{name:'Discord send result'});
type Outcome={ ok:boolean; error?:string; code?:string };
beforeAll(()=>{Object.defineProperty(HTMLElement.prototype,'scrollIntoView',{configurable:true,value:()=>undefined});});
afterEach(()=>{cleanup();vi.unstubAllGlobals();});

async function open(answer:()=>Promise<Outcome>) {
  const workspace=await new FixturePreviewAdapter('dual_operator','normal').getEmbedsWorkspace(guildId);
  const template=workspace.templates.find(item=>item.revisions.length>0)!;
  const rev=template.revisions[0];
  const payload={ content:'Published copy', embeds:[], componentsV2:[], linkButtons:[], attachments:[] };
  workspace.templates=[{...template,messageMode:'classic',draftPayload:payload,publishedRevisionId:rev.id,
    revisions:[{...rev,version:1,messageMode:'classic',payload}]}];
  const caps={type:0,isThread:false,botCanSend:true,botCanEmbed:true,botCanAttach:true,botCanManageWebhooks:true};
  workspace.availableChannels=[
    {...caps,id:'100000000000000101',name:'general'},
    {...caps,id:'100000000000000102',name:'updates'},
  ];
  const send=vi.fn(answer);
  const save=vi.fn(async()=>{});
  const fetcher=vi.fn(async()=>{throw new Error('Tests must not make a network call.');});
  vi.stubGlobal('fetch',fetcher);
  function studio(data=workspace) {return <EmbedStudioView workspace={data} selectedTemplateId={template.id} onSelectTemplate={()=>{}}
    error={null} loading={false} mutating={false} searchQuery="" showArchived={false} previewWidth="mobile" isFixture botHasAdministrator={true}
    onSearchChange={()=>{}} onShowArchivedChange={()=>{}} onPreviewWidthChange={()=>{}} onRefresh={()=>{}}
    onCreateTemplate={async()=>null} onUpdateTemplate={save} onPublishRevision={async()=>{}} onDuplicateTemplate={async()=>{}}
    onExportTemplate={async()=>null} onPublishToDiscord={send} onEditPublication={async()=>({ok:true})} onDeletePublication={async()=>{}}
    onReconcilePublication={async()=>{}} onSchedulePublication={async()=>{}} onToggleScheduledJob={async()=>{}} onDeleteScheduledJob={async()=>{}}
    onCreateManagedWebhook={async()=>{}} onVerifyExistingWebhook={async()=>{}} onUploadMedia={async()=>{}} onDeleteMedia={async()=>{}} />;}
  const {rerender}=render(studio());
  return { send, save, fetcher, workspace, rerender: (data:typeof workspace)=>rerender(studio(data)) };
}

it('reports ambiguity against the attempted revision and destination, not later selections, without sending again',async()=>{
  let reply:(value:Outcome)=>void=()=>{};
  const {send,save,fetcher}=await open(()=>new Promise(resolve=>{reply=resolve;}));
  const draft=screen.getByRole('textbox',{name:'Message content above embeds'});
  fireEvent.change(draft,{target:{value:'My unsaved changes'}});
  fireEvent.click(screen.getByRole('button',{name:'Send test'}));
  expect(send).toHaveBeenCalledWith(expect.objectContaining({channelId:'100000000000000101',isTest:true}));
  const chooser=screen.getByRole('combobox',{name:'Channel'});
  chooser.focus();
  fireEvent.keyDown(chooser,{key:'ArrowDown'});
  fireEvent.keyDown(await screen.findByRole('option',{name:'#updates'}),{key:'Enter'});
  await act(async()=>reply({ok:false,code:'MISSING_MESSAGE_ID',error:'Discord returned HTTP 200 without a message ID.'}));
  const alert=within(await result());
  expect(alert.getByText('Delivery not confirmed')).toBeInTheDocument();
  expect(alert.getByText(/Test send.*#general.*Revision v1/)).toBeInTheDocument();
  expect(alert.getByText(/may already be there/)).toBeInTheDocument();
  expect(alert.getByText('Code: MISSING_MESSAGE_ID')).toBeInTheDocument();
  expect(draft).toHaveValue('My unsaved changes');
  expect(send).toHaveBeenCalledTimes(1);
  expect(save).not.toHaveBeenCalled();
  expect(fetcher).not.toHaveBeenCalled();
});

it.each([
  ['DISCORD_RATE_LIMITED','Discord rate limit',/will not resend it automatically/],
  ['DELIVERY_IN_PROGRESS','Delivery in progress',/could duplicate the message/],
  ['THREAD_NOT_FOUND','Thread is not available on this channel',/Post directly to channel/],
  [undefined,'Delivery not confirmed',/may already be there/],
] as const)('uses evidence-specific guidance for %s',async(code,heading,next)=>{
  const {send,fetcher}=await open(async()=>({ok:false,code,error:'Original details'}));
  fireEvent.click(screen.getByRole('button',{name:'Publish to Discord'}));
  const confirmation=await screen.findByRole('alertdialog',{name:'Publish message to Discord?'});
  expect(send).not.toHaveBeenCalled();
  fireEvent.click(within(confirmation).getByRole('button',{name:'Publish now'}));
  const alert=within(await result());
  expect(alert.getByText(heading)).toBeInTheDocument();
  expect(alert.getByText(next)).toBeInTheDocument();
  expect(alert.getByText(/Live publish.*#general.*Revision v1/)).toBeInTheDocument();
  expect(alert.getByText('Original details')).toBeInTheDocument();
  expect(send).toHaveBeenCalledTimes(1);
  expect(fetcher).not.toHaveBeenCalled();
});

it('shows the exact thread and pinned revision in live review without posting on open or cancel',async()=>{
  const {workspace,rerender,send}=await open(async()=>({ok:true}));
  const channel=workspace.availableChannels[0];
  const thread={...channel,id:'100000000000000103',name:'community-chat',type:11,isThread:true,parentId:channel.id};
  rerender({...workspace,availableChannels:[...workspace.availableChannels,thread]});
  const threadField=screen.getByRole('combobox',{name:'Optional active thread'});
  threadField.focus();
  fireEvent.keyDown(threadField,{key:'ArrowDown'});
  fireEvent.keyDown(await screen.findByRole('option',{name:/community-chat/}),{key:'Enter'});
  fireEvent.click(screen.getByRole('button',{name:'Publish to Discord'}));
  const review=within(await screen.findByRole('alertdialog',{name:'Publish message to Discord?'}));
  expect(review.getByText('#general / community-chat')).toBeInTheDocument();
  expect(review.getByText('Server Announcement / v1')).toBeInTheDocument();
  expect(review.getByText('Intendant (bot)')).toBeInTheDocument();
  expect(review.getByText('No role mentions allowed.')).toBeInTheDocument();
  expect(send).not.toHaveBeenCalled();
  fireEvent.click(review.getByRole('button',{name:'Cancel'}));
  expect(send).not.toHaveBeenCalled();
  fireEvent.click(screen.getByRole('button',{name:'Publish to Discord'}));
  fireEvent.click(within(await screen.findByRole('alertdialog')).getByRole('button',{name:'Publish now'}));
  expect(send).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({channelId:channel.id,threadId:thread.id,
    revisionId:workspace.templates[0].publishedRevisionId,isTest:false}));
});

it('invalidates a live review if the chosen channel changes before confirmation',async()=>{
  const {workspace,rerender,send}=await open(async()=>({ok:true}));
  fireEvent.click(screen.getByRole('button',{name:'Publish to Discord'}));
  const review=within(await screen.findByRole('alertdialog',{name:'Publish message to Discord?'}));
  expect(review.getByRole('button',{name:'Publish now'})).toBeEnabled();
  rerender({...workspace,availableChannels:workspace.availableChannels.slice(1)});
  expect(await review.findByText('Send details changed. Close this review and check the current destination and revision.')).toBeInTheDocument();
  expect(review.getByRole('button',{name:'Publish now'})).toBeDisabled();
  fireEvent.click(review.getByRole('button',{name:'Publish now'}));
  expect(send).not.toHaveBeenCalled();
});

it('locks live confirmation while the one requested send is pending',async()=>{
  let reply:(value:Outcome)=>void=()=>{};
  const {send}=await open(()=>new Promise(resolve=>{reply=resolve;}));
  fireEvent.click(screen.getByRole('button',{name:'Publish to Discord'}));
  const dialog=await screen.findByRole('alertdialog',{name:'Publish message to Discord?'});
  const review=within(dialog);
  const confirm=review.getByRole('button',{name:'Publish now'});
  fireEvent.click(confirm);
  expect(review.getByRole('status')).toHaveFocus();
  expect(confirm).toBeDisabled();
  fireEvent.click(confirm);
  fireEvent.keyDown(dialog,{key:'Escape'});
  expect(dialog).toBeInTheDocument();
  expect(send).toHaveBeenCalledTimes(1);
  await act(async()=>reply({ok:true}));
  expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument();
  await waitFor(()=>expect(screen.getByRole('button',{name:'Publish to Discord'})).toHaveFocus());
});
