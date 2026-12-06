// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest';
import { cleanup, render, screen, within } from '@testing-library/react';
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

async function open(isFixture=false) {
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
