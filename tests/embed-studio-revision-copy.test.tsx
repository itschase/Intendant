// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { useState, type ComponentProps } from 'react';
import { afterEach, expect, it, vi } from 'vitest';
import { EmbedStudioView } from '../src/components/EmbedStudioView';
import { FixturePreviewAdapter } from '../src/fixture/fixture-adapter';
import type { EmbedMessageDraft } from '../shared/types';

const guildId='100000000000000001';
const oldPayload:EmbedMessageDraft={content:'',embeds:[],linkButtons:[],attachments:[],
  componentsV2:[{id:'history-text',type:'text_display',content:'Old copy: {{event.title}}'}]};
const savedPayload:EmbedMessageDraft={content:'Current saved Classic draft',embeds:[],linkButtons:[],attachments:[],componentsV2:[]};
const sampleVars={'event.title':'Historical sample'};
const revisions=()=>fireEvent.mouseDown(screen.getByRole('tab',{name:/Revisions/}), {button:0,ctrlKey:false});
const oldRevision=()=>screen.getByRole('button',{name:'Copy revision v1 as new draft'});
const dialog=()=>screen.findByRole('dialog',{name:'Copy revision v1 as new draft'});
const classic=()=>screen.getByRole('textbox',{name:'Message content above embeds'});
afterEach(()=>{cleanup();vi.unstubAllGlobals();});

async function open(failFirst=false) {
  const adapter=new FixturePreviewAdapter('dual_operator','normal');
  const original=(await adapter.createEmbedTemplate(guildId,{
    name:'Source template',description:'Saved description',category:'announcement',messageMode:'components_v2',payload:oldPayload,sampleVars,publishInitialRevision:true,
  })).template;
  await adapter.publishTemplateRevision(guildId,original.id,{messageMode:'classic',draftPayload:savedPayload,draftSampleVars:{'event.title':'Latest sample'}});
  const workspace=await adapter.getEmbedsWorkspace(guildId);
  const state={shouldFail:failFirst};
  const create=vi.fn<ComponentProps<typeof EmbedStudioView>['onCreateTemplate']>(async input=>{
    if(state.shouldFail){state.shouldFail=false;return null;}
    return (await adapter.createEmbedTemplate(guildId,input)).template;
  });
  const duplicate=vi.fn(async()=>{});
  const update=vi.fn(async()=>{});
  const publish=vi.fn(async()=>{});
  const schedule=vi.fn(async()=>{});
  const send=vi.fn(async()=>({ok:true}));
  const fetcher=vi.fn(async()=>{throw new Error('No network calls in fixture.');});
  vi.stubGlobal('fetch',fetcher);
  function Harness() {
    const [data,setData]=useState(workspace);
    const [selected,setSelected]=useState<string|null>(original.id);
    return <EmbedStudioView workspace={data} selectedTemplateId={selected} onSelectTemplate={setSelected}
      error={null} loading={false} mutating={false} searchQuery="" showArchived={false} previewWidth="mobile" isFixture botHasAdministrator={true}
      onSearchChange={()=>{}} onShowArchivedChange={()=>{}} onPreviewWidthChange={()=>{}} onRefresh={()=>{}}
      onCreateTemplate={async input=>{
        const result=await create(input);
        if(result) setData(await adapter.getEmbedsWorkspace(guildId));
        return result;
      }} onUpdateTemplate={update} onPublishRevision={publish} onDuplicateTemplate={duplicate}
      onExportTemplate={async()=>null} onPublishToDiscord={send} onEditPublication={async()=>({ok:true})} onDeletePublication={async()=>{}}
      onReconcilePublication={async()=>{}} onSchedulePublication={schedule} onToggleScheduledJob={async()=>{}} onDeleteScheduledJob={async()=>{}}
      onCreateManagedWebhook={async()=>{}} onVerifyExistingWebhook={async()=>{}} onUploadMedia={async()=>{}} onDeleteMedia={async()=>{}} />;
  }
  render(<Harness/>);
  return {adapter,original,create,duplicate,update,publish,schedule,send,fetcher};
}

it('forks the exact older revision as a new unpublished draft without touching the working source or Discord',async()=>{
  const {adapter,original,create,duplicate,update,publish,schedule,send,fetcher}=await open();
  fireEvent.change(classic(),{target:{value:'Keep my unsaved source changes'}});
  revisions();
  fireEvent.click(oldRevision());
  const pane=within(await dialog());
  expect(pane.getByText(/does not copy schedules, publish a revision, or send a Discord message/)).toBeInTheDocument();
  const name=pane.getByRole('textbox',{name:'New draft name'});
  expect(name).toHaveValue('Source template (v1 copy)');
  fireEvent.change(name,{target:{value:'  Historical independent  '}});
  expect(create).not.toHaveBeenCalled();
  fireEvent.click(pane.getByRole('button',{name:'Create draft copy'}));
  await waitFor(()=>expect(screen.getByRole('textbox',{name:'Template name'})).toHaveValue('Historical independent'));
  expect(create).toHaveBeenCalledExactlyOnceWith({
    name:'Historical independent',description:'Saved description',category:'announcement',messageMode:'components_v2',
    payload:oldPayload,sampleVars,publishInitialRevision:false,
  });

  const snapshot=await adapter.getEmbedsWorkspace(guildId);
  const copy=snapshot.templates.find(item=>item.name==='Historical independent')!;
  expect(copy.id).not.toBe(original.id);
  expect(copy).toMatchObject({draftPayload:oldPayload,draftSampleVars:sampleVars,publishedRevisionId:null,publishedVersion:0,revisions:[]});
  expect(snapshot.templates.find(item=>item.id===original.id)?.draftPayload).toEqual(savedPayload);
  expect(snapshot.publications.filter(item=>item.templateId===copy.id)).toHaveLength(0);
  expect(snapshot.scheduledJobs.filter(item=>item.templateId===copy.id)).toHaveLength(0);
  fireEvent.click(screen.getByRole('button',{name:/Source template/}));
  expect(classic()).toHaveValue('Keep my unsaved source changes');
  for(const call of [duplicate,update,publish,schedule,send,fetcher]) expect(call).not.toHaveBeenCalled();
});

it('preserves the name after a failed create and restores focus on cancellation without another write',async()=>{
  const {create,send}=await open(true);
  revisions();
  const trigger=oldRevision();
  fireEvent.click(trigger);
  const pane=within(await dialog());
  const name=pane.getByRole('textbox',{name:'New draft name'});
  fireEvent.change(name,{target:{value:'   '}});
  expect(pane.getByRole('button',{name:'Create draft copy'})).toBeDisabled();
  fireEvent.change(name,{target:{value:'Try later'}});
  fireEvent.click(pane.getByRole('button',{name:'Create draft copy'}));
  expect(await pane.findByText(/Could not create the new draft/)).toBeInTheDocument();
  expect(name).toHaveValue('Try later');
  fireEvent.click(pane.getByRole('button',{name:'Cancel'}));
  await waitFor(()=>expect(trigger).toHaveFocus());
  expect(create).toHaveBeenCalledTimes(1);
  expect(send).not.toHaveBeenCalled();
});
