
// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest';
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import { CampaignBriefsView } from '../src/components/CampaignBriefsView';
import { readCampaignBriefs, writeCampaignBrief, type CampaignBrief } from '../src/lib/campaign-briefs';
import { CAMPAIGN_HANDOFF_BYTES, exportCampaignHandoff, importCampaignHandoff } from '../src/lib/campaign-handoff';

const scope = { guildId: '450000000000000001', accountId: '450000000000009901', isFixture: true };
const existing: CampaignBrief = {
  id: 'original', revision: 1, format: 'launch', launchDate: '2028-02-29', notes: 'Private note text',
  checks: ['destination'], archived: false,
  bundle: { title: 'Release for review', description: 'Message draft', primaryId: 'ig', links: [
    { id: 'yt', platform: 'youtube', label: 'Release', url: 'https://youtu.be/first' },
    { id: 'ig', platform: 'instagram', label: 'Main link', url: 'https://www.instagram.com/reel/second/' },
  ] },
};

function openFile(json: string, filename = 'brief.json') {
  const file = new File([json], filename, { type: 'application/json' });
  Object.defineProperty(file, 'text', { value: async () => json });
  fireEvent.change(screen.getByLabelText('Campaign brief file (.json)'), { target: { files: [file] } });
}

afterEach(() => { cleanup(); localStorage.clear(); vi.unstubAllGlobals(); });

it('exports only reviewed fields, with private notes opt-in for each download', () => {
  writeCampaignBrief(scope, existing, null);
  render(<CampaignBriefsView {...scope} />);
  fireEvent.click(screen.getByRole('button', { name: /Release for review/ }));
  fireEvent.click(screen.getByRole('button', { name: 'Export brief' }));
  const readDownload = () => decodeURIComponent(screen.getByRole('link', { name: 'Download brief' }).getAttribute('href')!.split(',')[1]);
  const publicPayload = readDownload();
  expect(JSON.parse(publicPayload).brief).toMatchObject({ title: existing.bundle.title, targetDate: existing.launchDate, primary: 1 });
  for (const value of [existing.notes, existing.id, 'destination', scope.accountId, scope.guildId]) {
    expect(publicPayload).not.toContain(value);
  }
  fireEvent.click(screen.getByRole('checkbox', { name: 'Include private notes' }));
  expect(readDownload()).toContain(existing.notes);
  fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));
  fireEvent.click(screen.getByRole('button', { name: 'Export brief' }));
  expect(readDownload()).not.toContain(existing.notes);
});

it('previews a same-title brief, protects unsaved edits and only writes a separate brief on save', async () => {
  const network = vi.fn();
  vi.stubGlobal('fetch', network);
  writeCampaignBrief(scope, existing, null);
  render(<CampaignBriefsView {...scope} />);
  fireEvent.click(screen.getByRole('button', { name: /Release for review/ }));
  fireEvent.change(screen.getByLabelText('Campaign title'), { target: { value: 'Unsaved edits' } });
  const load = async () => {
    fireEvent.click(screen.getByRole('button', { name: 'Import brief' }));
    openFile(exportCampaignHandoff({ ...existing, archived: true }, true));
    const preview = await screen.findByRole('region', { name: 'Import preview' });
    expect(preview).toHaveTextContent('Main link · Instagram (primary)');
    expect(preview).toHaveTextContent('Private notes included');
    expect(readCampaignBriefs(scope)).toEqual([existing]);
    fireEvent.click(screen.getByRole('button', { name: 'Open as new draft' }));
  };
  await load();
  fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Keep editing' }));
  expect(screen.getByLabelText('Campaign title')).toHaveValue('Unsaved edits');
  await load();
  fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Discard edits' }));
  expect(screen.getByLabelText('Campaign title')).toHaveValue(existing.bundle.title);
  expect(readCampaignBriefs(scope)).toEqual([existing]);
  fireEvent.click(screen.getByRole('button', { name: 'Save brief' }));
  const [imported, source] = readCampaignBriefs(scope)!;
  expect(source).toEqual(existing);
  expect(imported.id).not.toBe(existing.id);
  expect(imported.bundle.primaryId).not.toBe(existing.bundle.primaryId);
  expect(imported.bundle.links.find(link => link.id === imported.bundle.primaryId)?.label).toBe('Main link');
  expect(imported).toMatchObject({ archived: false, checks: [], notes: existing.notes, launchDate: existing.launchDate });
  expect(network).not.toHaveBeenCalled();
});

it('rejects malformed, unsafe, wrong-version and oversized handoffs without a storage write', async () => {
  render(<CampaignBriefsView {...scope} />);
  fireEvent.click(screen.getByRole('button', { name: 'Import brief' }));
  openFile('invalid');
  expect(await screen.findByText('This file is not a valid Intendant campaign brief.')).toBeVisible();
  expect(screen.getByRole('button', { name: 'Open as new draft' })).toBeDisabled();
  openFile('x'.repeat(CAMPAIGN_HANDOFF_BYTES + 1));
  expect(screen.getByText(/file is too large/)).toBeVisible();
  const payload = JSON.parse(exportCampaignHandoff(existing, false));
  expect(importCampaignHandoff(JSON.stringify({ ...payload, version: 2 }))).toBeNull();
  payload.brief.links[0].url = 'javascript:alert(1)';
  expect(importCampaignHandoff(JSON.stringify(payload))).toBeNull();
  expect(readCampaignBriefs(scope)).toEqual([]);
});
