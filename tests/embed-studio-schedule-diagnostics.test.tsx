// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeAll, expect, it, vi } from 'vitest';
import { EmbedStudioView } from '../src/components/EmbedStudioView';
import { FixturePreviewAdapter } from '../src/fixture/fixture-adapter';
import type { EmbedPublicationRecord, EmbedsWorkspaceResponse, ScheduledPublicationRecord } from '../shared/types';

const guildId='100000000000000001';
const channelId='100000000000000101';
const threadId='100000000000000102';
const messageId='100000000000000103';
const lastRunAt='2026-12-06T07:00:00Z';
const nextRunAt='2026-12-07T07:00:00Z';
beforeAll(()=>{Object.defineProperty(HTMLElement.prototype,'scrollIntoView',{configurable:true,value:()=>undefined});});
afterEach(()=>{cleanup();vi.unstubAllGlobals();vi.restoreAllMocks();});

async function open(isFixture=false) {
  const adapter=new FixturePreviewAdapter('dual_operator','normal');
  const workspace=await adapter.getEmbedsWorkspace(guildId);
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
  const schedule=vi.fn(async (input:Parameters<FixturePreviewAdapter['scheduleEmbedPublication']>[1])=>{
    await adapter.scheduleEmbedPublication(guildId,input);
  });
  const toggle=vi.fn(async()=>{});
  const remove=vi.fn(async()=>{});
  const fetcher=vi.fn(async()=>{throw new Error('Schedule diagnostics cannot fetch.');});
  vi.stubGlobal('fetch',fetcher);
  const view=(data:EmbedsWorkspaceResponse)=><EmbedStudioView workspace={data} selectedTemplateId={template.id} onSelectTemplate={()=>{}}
    error={null} loading={false} mutating={false} searchQuery="" showArchived={false} previewWidth="mobile" isFixture={isFixture} botHasAdministrator={true}
    onSearchChange={()=>{}} onShowArchivedChange={()=>{}} onPreviewWidthChange={()=>{}} onRefresh={()=>{}}
    onCreateTemplate={async()=>null} onUpdateTemplate={async()=>{}} onPublishRevision={async()=>{}} onDuplicateTemplate={async()=>{}}
    onExportTemplate={async()=>null} onPublishToDiscord={async()=>({ok:true})} onEditPublication={async()=>({ok:true})} onDeletePublication={async()=>{}}
    onReconcilePublication={async()=>{}} onSchedulePublication={schedule} onToggleScheduledJob={toggle} onDeleteScheduledJob={remove}
    onCreateManagedWebhook={async()=>{}} onVerifyExistingWebhook={async()=>{}} onUploadMedia={async()=>{}} onDeleteMedia={async()=>{}} />;
  const mounted=render(view(workspace));
  const schedulePane=()=>within(screen.getByRole('region',{name:'Schedule publication'}));
  const pane=schedulePane();
  return {adapter,workspace,template,revision,latest,pane,schedulePane,update:(data:EmbedsWorkspaceResponse)=>mounted.rerender(view(data)),
    row:(destination:string)=>within(pane.getByRole('article',{name:'Release notes to #'+destination})),schedule,toggle,remove,fetcher};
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

function enterLocalTime(pane: ReturnType<typeof within>, date='2099-12-15', time='18:30') {
  fireEvent.change(pane.getByLabelText('Run date'), { target:{ value:date } });
  fireEvent.change(pane.getByLabelText('Run time'), { target:{ value:time } });
}

async function pick(label:string, option:string|RegExp) {
  const field=screen.getByRole('combobox',{name:label});
  field.focus();
  fireEvent.keyDown(field,{key:'ArrowDown'});
  fireEvent.keyDown(await screen.findByRole('option',{name:option}),{key:'Enter'});
}

it('defaults to the latest revision, independently of the send-now selector, and persists its exact ID',async()=>{
  const {adapter,pane,latest,schedule,fetcher}=await open();
  expect(pane.getByRole('combobox',{name:'Scheduled revision'})).toHaveTextContent('Latest published (v2)');
  await pick('Revision to send',/Revision v1/);
  expect(pane.getByRole('combobox',{name:'Scheduled revision'})).toHaveTextContent('Latest published (v2)');
  expect(schedule).not.toHaveBeenCalled();
  expect(pane.getByRole('button',{name:'Add schedule'})).toBeDisabled();
  enterLocalTime(pane);
  fireEvent.click(pane.getByRole('button',{name:'Add schedule'}));
  expect(schedule).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({revisionId:latest.id}));
  await waitFor(async()=>expect((await adapter.getEmbedsWorkspace(guildId)).scheduledJobs[0].revisionId).toBe(latest.id));
  expect(fetcher).not.toHaveBeenCalled();
});

it('keeps an explicitly pinned older revision across a newer saved version and persists only that revision',async()=>{
  const {adapter,workspace,template,revision,latest,update,schedulePane,schedule,fetcher}=await open();
  await pick('Scheduled revision',/Revision v1/);
  const newer={...latest,id:'newer-revision',version:3};
  update({...workspace,templates:[{...template,updatedAt:'2026-12-06T09:00:00Z',publishedRevisionId:newer.id,publishedVersion:3,revisions:[newer,latest,revision]}]});
  const pane=schedulePane();
  expect(pane.getByRole('combobox',{name:'Scheduled revision'})).toHaveTextContent('Revision v1');
  expect(pane.getByText(/keep revision v1 even after later revisions/)).toBeInTheDocument();
  enterLocalTime(pane);
  fireEvent.click(pane.getByRole('button',{name:'Add schedule'}));
  expect(schedule).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({revisionId:revision.id}));
  await waitFor(async()=>expect((await adapter.getEmbedsWorkspace(guildId)).scheduledJobs[0].revisionId).toBe(revision.id));
  expect(fetcher).not.toHaveBeenCalled();
});

it('never falls back to latest when a pinned revision disappears and blocks unpublished templates',async()=>{
  const {workspace,template,latest,update,schedulePane,schedule}=await open();
  await pick('Scheduled revision',/Revision v1/);
  update({...workspace,templates:[{...template,updatedAt:'2026-12-06T09:00:00Z',revisions:[latest]}]});
  let pane=schedulePane();
  expect(pane.getByText(/selected revision is not loaded/)).toBeInTheDocument();
  expect(pane.getByRole('button',{name:'Add schedule'})).toBeDisabled();
  await pick('Scheduled revision',/Latest published/);
  enterLocalTime(pane);
  expect(pane.getByRole('button',{name:'Add schedule'})).toBeEnabled();
  update({...workspace,templates:[{...template,updatedAt:'2026-12-06T10:00:00Z',publishedRevisionId:null,publishedVersion:0,revisions:[]}]});
  pane=schedulePane();
  expect(pane.getByText(/No published revision is loaded/)).toBeInTheDocument();
  expect(pane.getByRole('combobox',{name:'Scheduled revision'})).toBeDisabled();
  expect(pane.getByRole('button',{name:'Add schedule'})).toBeDisabled();
  expect(schedule).not.toHaveBeenCalled();
});

it('blocks past times, requires a choice for repeated local time, and sends canonical UTC ISO',async()=>{
  const original=Intl.DateTimeFormat.prototype.resolvedOptions;
  vi.spyOn(Intl.DateTimeFormat.prototype,'resolvedOptions').mockImplementation(function(this: Intl.DateTimeFormat) {
    return {...original.call(this),timeZone:'America/New_York'};
  });
  const {pane,schedule,fetcher}=await open();
  const add=pane.getByRole('button',{name:'Add schedule'});
  enterLocalTime(pane,'2001-02-03','09:30');
  expect(pane.getByText('Choose a date and time in the future.')).toBeInTheDocument();
  expect(add).toBeDisabled();
  enterLocalTime(pane,'2099-03-08','02:30');
  expect(pane.getByText(/This local time does not occur/)).toBeInTheDocument();
  expect(add).toBeDisabled();
  enterLocalTime(pane,'2099-11-01','01:30');
  expect(pane.getByText(/This local time occurs twice/)).toBeInTheDocument();
  expect(add).toBeDisabled();
  await pick('Clock change: UTC offset',/Second occurrence/);
  expect(pane.getByText(/2099-11-01T06:30:00.000Z/)).toBeInTheDocument();
  fireEvent.click(add);
  expect(schedule).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({
    timezone:'America/New_York',nextRunAt:'2099-11-01T06:30:00.000Z',recurrence:'once',
  }));
  expect(fetcher).not.toHaveBeenCalled();
});
