// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest';
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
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

async function open(isFixture=false, saveOverride?:()=>Promise<{ok:boolean;error?:string}>, delivery: EmbedsWorkspaceResponse['scheduleDelivery'] = 'active') {
  const adapter=new FixturePreviewAdapter('dual_operator','normal');
  const workspace=await adapter.getEmbedsWorkspace(guildId);
  workspace.scheduleDelivery = delivery;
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
  workspace.webhooks=[{id:'hook',guildId,channelId,channelName:'announcements',discordWebhookId:'100000000000000104',name:'Release webhook',
    avatarUrl:null,managedByIntendant:true,status:'active',verifiedAt:lastRunAt,rotatedAt:null,createdAt:lastRunAt,updatedAt:lastRunAt}];
  workspace.roles=[{id:'100000000000000178',name:'Updates team',colorHex:null,position:1}];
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
    if(saveOverride) return saveOverride();
    return adapter.scheduleEmbedPublication(guildId,input);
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
  const openScheduled=()=>fireEvent.click(screen.getByRole('button',{name:'Scheduled'}));
  openScheduled();
  const schedulePane=()=>within(screen.getByRole('region',{name:'Schedule publication'}));
  const pane=schedulePane();
  return {adapter,workspace,template,revision,latest,pane,schedulePane,openScheduled,update:(data:EmbedsWorkspaceResponse)=>mounted.rerender(view(data)),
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

it('shows inactive saved schedules without offering new scheduling or resume',async()=>{
  const {pane,row,schedule,toggle}=await open(false, undefined, 'inactive');
  expect(pane.getByText(/Scheduled delivery is off/)).toBeInTheDocument();
  expect(pane.queryByRole('button',{name:'Review schedule'})).not.toBeInTheDocument();
  expect(row('announcements').getByText('Inactive')).toBeInTheDocument();
  expect(row('announcements').getByText(/Saved run time/)).toBeInTheDocument();
  expect(row('announcements').getByRole('button',{name:/Pause schedule/})).toBeEnabled();
  expect(row('paused').queryByRole('button',{name:/Resume schedule/})).not.toBeInTheDocument();
  expect(schedule).not.toHaveBeenCalled();
  expect(toggle).not.toHaveBeenCalled();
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

async function reviewSchedule(pane:ReturnType<typeof within>) {
  fireEvent.click(pane.getByRole('button',{name:'Review schedule'}));
  return within(await screen.findByRole('alertdialog',{name:'Review schedule'}));
}
async function confirmReview(pane:ReturnType<typeof within>) {
  const review=await reviewSchedule(pane);
  fireEvent.click(review.getByRole('button',{name:'Confirm schedule'}));
}

async function pick(label:string, option:string|RegExp) {
  const field=screen.getByRole('combobox',{name:label});
  field.focus();
  fireEvent.keyDown(field,{key:'ArrowDown'});
  fireEvent.keyDown(await screen.findByRole('option',{name:option}),{key:'Enter'});
}

it('defaults to the latest revision, independently of the send-now selector, and persists its exact ID',async()=>{
  const {adapter,latest,schedule,fetcher,openScheduled,schedulePane}=await open();
  expect(schedulePane().getByRole('combobox',{name:'Scheduled revision'})).toHaveTextContent('Latest published (v2)');
  fireEvent.click(screen.getByRole('button',{name:'Templates'}));
  await pick('Revision to send',/Revision v1/);
  openScheduled();
  const pane=schedulePane();
  expect(pane.getByRole('combobox',{name:'Scheduled revision'})).toHaveTextContent('Latest published (v2)');
  expect(schedule).not.toHaveBeenCalled();
  expect(pane.getByRole('button',{name:'Review schedule'})).toBeDisabled();
  enterLocalTime(pane);
  await confirmReview(pane);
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
  await confirmReview(pane);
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
  expect(pane.getByRole('button',{name:'Review schedule'})).toBeDisabled();
  await pick('Scheduled revision',/Latest published/);
  enterLocalTime(pane);
  expect(pane.getByRole('button',{name:'Review schedule'})).toBeEnabled();
  update({...workspace,templates:[{...template,updatedAt:'2026-12-06T10:00:00Z',publishedRevisionId:null,publishedVersion:0,revisions:[]}]});
  pane=schedulePane();
  expect(pane.getByText(/No published revision is loaded/)).toBeInTheDocument();
  expect(pane.getByRole('combobox',{name:'Scheduled revision'})).toBeDisabled();
  expect(pane.getByRole('button',{name:'Review schedule'})).toBeDisabled();
  expect(schedule).not.toHaveBeenCalled();
});

it('blocks past times, requires a choice for repeated local time, and sends canonical UTC ISO',async()=>{
  const original=Intl.DateTimeFormat.prototype.resolvedOptions;
  vi.spyOn(Intl.DateTimeFormat.prototype,'resolvedOptions').mockImplementation(function(this: Intl.DateTimeFormat) {
    return {...original.call(this),timeZone:'America/New_York'};
  });
  const {pane,schedule,fetcher}=await open();
  const add=pane.getByRole('button',{name:'Review schedule'});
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
  await confirmReview(pane);
  expect(schedule).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({
    timezone:'America/New_York',nextRunAt:'2099-11-01T06:30:00.000Z',recurrence:'once',
  }));
  expect(fetcher).not.toHaveBeenCalled();
});

it.each([
  ['Run once','Run once'],
  ['Daily','Daily (every 24 hours)'],
  ['Weekly','Weekly (every 7 days)'],
])('reviews %s without submitting until confirmation and preserves inputs when canceled',async(recurrence,label)=>{
  const {pane,schedule,fetcher}=await open();
  enterLocalTime(pane);
  await pick('Schedule recurrence',recurrence);
  const trigger=pane.getByRole('button',{name:'Review schedule'});
  const review=await reviewSchedule(pane);
  expect(review.getByText(label,{exact:true})).toBeInTheDocument();
  expect(review.getByText('#announcements')).toBeInTheDocument();
  expect(review.getByText('Intendant (bot)')).toBeInTheDocument();
  expect(review.getByText('No role mentions allowed.')).toBeInTheDocument();
  expect(review.getByText('Release notes · v2')).toBeInTheDocument();
  expect(review.getByText(/2099-12-15 at 18:30/)).toBeInTheDocument();
  expect(review.getByText(/2099-12-1[56]T.*Z/)).toBeInTheDocument();
  expect(review.getByRole('button',{name:'Back to schedule'})).toHaveFocus();
  expect(schedule).not.toHaveBeenCalled();
  fireEvent.click(review.getByRole('button',{name:'Back to schedule'}));
  await waitFor(()=>expect(trigger).toHaveFocus());
  expect(pane.getByLabelText('Run date')).toHaveValue('2099-12-15');
  expect(pane.getByLabelText('Run time')).toHaveValue('18:30');
  expect(schedule).not.toHaveBeenCalled();
  expect(fetcher).not.toHaveBeenCalled();
});

it('shows the exact webhook and thread and blocks confirmation after a destination scope refresh changes them',async()=>{
  const {pane,workspace,update,schedule}=await open();
  enterLocalTime(pane);
  await pick('Optional active thread',/rollout/);
  await pick('Sender identity','Use / create managed webhook');
  fireEvent.click(screen.getByRole('checkbox',{name:'@Updates team'}));
  const review=await reviewSchedule(pane);
  expect(review.getByText('#announcements / rollout')).toBeInTheDocument();
  expect(review.getByText('Intendant-managed webhook: Release webhook')).toBeInTheDocument();
  expect(review.getByText('@Updates team (allowed, not guaranteed to ping).')).toBeInTheDocument();
  update({...workspace,availableChannels:workspace.availableChannels.filter(channel=>channel.id!==threadId)});
  expect(review.getByRole('alert')).toHaveTextContent(/schedule details changed/);
  const confirm=review.getByRole('button',{name:'Confirm schedule'});
  expect(confirm).toBeDisabled();
  fireEvent.click(confirm);
  expect(schedule).not.toHaveBeenCalled();
});

it('checks the first-run time again at confirmation',async()=>{
  const {pane,schedule}=await open();
  enterLocalTime(pane);
  const review=await reviewSchedule(pane);
  vi.spyOn(Date,'now').mockReturnValue(Date.parse('2100-01-01T00:00:00.000Z'));
  fireEvent.click(review.getByRole('button',{name:'Confirm schedule'}));
  expect(review.getByRole('alert')).toHaveTextContent(/first run time has passed/);
  expect(schedule).not.toHaveBeenCalled();
});

it('guards the pending create, reports rejection, and returns with all form values intact',async()=>{
  let finish!:(value:{ok:boolean;error?:string})=>void;
  const {pane,schedule,fetcher}=await open(false,()=>new Promise(resolve=>{finish=resolve;}));
  enterLocalTime(pane);
  await pick('Schedule recurrence','Weekly');
  const review=await reviewSchedule(pane);
  const confirm=review.getByRole('button',{name:'Confirm schedule'});
  fireEvent.click(confirm);
  fireEvent.click(confirm);
  expect(review.getByRole('status')).toHaveTextContent(/Saving schedule/);
  expect(review.getByRole('button',{name:'Back to schedule'})).toBeDisabled();
  expect(schedule).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({recurrence:'weekly',revisionId:'latest-revision'}));
  await act(async()=>finish({ok:false,error:'The server rejected this schedule.'}));
  expect(review.getByRole('alert')).toHaveTextContent('The server rejected this schedule.');
  expect(confirm).toBeDisabled();
  fireEvent.click(review.getByRole('button',{name:'Back to schedule'}));
  expect(pane.getByLabelText('Run date')).toHaveValue('2099-12-15');
  expect(pane.getByLabelText('Run time')).toHaveValue('18:30');
  expect(pane.getByRole('combobox',{name:'Schedule recurrence'})).toHaveTextContent('Weekly');
  expect(schedule).toHaveBeenCalledTimes(1);
  expect(fetcher).not.toHaveBeenCalled();
});
