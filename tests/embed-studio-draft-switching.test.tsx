// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { useState } from 'react';
import { afterEach, expect, it, vi } from 'vitest';
import { EmbedStudioView } from '../src/components/EmbedStudioView';
import { FixturePreviewAdapter } from '../src/fixture/fixture-adapter';
import type { EmbedsWorkspaceResponse } from '../shared/types';

const guildId='100000000000000001';
const content=()=>screen.getByRole('textbox',{name:'Message content above embeds'});
const title=()=>screen.getByRole('textbox',{name:'Template name'});
const template=(name:string)=>screen.getByRole('button',{name:new RegExp(name)});
afterEach(()=>{cleanup();vi.unstubAllGlobals();});

async function open() {
  const adapter=new FixturePreviewAdapter('dual_operator','normal');
  const workspace=await adapter.getEmbedsWorkspace(guildId);
  const source=workspace.templates[0];
  const make=(id:string,name:string,content:string):typeof source=>({ ...source,id,name,messageMode:'classic',
    draftPayload:{content,embeds:[],linkButtons:[],attachments:[],componentsV2:[]},draftSampleVars:{} });
  workspace.templates=[make('first','First template','Saved first'),make('second','Second template','Saved second')];
  const onUpdateTemplate=vi.fn();
  const onPublishRevision=vi.fn(async()=>{});
  const onPublishToDiscord=vi.fn(async()=>({ok:true}));
  const fetcher=vi.fn(async()=>{throw new Error('Template switching may not make a network call.');});
  vi.stubGlobal('fetch',fetcher);
  function Harness() {
    const [selectedTemplateId,setSelectedTemplateId]=useState<string|null>('first');
    const [data,setData]=useState<EmbedsWorkspaceResponse>(workspace);
    return <EmbedStudioView workspace={data} selectedTemplateId={selectedTemplateId} onSelectTemplate={setSelectedTemplateId}
      error={null} loading={false} mutating={false} searchQuery="" showArchived={false} previewWidth="mobile" isFixture botHasAdministrator={true}
      onSearchChange={()=>{}} onShowArchivedChange={()=>{}} onPreviewWidthChange={()=>{}} onRefresh={()=>{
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
  const mount=()=>render(<Harness/>);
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