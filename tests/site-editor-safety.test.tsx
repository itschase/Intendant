// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { SitePagesEditor } from '../src/components/SitePagesEditor';
import { FixturePreviewAdapter } from '../src/fixture/fixture-adapter';
import { AdapterError } from '../src/lib/data-adapter';

beforeEach(() => {
  localStorage.clear();
  Element.prototype.scrollIntoView ??= () => {};
  vi.stubGlobal('matchMedia', vi.fn(query => ({ matches: false, media: query, addEventListener: vi.fn(), removeEventListener: vi.fn() })));
});
afterEach(() => { cleanup(); vi.restoreAllMocks(); vi.unstubAllGlobals(); });
const props = (adapter: FixturePreviewAdapter, page: string | null = 'pg_sys_home') => ({ adapter, selectedPageId: page, recoveryScope: 'fixture:owner-a:default', onNavigateAdminPages: vi.fn(), onNavigatePublic: vi.fn() });

it('sends the Worker draft contract and does not mark a prepared release as active', async () => {
  const adapter = new FixturePreviewAdapter('master_admin', 'normal');
  const update = vi.spyOn(adapter, 'updateAdminPage');
  const publish = vi.spyOn(adapter, 'publishAdminRelease');
  render(<SitePagesEditor {...props(adapter)} />);
  await screen.findByRole('button', { name: 'Save draft' });
  // Reordering is keyboard accessible through explicit layer actions.
  fireEvent.click(screen.getAllByRole('button', { name: 'Move block down' })[0]);
  fireEvent.click(screen.getByRole('button', { name: 'Save draft' }));
  await waitFor(() => expect(update).toHaveBeenCalled());
  expect(update.mock.calls[0][1]).toMatchObject({ doc: expect.any(Object), expectedDraftRevision: 1, recordRevision: true });
  expect(update.mock.calls[0][1]).not.toHaveProperty('expectedRevision');
  await waitFor(() => expect(screen.getByRole('button', { name: 'Save draft' })).toBeEnabled());
  fireEvent.click(screen.getByRole('button', { name: 'Prepare page release' }));
  await waitFor(() => expect(publish).toHaveBeenCalled());
  await publish.mock.results[0].value;
  const ws = await adapter.getAdminPagesWorkspace();
  expect(ws.releases[0].status).toBe('prepared');
  expect(ws.liveReleaseId).toBeNull();
});

it('stops release preparation after a failed draft save and preserves the local copy', async () => {
  const adapter = new FixturePreviewAdapter('master_admin', 'normal');
  vi.spyOn(adapter, 'updateAdminPage').mockRejectedValue(new AdapterError(503, 'UNKNOWN', 'Synthetic save outage'));
  const publish = vi.spyOn(adapter, 'publishAdminRelease');
  render(<SitePagesEditor {...props(adapter)} />);
  await screen.findByRole('button', { name: 'Save draft' });
  fireEvent.click(screen.getAllByRole('button', { name: 'Move block down' })[0]);
  fireEvent.click(screen.getByRole('button', { name: 'Prepare page release' }));
  expect(await screen.findByText('Synthetic save outage')).toBeInTheDocument();
  expect(publish).not.toHaveBeenCalled();
  expect(localStorage.getItem('intendant:site-page-draft:fixture:owner-a:default:pg_sys_home')).toContain('blocks');
});

it('publishes the exact saved page from the editor when the publisher is configured', async () => {
  const adapter = new FixturePreviewAdapter('master_admin', 'normal');
  const getWorkspace = adapter.getAdminPagesWorkspace.bind(adapter);
  vi.spyOn(adapter, 'getAdminPagesWorkspace').mockImplementation(async () => ({ ...await getWorkspace(), directPublishingAvailable: true }));
  const publish = vi.spyOn(adapter, 'publishAdminRelease');
  const step = vi.fn().mockResolvedValueOnce({ pending: true, phase: 'preview' })
    .mockResolvedValueOnce({ pending: false, phase: 'live' });
  Object.assign(adapter, { publishAdminPageStep: step });
  render(<SitePagesEditor {...props(adapter)} />);
  await screen.findByRole('button', { name: 'Publish page' });
  fireEvent.click(screen.getAllByRole('button', { name: 'Move block down' })[0]);
  fireEvent.click(screen.getByRole('button', { name: 'Publish page' }));
  await waitFor(() => expect(step).toHaveBeenCalledTimes(2));
  expect(publish).toHaveBeenCalledWith(expect.objectContaining({ pageIds: ['pg_sys_home'], expectedPageDraftRevision: 2 }));
  expect(step.mock.calls[0]).toEqual(step.mock.calls[1]);
});

it('uses the shared keyboard select to create a draft page without publishing it', async () => {
  const adapter = new FixturePreviewAdapter('master_admin', 'normal');
  const create = vi.spyOn(adapter, 'createAdminPage');
  render(<SitePagesEditor {...props(adapter, null)} />);
  fireEvent.click(await screen.findByRole('button', { name: 'New page' }));
  const dialog = within(await screen.findByRole('dialog'));
  expect(dialog.getByRole('combobox', { name: 'Starter template' })).toBeInTheDocument();
  fireEvent.click(dialog.getByRole('button', { name: 'Create draft' }));
  await waitFor(() => expect(create).toHaveBeenCalledWith(expect.objectContaining({ template: 'blank', slug: '/guide' })));
  expect((await adapter.getAdminPagesWorkspace()).liveReleaseId).toBeNull();
});

it('does not recover another account’s device copy', async () => {
  const adapter = new FixturePreviewAdapter('master_admin', 'normal');
  const page = (await adapter.getAdminPageDetail('pg_sys_home')).page;
  localStorage.setItem('intendant:site-page-draft:fixture:owner-b:default:pg_sys_home', JSON.stringify({ baseRevision: 1, doc: { ...page.draftDoc, title: 'Other account private draft' } }));
  render(<SitePagesEditor {...props(adapter)} />);
  await screen.findByRole('button', { name: 'Save draft' });
  expect(screen.queryByText('Unsaved local draft found')).not.toBeInTheDocument();
  expect(screen.queryByText('Other account private draft')).not.toBeInTheDocument();
});
