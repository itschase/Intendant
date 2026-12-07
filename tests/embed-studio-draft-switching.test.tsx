// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { useState } from 'react';
import { afterEach, beforeAll, expect, it, vi } from 'vitest';
import { EmbedStudioView } from '../src/components/EmbedStudioView';
import { FixturePreviewAdapter } from '../src/fixture/fixture-adapter';
import { studioCollectionsKey } from '../src/lib/studio-template-collections';
import type { EmbedsWorkspaceResponse } from '../shared/types';

const guildId='100000000000000001';
const content=()=>screen.getByRole('textbox',{name:'Message content above embeds'});
const title=()=>screen.getByRole('textbox',{name:'Template name'});
const template=(name:string)=>screen.getByRole('button',{name:new RegExp("^"+name)});
beforeAll(()=>{Object.defineProperty(HTMLElement.prototype,'scrollIntoView',{configurable:true,value:()=>undefined});});
afterEach(()=>{cleanup();vi.unstubAllGlobals();window.localStorage.clear();});

async function open() {
  const adapter=new FixturePreviewAdapter('dual_operator','normal');
  const workspace=await adapter.getEmbedsWorkspace(guildId);
  const source=workspace.templates[0];
  const make=(id:string,name:string,content:string):typeof source=>({ ...source,id,name,messageMode:'classic',
    draftPayload:{content,embeds:[],linkButtons:[],attachments:[],componentsV2:[]},draftSampleVars:{} });
  workspace.templates=[
    {...make('first','First template','Saved first'),updatedAt:'2026-12-06T05:00:00Z',description:'Weekly creator roundup',category:'announcement'},
    {...make('second','Second template','Saved second'),updatedAt:'2026-12-06T06:00:00Z',description:'Latest social posts',publishedVersion:0,category:'creator_activity'},
  ];
  const onUpdateTemplate=vi.fn();
  const onPublishRevision=vi.fn(async()=>{});
  const onPublishToDiscord=vi.fn(async()=>({ok:true}));
  const fetcher=vi.fn(async()=>{throw new Error('Template switching may not make a network call.');});
  vi.stubGlobal('fetch',fetcher);
  function Harness({accountId}:{accountId?: string}) {
    const [selectedTemplateId,setSelectedTemplateId]=useState<string|null>('first');
    const [query,setQuery]=useState('');
    const [archived,setArchived]=useState(false);
    const [data,setData]=useState<EmbedsWorkspaceResponse>(workspace);
    return <EmbedStudioView accountId={accountId} workspace={data} selectedTemplateId={selectedTemplateId} onSelectTemplate={setSelectedTemplateId}
      error={null} loading={false} mutating={false} searchQuery={query} showArchived={archived} previewWidth="mobile" isFixture botHasAdministrator={true}
      onSearchChange={setQuery} onShowArchivedChange={setArchived} onPreviewWidthChange={()=>{}} onRefresh={()=>{
        setData(prev=>({ ...prev,templates:prev.templates.map(row=>row.id==='first'
          ?{ ...row,draftPayload:{ ...row.draftPayload,content:'Newer server draft' },updatedAt:'2026-12-06T08:00:00Z' }:row) }));
      }}
      onCreateTemplate={async()=>null} onUpdateTemplate={async(id,patch)=>{
        onUpdateTemplate(id,patch);
        setData(prev=>({ ...prev,templates:prev.templates.map(row=>row.id===id?{...row,...patch,draftPayload:{...(patch.draftPayload??row.draftPayload),content:'Saved through existing action'},updatedAt:'2026-12-06T07:00:00Z'}:row) }));
      }} onPublishRevision={onPublishRevision} onDuplicateTemplate={async()=>{}} onExportTemplate={async()=>null} onPublishToDiscord={onPublishToDiscord}
      onEditPublication={async()=>({ok:true})} onDeletePublication={async()=>{}} onReconcilePublication={async()=>{}}
      onSchedulePublication={async()=>{}} onToggleScheduledJob={async()=>{}} onDeleteScheduledJob={async()=>{}}
      onCreateManagedWebhook={async()=>{}} onVerifyExistingWebhook={async()=>{}} onUploadMedia={async()=>{}} onDeleteMedia={async()=>{}} />;
  }
  const mount=(accountId?:string)=>render(<Harness accountId={accountId}/>);
  return {mount,fetcher,onUpdateTemplate,onPublishRevision,onPublishToDiscord};
}

it('preserves each unsaved studio draft independently when switching templates and never saves or sends',async()=>{
  const {mount,fetcher,onUpdateTemplate,onPublishRevision,onPublishToDiscord}=await open();
  mount();
  expect(content()).toHaveValue('Saved first');
  fireEvent.change(title(),{target:{value:'Renamed first'}});
  fireEvent.change(content(),{target:{value:'Working first copy'}});
  fireEvent.click(template('Second template'));
  expect(content()).toHaveValue('Saved second');
  fireEvent.change(content(),{target:{value:'Working second copy'}});
  fireEvent.click(template('First template'));
  expect(content()).toHaveValue('Working first copy');
  expect(template('First template')).toHaveAttribute('aria-pressed','true');
  expect(screen.getByText(/Unsaved changes. Switching templates keeps this draft/)).toBeInTheDocument();
  expect(title()).toHaveValue('Renamed first');
  fireEvent.click(template('Second template'));
  expect(content()).toHaveValue('Working second copy');
  for(const call of [fetcher,onUpdateTemplate,onPublishRevision,onPublishToDiscord]) expect(call).not.toHaveBeenCalled();
});

it('uses the latest saved version without discarding another template’s work, and does not persist edits after closing Studio',async()=>{
  const {mount,onUpdateTemplate}=await open();
  const studio=mount();
  fireEvent.change(content(),{target:{value:'First before save'}});
  fireEvent.click(template('Second template'));
  fireEvent.change(content(),{target:{value:'Keep second draft'}});
  fireEvent.click(template('First template'));
  fireEvent.click(screen.getByRole('button',{name:'Save draft'}));
  expect(await screen.findByDisplayValue('Saved through existing action')).toBeInTheDocument();
  expect(screen.getByText('No unsaved changes.')).toBeInTheDocument();
  expect(onUpdateTemplate).toHaveBeenCalledTimes(1);
  fireEvent.click(template('Second template'));
  expect(content()).toHaveValue('Keep second draft');
  studio.unmount();
  mount();
  fireEvent.click(template('Second template'));
  expect(content()).toHaveValue('Saved second');
});
it('does not overlay edits from an earlier saved version on a newer server draft',async()=>{
  const {mount,onUpdateTemplate}=await open();
  mount();
  fireEvent.change(content(),{target:{value:'Edited against old version'}});
  fireEvent.click(template('Second template'));
  fireEvent.click(screen.getByRole('button',{name:'Refresh'}));
  fireEvent.click(template('First template'));
  expect(content()).toHaveValue('Newer server draft');
  expect(screen.getByText('No unsaved changes.')).toBeInTheDocument();
  expect(onUpdateTemplate).not.toHaveBeenCalled();
});
const unloadPrevented=()=>{
  const event=new Event('beforeunload',{cancelable:true});
  window.dispatchEvent(event);
  return event.defaultPrevented;
};

it('warns before browser unload for active or inactive dirty drafts and removes the warning after edits are reverted',async()=>{
  const {mount}=await open();
  const studio=mount();
  expect(unloadPrevented()).toBe(false);
  fireEvent.change(content(),{target:{value:'First in progress'}});
  expect(unloadPrevented()).toBe(true);
  fireEvent.click(template('Second template'));
  expect(content()).toHaveValue('Saved second');
  expect(unloadPrevented()).toBe(true);
  fireEvent.click(template('First template'));
  fireEvent.change(content(),{target:{value:'Saved first'}});
  expect(unloadPrevented()).toBe(false);
  fireEvent.change(content(),{target:{value:'Another edit'}});
  expect(unloadPrevented()).toBe(true);
  studio.unmount();
  expect(unloadPrevented()).toBe(false);
});

it('finds drafts hidden by a library filter and discards only the selected local work after confirmation',async()=>{
  const {mount,fetcher,onUpdateTemplate,onPublishRevision,onPublishToDiscord}=await open();
  mount();
  fireEvent.change(content(),{target:{value:'Working first'}});
  fireEvent.click(template('Second template'));
  fireEvent.change(content(),{target:{value:'Working second'}});
  fireEvent.change(screen.getByRole('textbox',{name:'Search templates'}),{target:{value:'nothing-matches'}});
  expect(screen.getByText(/No templates match/)).toBeInTheDocument();
  const tray=within(screen.getByRole('region',{name:'Unsaved drafts'}));
  expect(tray.getByRole('status')).toHaveTextContent('2 unsaved drafts');
  fireEvent.click(tray.getByRole('button',{name:'Resume draft: First template'}));
  await waitFor(()=>expect(title()).toHaveFocus());
  expect(content()).toHaveValue('Working first');

  let draftTray=within(screen.getByRole('region',{name:'Unsaved drafts'}));
  const trigger=draftTray.getByRole('button',{name:'Discard edits: Second template'});
  fireEvent.click(trigger);
  let confirm=within(await screen.findByRole('alertdialog',{name:'Discard unsaved draft changes?'}));
  expect(confirm.getByRole('button',{name:'Keep edits'})).toHaveFocus();
  fireEvent.click(confirm.getByRole('button',{name:'Keep edits'}));
  await waitFor(()=>expect(trigger).toHaveFocus());
  expect(draftTray.getByRole('status')).toHaveTextContent('2 unsaved drafts');

  fireEvent.click(trigger);
  confirm=within(await screen.findByRole('alertdialog',{name:'Discard unsaved draft changes?'}));
  fireEvent.click(confirm.getByRole('button',{name:'Discard local edits'}));
  draftTray=within(screen.getByRole('region',{name:'Unsaved drafts'}));
  expect(draftTray.getByRole('status')).toHaveTextContent('1 unsaved draft');
  expect(content()).toHaveValue('Working first');
  expect(unloadPrevented()).toBe(true);
  fireEvent.change(screen.getByRole('textbox',{name:'Search templates'}),{target:{value:''}});
  fireEvent.click(template('Second template'));
  expect(content()).toHaveValue('Saved second');
  for(const call of [fetcher,onUpdateTemplate,onPublishRevision,onPublishToDiscord]) expect(call).not.toHaveBeenCalled();
});
it('finds and sorts saved templates while filters never switch the open draft',async()=>{
  const {mount,fetcher,onUpdateTemplate,onPublishToDiscord}=await open();
  mount();
  const group=()=>within(screen.getByRole('group',{name:'Saved templates'}));
  expect(group().getAllByRole('button')[0]).toHaveTextContent('Second template');
  const sort=screen.getByRole('combobox',{name:'Sort templates'});
  fireEvent.keyDown(sort,{key:'Enter'});
  fireEvent.click(await screen.findByRole('option',{name:'Name A to Z'}));
  expect(group().getAllByRole('button')[0]).toHaveTextContent('First template');
  fireEvent.change(content(),{target:{value:'Keep the current draft'}});
  const search=screen.getByRole('textbox',{name:'Search templates'});
  fireEvent.change(search,{target:{value:'activity social'}});
  expect(group().getAllByRole('button')).toHaveLength(1);
  expect(group().getByRole('button',{name:/Second template/})).toBeVisible();
  expect(screen.getByText(/Still editing First template/)).toBeVisible();
  expect(content()).toHaveValue('Keep the current draft');
  const publication=screen.getByRole('combobox',{name:'Filter templates by publication'});
  fireEvent.keyDown(publication,{key:'Enter'});
  fireEvent.click(await screen.findByRole('option',{name:'Published'}));
  expect(screen.getByText(/No templates match/)).toBeVisible();
  fireEvent.click(screen.getByRole('button',{name:'Clear filters'}));
  expect(group().getAllByRole('button')).toHaveLength(2);
  expect(content()).toHaveValue('Keep the current draft');
  for (const call of [fetcher,onUpdateTemplate,onPublishToDiscord]) expect(call).not.toHaveBeenCalled();
});

it('copies saved content into Compose and requires permission before replacing existing work',async()=>{
  const {mount,fetcher,onUpdateTemplate,onPublishToDiscord}=await open();
  mount();
  fireEvent.change(content(),{target:{value:'Local edit not copied'}});
  fireEvent.click(screen.getByRole('button',{name:'Use saved template in Compose'}));
  expect(content()).toHaveValue('Saved first');
  fireEvent.change(content(),{target:{value:'Compose copy I am editing'}});
  fireEvent.click(screen.getByRole('button',{name:'Browse saved templates'}));
  expect(content()).toHaveValue('Local edit not copied');
  fireEvent.click(template('Second template'));
  fireEvent.click(screen.getByRole('button',{name:'Use saved template in Compose'}));
  const confirm=await screen.findByRole('alertdialog',{name:'Replace the current Compose draft?'});
  fireEvent.click(within(confirm).getByRole('button',{name:'Keep editing'}));
  fireEvent.click(screen.getByRole('button',{name:/^Compose$/}));
  expect(content()).toHaveValue('Compose copy I am editing');
  fireEvent.click(screen.getByRole('button',{name:'Browse saved templates'}));
  fireEvent.click(screen.getByRole('button',{name:'Use saved template in Compose'}));
  fireEvent.click(within(await screen.findByRole('alertdialog')).getByRole('button',{name:'Replace Compose draft'}));
  expect(content()).toHaveValue('Saved second');
  for (const call of [fetcher,onUpdateTemplate,onPublishToDiscord]) expect(call).not.toHaveBeenCalled();
});

it('organizes saved templates in a personal collection without changing the open draft or writing to Discord', async()=>{
  const {mount,fetcher,onUpdateTemplate,onPublishRevision,onPublishToDiscord}=await open();
  const studio=mount('operator-a');
  fireEvent.change(content(),{target:{value:'In progress, not in the collection'}});
  fireEvent.click(screen.getByRole('button',{name:'Template collections'}));
  const dialog=within(screen.getByRole('dialog',{name:'Template collections'}));
  fireEvent.change(dialog.getByRole('textbox',{name:'Collection name'}),{target:{value:'  Creator   launch  '}});
  fireEvent.click(dialog.getByRole('button',{name:'Create collection'}));
  fireEvent.click(dialog.getByRole('checkbox',{name:'Second template'}));
  expect(dialog.getByRole('checkbox',{name:'Second template'})).toBeChecked();
  fireEvent.click(dialog.getByRole('button',{name:'Close'}));
  const library=within(screen.getByRole('group',{name:'Saved templates'}));
  expect(library.queryByRole('button',{name:/First template/})).not.toBeInTheDocument();
  expect(library.getByRole('button',{name:/Second template/})).toBeVisible();
  expect(content()).toHaveValue('In progress, not in the collection');
  expect(screen.getByText(/The open template is outside these filters/)).toBeVisible();
  const raw=window.localStorage.getItem(studioCollectionsKey('operator-a',guildId,true)!);
  expect(JSON.parse(raw!)).toMatchObject([{name:'Creator launch',templateIds:['second']}]);
  expect(raw).not.toContain('In progress');
  for(const call of [fetcher,onUpdateTemplate,onPublishRevision,onPublishToDiscord]) expect(call).not.toHaveBeenCalled();
  studio.unmount();

  const other=mount('operator-b');
  expect(screen.queryByRole('combobox',{name:'Filter by template collection'})).not.toBeInTheDocument();
  other.unmount();

  mount('operator-a');
  const filter=screen.getByRole('combobox',{name:'Filter by template collection'});
  fireEvent.keyDown(filter,{key:'Enter'});
  fireEvent.click(await screen.findByRole('option',{name:'Creator launch'}));
  expect(screen.getByRole('button',{name:/Second template/})).toBeVisible();
  fireEvent.click(screen.getByRole('button',{name:'Template collections'}));
  const manage=within(screen.getByRole('dialog',{name:'Template collections'}));
  fireEvent.change(manage.getByRole('textbox',{name:'Collection name'}),{target:{value:'Launches'}});
  fireEvent.click(manage.getByRole('button',{name:'Save name'}));
  expect(manage.getByDisplayValue('Launches')).toBeVisible();
  fireEvent.click(manage.getByRole('button',{name:'Remove collection'}));
  const confirm=within(screen.getByRole('alertdialog',{name:'Remove this collection?'}));
  fireEvent.click(confirm.getByRole('button',{name:'Remove collection'}));
  fireEvent.click(manage.getByRole('button',{name:'Close'}));
  expect(screen.getByRole('button',{name:/First template/})).toBeVisible();
  expect(screen.getByRole('button',{name:/Second template/})).toBeVisible();
  expect(window.localStorage.getItem(studioCollectionsKey('operator-a',guildId,true)!)).toBeNull();
});
