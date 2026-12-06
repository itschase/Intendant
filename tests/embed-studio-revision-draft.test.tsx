// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import { EmbedStudioView } from '../src/components/EmbedStudioView';
import { FixturePreviewAdapter } from '../src/fixture/fixture-adapter';
import { buildDashboardPath, parseDashboardUrl } from '../src/lib/routing';

const guildId = '100000000000000001';
const content = () => screen.getByRole('textbox', { name:'Message content above embeds' });
const chooseTab = (name: string|RegExp) => fireEvent.mouseDown(screen.getByRole('tab', { name }), { button:0, ctrlKey:false });
const load = () => screen.getByRole('button', { name:'Load into editor' });

afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

async function open() {
  const adapter = new FixturePreviewAdapter('dual_operator', 'normal');
  const workspace = await adapter.getEmbedsWorkspace(guildId);
  const template=workspace.templates.find(item=>item.revisions.length>0)!;
  expect(template).toBeDefined();
  const newest=template.revisions[0];
  const draftPayload={ content:'Saved draft copy', embeds:[], componentsV2:[], linkButtons:[], attachments:[] };
  workspace.templates=[{ ...template, messageMode:'classic', draftPayload, revisions:[{ ...newest, version:1, messageMode:'classic', payload:{ ...draftPayload, content:'Earlier published copy' }, sampleVars:{ 'server.name':'Earlier server' } }] }];
  const route=parseDashboardUrl(buildDashboardPath({ guildId, tab:'embeds', templateId:template.id }));
  const onUpdateTemplate=vi.fn(async()=>{});
  const onPublishRevision=vi.fn(async()=>{});
  const onPublishToDiscord=vi.fn(async()=>({ok:true}));
  const fetcher=vi.fn(async()=>{throw new Error('Revision loading cannot make a network call.');});
  vi.stubGlobal('fetch',fetcher);
  render(<EmbedStudioView workspace={workspace} error={null} loading={false} mutating={false} selectedTemplateId={route.templateId}
    searchQuery="" showArchived={false} previewWidth="mobile" isFixture botHasAdministrator={true} onSelectTemplate={()=>{}}
    onSearchChange={()=>{}} onShowArchivedChange={()=>{}} onPreviewWidthChange={()=>{}} onRefresh={()=>{}}
    onCreateTemplate={async()=>null} onUpdateTemplate={onUpdateTemplate} onPublishRevision={onPublishRevision}
    onDuplicateTemplate={async()=>{}} onExportTemplate={async()=>null} onPublishToDiscord={onPublishToDiscord}
    onEditPublication={async()=>({ok:true})} onDeletePublication={async()=>{}} onReconcilePublication={async()=>{}}
    onSchedulePublication={async()=>{}} onToggleScheduledJob={async()=>{}} onDeleteScheduledJob={async()=>{}}
    onCreateManagedWebhook={async()=>{}} onVerifyExistingWebhook={async()=>{}} onUploadMedia={async()=>{}} onDeleteMedia={async()=>{}} />);
  return { workspace, onUpdateTemplate, onPublishRevision, onPublishToDiscord, fetcher };
}

it('protects edited content until the user confirms, preserves edits on cancel, and never saves or sends on replacement', async()=>{
  const fixture=await open();
  expect(content()).toHaveValue('Saved draft copy');
  fireEvent.change(content(),{target:{value:'My unsaved changes'}});
  chooseTab(/Revisions/);
  const trigger=load();
  fireEvent.click(trigger);
  const first=await screen.findByRole('alertdialog',{name:'Replace unsaved message edits?'});
  const cancel=within(first).getByRole('button',{name:'Keep editing'});
  expect(cancel).toHaveFocus();
  fireEvent.click(cancel);
  await waitFor(()=>expect(trigger).toHaveFocus());
  chooseTab('Content');
  expect(content()).toHaveValue('My unsaved changes');

  chooseTab(/Revisions/);
  fireEvent.click(load());
  const second=await screen.findByRole('alertdialog',{name:'Replace unsaved message edits?'});
  fireEvent.click(within(second).getByRole('button',{name:'Replace with revision'}));
  expect(await screen.findByText('Revision v1 loaded into the editor. Nothing was saved or published.')).toBeInTheDocument();
  chooseTab('Content');
  expect(content()).toHaveValue('Earlier published copy');
  expect(fixture.workspace.templates[0].draftPayload.content).toBe('Saved draft copy');
  for (const call of [fixture.onUpdateTemplate, fixture.onPublishRevision, fixture.onPublishToDiscord, fixture.fetcher]) {
    expect(call).not.toHaveBeenCalled();
  }
});

it('loads directly when message content is unchanged and retains unsaved template metadata', async()=>{
  await open();
  const heading=screen.getByLabelText('Template name');
  fireEvent.change(heading,{target:{value:'My unsaved name'}});
  chooseTab(/Revisions/);
  fireEvent.click(load());
  expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument();
  chooseTab('Content');
  expect(content()).toHaveValue('Earlier published copy');
  expect(heading).toHaveValue('My unsaved name');
});
