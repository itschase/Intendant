// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { useState, type ComponentProps } from 'react';
import { afterEach, beforeAll, expect, it, vi } from 'vitest';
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
beforeAll(()=>{Object.defineProperty(HTMLElement.prototype,'scrollIntoView',{configurable:true,value:()=>undefined});});
afterEach(()=>{cleanup();vi.unstubAllGlobals();});

async function open(failFirst=false) {
  const adapter=new FixturePreviewAdapter('dual_operator','normal');
  const original=(await adapter.createEmbedTemplate(guildId,{
    name:'Source template',description:'Saved description',category:'announcement',messageMode:'components_v2',payload:oldPayload,sampleVars,publishInitialRevision:true,
  })).template;
  await adapter.publishTemplateRevision(guildId,original.id,{messageMode:'classic',draftPayload:savedPayload,draftSampleVars:{'event.title':'Latest sample'}});
  const {asset}=await adapter.uploadGuildMedia(guildId,{name:'Draft sample attachment',kind:'attachment',sourceType:'uploaded',dataUri:'data:image/png;base64,AA=='});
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
  return {adapter,original,asset,create,duplicate,update,publish,schedule,send,fetcher};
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
  fireEvent.click(screen.getByRole('button',{name:/^Source template/}));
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

async function choose(label:string,option:string|RegExp) {
  const field=screen.getByRole('combobox',{name:label});
  field.focus();
  fireEvent.keyDown(field,{key:'ArrowDown'});
  fireEvent.keyDown(await screen.findByRole('option',{name:option}),{key:'Enter'});
}

it('copies the whole unsaved editor into a separately named draft without saving the source or transferring delivery settings',async()=>{
  const {adapter,original,asset,create,duplicate,update,publish,schedule,send,fetcher}=await open();
  fireEvent.change(screen.getByRole('textbox',{name:'Template name'}),{target:{value:'Local source name'}});
  fireEvent.change(screen.getByRole('textbox',{name:'Description'}),{target:{value:'Unsaved editor description'}});
  await choose('Category','Custom');
  fireEvent.change(classic(),{target:{value:'Unsaved Classic text <@&100000000000000333>'}});
  await choose('Discord message mode','Components V2');
  fireEvent.click(screen.getByRole('button',{name:'Draft sample attachment'}));
  fireEvent.mouseDown(screen.getByRole('tab',{name:'Variables'}),{button:0,ctrlKey:false});
  fireEvent.change(screen.getByRole('textbox',{name:/Event title/}),{target:{value:'Unsaved sample title'}});

  const trigger=screen.getByRole('button',{name:'Copy editor draft'});
  fireEvent.click(trigger);
  const first=within(await screen.findByRole('dialog',{name:'Copy editor draft as new draft'}));
  expect(first.getByRole('textbox',{name:'New draft name'})).toHaveValue('Local source name (Draft copy)');
  expect(first.getByText(/including unsaved edits/)).toBeInTheDocument();
  fireEvent.click(first.getByRole('button',{name:'Cancel'}));
  await waitFor(()=>expect(trigger).toHaveFocus());
  expect(create).not.toHaveBeenCalled();
  fireEvent.click(trigger);
  const second=within(await screen.findByRole('dialog',{name:'Copy editor draft as new draft'}));
  fireEvent.change(second.getByRole('textbox',{name:'New draft name'}),{target:{value:'Named independent draft'}});
  fireEvent.click(second.getByRole('button',{name:'Create draft copy'}));
  await waitFor(()=>expect(screen.getByRole('textbox',{name:'Template name'})).toHaveValue('Named independent draft'));
  expect(create).toHaveBeenCalledExactlyOnceWith({
    name:'Named independent draft', description:'Unsaved editor description',category:'custom',messageMode:'components_v2',
    sampleVars:{'event.title':'Unsaved sample title'},publishInitialRevision:false,
    payload:{...savedPayload,content:'Unsaved Classic text <@&100000000000000333>',
      componentsV2:[{id:expect.any(String),type:'text_display',content:'Unsaved Classic text <@&100000000000000333>'}],
      attachments:[{mediaAssetId:asset.id,filename:'draft_sample_attachment.png'}],
    },
  });

  const snapshot=await adapter.getEmbedsWorkspace(guildId);
  const copied=snapshot.templates.find(item=>item.name==='Named independent draft')!;
  expect(copied.id).not.toBe(original.id);
  expect(copied).toMatchObject({
    publishedVersion:0,publishedRevisionId:null,revisions:[],draftPayload:{content:'Unsaved Classic text <@&100000000000000333>'},
  });
  const unchanged=snapshot.templates.find(item=>item.id===original.id)!;
  expect(unchanged).toMatchObject({name:'Source template',description:'Saved description',category:'announcement',
    messageMode:'classic',draftPayload:savedPayload,publishedVersion:2});
  expect(snapshot.publications.some(item=>item.templateId===copied.id)).toBe(false);
  expect(snapshot.scheduledJobs.some(item=>item.templateId===copied.id)).toBe(false);
  fireEvent.click(screen.getByRole('button',{name:/^Source template/}));
  expect(screen.getByRole('textbox',{name:'Template name'})).toHaveValue('Local source name');
  expect(screen.getByRole('textbox',{name:'Description'})).toHaveValue('Unsaved editor description');
  expect(screen.getByRole('combobox',{name:'Discord message mode'})).toHaveTextContent('Components V2');
  fireEvent.mouseDown(screen.getByRole('tab',{name:'Variables'}),{button:0,ctrlKey:false});
  expect(screen.getByRole('textbox',{name:/Event title/})).toHaveValue('Unsaved sample title');
  for(const call of [duplicate,update,publish,schedule,send,fetcher]) expect(call).not.toHaveBeenCalled();
});

it('allows incomplete unpublished fixture drafts but keeps the publish validation boundary',async()=>{
  const adapter=new FixturePreviewAdapter('dual_operator','normal');
  const input={name:'Incomplete editor work',messageMode:'components_v2' as const,payload:{...savedPayload,content:''}};
  const {template}=await adapter.createEmbedTemplate(guildId,{...input,publishInitialRevision:false});
  expect(template).toMatchObject({publishedRevisionId:null,publishedVersion:0,revisions:[],draftPayload:input.payload});
  await expect(adapter.createEmbedTemplate(guildId,{...input,publishInitialRevision:true})).rejects.toMatchObject({code:'EMBED_VALIDATION_FAILED'});
  await expect(adapter.publishTemplateRevision(guildId,template.id)).rejects.toMatchObject({code:'EMBED_VALIDATION_FAILED'});
});
it('previews the selected published revision with its own format and samples without changing the editor or publishing',async()=>{
  const {adapter,original,create,duplicate,update,publish,schedule,send,fetcher}=await open();
  fireEvent.change(classic(),{target:{value:'Keep this unsaved text'}});
  revisions();
  const older=screen.getByRole('button',{name:'Preview revision v1'});
  fireEvent.click(older);
  const old=within(await screen.findByRole('dialog',{name:'Revision v1 preview'}));
  expect(old.getByText('Components V2')).toBeInTheDocument();
  expect(old.getByText('Old copy: Historical sample')).toBeInTheDocument();
  expect(old.queryByText('Keep this unsaved text')).not.toBeInTheDocument();
  fireEvent.click(old.getByRole('button',{name:'Desktop'}));
  fireEvent.keyDown(old.getByRole('button',{name:'Close'}),{key:'Escape'});
  await waitFor(()=>expect(older).toHaveFocus());

  fireEvent.click(screen.getByRole('button',{name:'Preview revision v2'}));
  const latest=within(await screen.findByRole('dialog',{name:'Revision v2 preview'}));
  expect(latest.getByText('Classic embed')).toBeInTheDocument();
  expect(latest.getByText('Current saved Classic draft')).toBeInTheDocument();
  fireEvent.click(latest.getByRole('button',{name:'Close'}));
  fireEvent.mouseDown(screen.getByRole('tab',{name:'Content'}),{button:0,ctrlKey:false});
  expect(classic()).toHaveValue('Keep this unsaved text');
  expect((await adapter.getEmbedsWorkspace(guildId)).templates.find(item=>item.id===original.id)?.draftPayload).toEqual(savedPayload);
  for(const call of [create,duplicate,update,publish,schedule,send,fetcher]) expect(call).not.toHaveBeenCalled();
});
