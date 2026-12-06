// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest';
import { cleanup, render, screen, within } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import { EmbedStudioView } from '../src/components/EmbedStudioView';
import { FixturePreviewAdapter } from '../src/fixture/fixture-adapter';
import type { EmbedPublicationRecord, ScheduledPublicationRecord } from '../shared/types';

const guildId='100000000000000001';
const channelId='100000000000000101';
const threadId='100000000000000102';
const messageId='100000000000000103';
const lastRunAt='2026-12-06T07:00:00Z';
const nextRunAt='2026-12-07T07:00:00Z';
afterEach(()=>{cleanup();vi.unstubAllGlobals();});

async function open(isFixture=false) {
  const workspace=await new FixturePreviewAdapter('dual_operator','normal').getEmbedsWorkspace(guildId);
  const original=workspace.templates.find(item=>item.revisions.length>0)!;
  const revision={...original.revisions[0],id:'old-revision',version:1};
  const latest={...revision,id:'latest-revision',version:2};
  const template={...original,name:'Release notes',publishedRevisionId:latest.id,publishedVersion:2,revisions:[latest,revision]};
  workspace.templates=[template];
  const capabilities={botCanSend:true,botCanEmbed:true,botCanAttach:true,botCanManageWebhooks:true};
  workspace.availableChannels=[
    { ...capabilities,id:channelId,name:'announcements',type:0,isThread:false },
    { ...capabilities,id:threadId,name:'announcements / rollout',type:11,isThread:true,parentId:channelId },
  ];
  const base:ScheduledPublicationRecord={
    id:'base',guildId,templateId:template.id,revisionId:revision.id,channelId,channelName:'announcements',threadId:null,
    senderMode:'bot',webhookId:null,senderProfileId:null,allowedRoleIds:[],timezone:'America/New_York',nextRunAt,recurrence:'daily',
    status:'scheduled',lastRunAt:null,lastPublicationId:null,lastError:null,createdAt:lastRunAt,updatedAt:lastRunAt,
  };
  const publication:EmbedPublicationRecord={
    id:'receipt',guildId,templateId:template.id,revisionId:revision.id,revisionVersion:1,messageMode:revision.messageMode,isTest:false,
    channelId,channelName:'announcements',threadId,threadName:'rollout',senderMode:'bot',webhookId:null,senderProfileId:null,
    senderNameSnapshot:'Intendant',senderAvatarUrl:null,allowedRoleIds:[],status:'sent',discordMessageId:messageId,discordMessageUrl:null,
    errorCode:null,errorMessage:null,actionableHint:null,renderedSummary:'Scheduled note',actorUserId:'fixture',actorLabel:'Sample',
    createdAt:lastRunAt,updatedAt:lastRunAt,
  };
  workspace.publications=[publication,{...publication,id:'ambiguous',threadId:null,threadName:null,status:'ambiguous',discordMessageId:null}];
  workspace.scheduledJobs=[
    {...base,id:'recurring',lastRunAt,lastPublicationId:'ambiguous',lastError:'Discord did not confirm the attempt.'},
    {...base,id:'paused',status:'paused',channelName:'paused'},
    {...base,id:'complete',status:'completed',recurrence:'once',threadId,lastRunAt,lastPublicationId:'receipt'},
    {...base,id:'failure',status:'failed',recurrence:'once',channelName:'failed once',lastRunAt,lastPublicationId:'not-loaded',lastError:'The destination changed.'},
    {...base,id:'cancelled',status:'cancelled',recurrence:'once',channelName:'cancelled'},
  ];
  const schedule=vi.fn(async()=>{});
  const toggle=vi.fn(async()=>{});
  const remove=vi.fn(async()=>{});
  const fetcher=vi.fn(async()=>{throw new Error('Schedule diagnostics cannot fetch.');});
  vi.stubGlobal('fetch',fetcher);
  render(<EmbedStudioView workspace={workspace} selectedTemplateId={template.id} onSelectTemplate={()=>{}}
    error={null} loading={false} mutating={false} searchQuery="" showArchived={false} previewWidth="mobile" isFixture={isFixture} botHasAdministrator={true}
    onSearchChange={()=>{}} onShowArchivedChange={()=>{}} onPreviewWidthChange={()=>{}} onRefresh={()=>{}}
    onCreateTemplate={async()=>null} onUpdateTemplate={async()=>{}} onPublishRevision={async()=>{}} onDuplicateTemplate={async()=>{}}
    onExportTemplate={async()=>null} onPublishToDiscord={async()=>({ok:true})} onEditPublication={async()=>({ok:true})} onDeletePublication={async()=>{}}
    onReconcilePublication={async()=>{}} onSchedulePublication={schedule} onToggleScheduledJob={toggle} onDeleteScheduledJob={remove}
    onCreateManagedWebhook={async()=>{}} onVerifyExistingWebhook={async()=>{}} onUploadMedia={async()=>{}} onDeleteMedia={async()=>{}} />);
  const pane=within(screen.getByRole('region',{name:'Schedule publication'}));
  return {pane,row:(destination:string)=>within(pane.getByRole('article',{name:'Release notes to #'+destination})),schedule,toggle,remove,fetcher};
}

it('distinguishes recurring schedule state from the last attempt and labels the stored timezone separately',async()=>{
  const {pane,row,schedule,toggle,remove,fetcher}=await open();
  expect(pane.getByText(/does not use unsaved edits or the separate Revision to send choice/)).toBeInTheDocument();
  const active=row('announcements');
  expect(active.getByText('Scheduled')).toBeInTheDocument();
  expect(active.getByText(/Pinned revision v1/)).toBeInTheDocument();
  expect(active.getByText(/Next planned run \(your local time\)/)).toHaveTextContent('Timezone label: America/New_York.');
  expect(active.getByText(/Last run \(your local time\)/)).toBeInTheDocument();
  expect(active.getByText('Last run issue: Discord did not confirm the attempt.')).toBeInTheDocument();
  expect(active.getByText('Last publication: Outcome unknown.')).toBeInTheDocument();
  expect(active.getByRole('link',{name:'Check last Discord destination'})).toHaveAttribute('href',`https://discord.com/channels/${guildId}/${channelId}`);
  expect(active.getByRole('button',{name:/Pause schedule/})).toBeEnabled();

  const paused=row('paused');
  expect(paused.getByText(/Saved run time/)).toBeInTheDocument();
  expect(paused.queryByText(/Next planned run/)).not.toBeInTheDocument();
  expect(paused.getByRole('button',{name:/Resume schedule/})).toBeEnabled();
  for(const call of [schedule,toggle,remove,fetcher]) expect(call).not.toHaveBeenCalled();
});

it('does not offer a next run or toggle for terminal jobs and only links actual loaded evidence',async()=>{
  const {row}=await open();
  const completed=row('announcements / rollout');
  const failed=row('failed once');
  const cancelled=row('cancelled');
  expect(completed.getByText('Last publication: Sent.')).toBeInTheDocument();
  expect(completed.getByRole('link',{name:'View last Discord message'})).toHaveAttribute('href',`https://discord.com/channels/${guildId}/${threadId}/${messageId}`);
  expect(failed.getByText('No receipt for the last run in loaded publication history.')).toBeInTheDocument();
  expect(cancelled.getByText('No run recorded.')).toBeInTheDocument();
  for(const terminal of [completed,failed,cancelled]) {
    expect(terminal.queryByText(/Next planned run|Saved run time/)).not.toBeInTheDocument();
    expect(terminal.queryByRole('button',{name:/Pause|Resume/})).not.toBeInTheDocument();
    expect(terminal.getByRole('button',{name:/Remove schedule/})).toBeInTheDocument();
  }
});

it('keeps fixture schedule history simulated and offers no live Discord links',async()=>{
  const {pane,row}=await open(true);
  expect(row('announcements / rollout').getByText('Last publication: Simulated sent.')).toBeInTheDocument();
  expect(pane.queryByRole('link')).not.toBeInTheDocument();
});
