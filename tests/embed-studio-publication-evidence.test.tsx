// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest';
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import { EmbedStudioView } from '../src/components/EmbedStudioView';
import { FixturePreviewAdapter } from '../src/fixture/fixture-adapter';
import type { EmbedPublicationRecord } from '../shared/types';

const guildId='100000000000000001';
const channelId='100000000000000101';
const threadId='100000000000000102';
const receiptId='100000000000000103';
const stamp='2026-12-06T07:00:00Z';
afterEach(()=>{cleanup();vi.unstubAllGlobals();});

async function open(isFixture=false, longHistory=false) {
  const workspace=await new FixturePreviewAdapter('dual_operator','normal').getEmbedsWorkspace(guildId);
  const template=workspace.templates.find(item=>item.revisions.length>0)!;
  const revision=template.revisions[0];
  const base:EmbedPublicationRecord={
    id:'base',guildId,templateId:template.id,revisionId:revision.id,revisionVersion:revision.version,messageMode:revision.messageMode,
    isTest:false,channelId,channelName:'main',threadId:null,threadName:null,senderMode:'bot',
    webhookId:null,senderProfileId:null,senderNameSnapshot:'Intendant',senderAvatarUrl:null,allowedRoleIds:[],
    status:'sent',discordMessageId:null,discordMessageUrl:null,errorCode:null,errorMessage:null,actionableHint:null,
    renderedSummary:'Recorded content',actorUserId:'operator',actorLabel:'Operator',createdAt:stamp,updatedAt:stamp,
  };
  workspace.publications=[
    {...base,id:'reconciled',channelName:'reconciled'},
    {...base,id:'sent',isTest:true,threadId,threadName:'thread-one',discordMessageId:receiptId,discordMessageUrl:'https://elsewhere.test/not-a-receipt'},
    {...base,id:'ambiguous',channelName:'unconfirmed',status:'ambiguous',errorCode:'NETWORK_TIMEOUT',errorMessage:'Discord did not confirm',discordMessageId:receiptId,discordMessageUrl:'https://elsewhere.test/old-link'},
    {...base,id:'invalid',channelName:'invalid',status:'edited',discordMessageId:'bad'},
    {...base,id:'deleted',channelName:'deleted',status:'deleted',discordMessageId:receiptId,discordMessageUrl:'https://elsewhere.test/removed'},
  ];
  if (longHistory) workspace.publications.push(
    ...Array.from({length:13},(_,index):EmbedPublicationRecord=>({...base,id:'waiting-'+index,channelName:'waiting-'+index,isTest:true,status:'pending'})),
    {...base,id:'older',channelName:'older live',discordMessageId:receiptId},
  );
  const reconcile=vi.fn(async()=>{});
  const edit=vi.fn(async()=>({ok:true}));
  const del=vi.fn(async()=>{});
  const fetcher=vi.fn(async()=>{throw new Error('History must use existing records.');});
  vi.stubGlobal('fetch',fetcher);
  render(<EmbedStudioView workspace={workspace} selectedTemplateId={template.id} onSelectTemplate={()=>{}}
    error={null} loading={false} mutating={false} searchQuery="" showArchived={false} previewWidth="mobile" isFixture={isFixture} botHasAdministrator={true}
    onSearchChange={()=>{}} onShowArchivedChange={()=>{}} onPreviewWidthChange={()=>{}} onRefresh={()=>{}}
    onCreateTemplate={async()=>null} onUpdateTemplate={async()=>{}} onPublishRevision={async()=>{}} onDuplicateTemplate={async()=>{}}
    onExportTemplate={async()=>null} onPublishToDiscord={async()=>({ok:true})} onEditPublication={edit} onDeletePublication={del}
    onReconcilePublication={reconcile} onSchedulePublication={async()=>{}} onToggleScheduledJob={async()=>{}} onDeleteScheduledJob={async()=>{}}
    onCreateManagedWebhook={async()=>{}} onVerifyExistingWebhook={async()=>{}} onUploadMedia={async()=>{}} onDeleteMedia={async()=>{}} />);
  fireEvent.click(screen.getByRole('button', {name:'Sent'}));
  return { history:within(screen.getByRole('region',{name:'Publication history'})), fetcher,reconcile,edit,del };
}

it('distinguishes a recorded reconciliation from a Discord receipt and links only the valid thread message',async()=>{
  const {history,fetcher,reconcile,edit,del}=await open();
  expect(history.getAllByText('Recorded without receipt')).toHaveLength(2);
  expect(history.getByText('Outcome unknown')).toBeInTheDocument();
  expect(history.getByText('Deleted')).toBeInTheDocument();
  expect(history.getByText('Code: NETWORK_TIMEOUT')).toBeInTheDocument();
  expect(history.getByText(/Only record it as reconciled if you found the message/)).toBeInTheDocument();
  expect(history.getByText('#main / thread-one')).toBeInTheDocument();
  expect(history.getByText('Test send')).toBeInTheDocument();
  expect(history.getAllByText('Live publish')).toHaveLength(4);
  expect(history.getByRole('link',{name:'View message'})).toHaveAttribute('href',`https://discord.com/channels/${guildId}/${threadId}/${receiptId}`);
  for (const link of history.getAllByRole('link',{name:'Check Discord destination'})) {
    expect(link).toHaveAttribute('href',`https://discord.com/channels/${guildId}/${channelId}`);
  }
  expect(history.getByRole('button',{name:'Record as reconciled'})).toBeInTheDocument();
  expect(history.getByRole('button',{name:'Edit in place'})).toBeInTheDocument();
  for (const call of [fetcher,reconcile,edit,del]) expect(call).not.toHaveBeenCalled();
});

it('does not turn fixture publication or review records into live Discord links',async()=>{
  const {history,fetcher}=await open(true);
  expect(history.getByText('Simulated sent')).toBeInTheDocument();
  expect(history.getByText(/Fixture records only/)).toBeInTheDocument();
  expect(history.queryByRole('link')).not.toBeInTheDocument();
  expect(fetcher).not.toHaveBeenCalled();
});

it('filters all loaded rows before the visible cap, combines scope and evidence, and reveals more without a request',async()=>{
  const {history,fetcher,reconcile,edit,del}=await open(false,true);
  const count=history.getByRole('status');
  expect(count).toHaveTextContent('Showing 12 of 19 matches in 19 loaded records.');
  expect(history.queryByText('#older live')).not.toBeInTheDocument();
  fireEvent.click(history.getByRole('button',{name:'Show 7 more loaded records'}));
  expect(count).toHaveTextContent('Showing 19 of 19 matches in 19 loaded records.');
  expect(count).toHaveFocus();
  expect(history.getByText('#older live')).toBeInTheDocument();

  fireEvent.click(history.getByRole('button',{name:'Live publishes'}));
  fireEvent.click(history.getByRole('button',{name:'With receipt'}));
  expect(count).toHaveTextContent('Showing 1 of 1 matches in 19 loaded records.');
  expect(history.getByText('#older live')).toBeInTheDocument();
  expect(history.queryByText('Recorded without receipt')).not.toBeInTheDocument();
  fireEvent.click(history.getByRole('button',{name:'Needs review'}));
  expect(count).toHaveTextContent('Showing 3 of 3 matches in 19 loaded records.');
  expect(history.getByText('Outcome unknown')).toBeInTheDocument();
  expect(history.queryByText('Awaiting confirmation')).not.toBeInTheDocument();
  fireEvent.click(history.getByRole('button',{name:'Test sends'}));
  expect(history.getByText('No loaded publications match these filters.')).toBeInTheDocument();
  fireEvent.click(history.getByRole('button',{name:'Clear filters'}));
  const all=history.getByRole('button',{name:'All sends'});
  expect(all).toHaveFocus();
  expect(all).toHaveAttribute('aria-pressed','true');
  expect(history.getByRole('button',{name:'All outcomes'})).toHaveAttribute('aria-pressed','true');
  expect(count).toHaveTextContent('Showing 12 of 19 matches in 19 loaded records.');
  for (const call of [fetcher,reconcile,edit,del]) expect(call).not.toHaveBeenCalled();
});

it('labels fixture receipt filters as samples',async()=>{
  const {history}=await open(true);
  fireEvent.click(history.getByRole('button',{name:'With sample receipt'}));
  expect(history.getByText('Simulated sent')).toBeInTheDocument();
  expect(history.getByRole('status')).toHaveTextContent('Showing 1 of 1 matches in 5 loaded records.');
  expect(history.queryByRole('link')).not.toBeInTheDocument();
});