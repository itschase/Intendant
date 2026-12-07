// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import { OperatorReviewView } from '../src/components/OperatorReviewView';
import { writeCampaignBrief, type CampaignBrief } from '../src/lib/campaign-briefs';
import type { GuildIssue } from '../shared/types';

const scope = { guildId: '450000000000000001', accountId: '450000000000009901', isFixture: true };
const brief: CampaignBrief = {
  id: 'local-brief', revision: 1, format: 'event', launchDate: '2027-01-02', notes: 'Private note',
  checks: [], archived: false, bundle: { title: 'Winter event', description: '', primaryId: 'first', links: [
    { id: 'first', platform: 'other', label: '', url: '' },
    { id: 'second', platform: 'other', label: '', url: '' },
  ] },
};
const issue = (guildId = scope.guildId, status: GuildIssue['status'] = 'open') => ({
  id: guildId === scope.guildId ? 'issue_1' : 'other_issue', guildId, status,
  title: guildId === scope.guildId ? 'Missing permission' : 'Another server', severity: 'error', stale: true,
}) as GuildIssue;
const draw = (overrides = {}) => <OperatorReviewView {...scope} issues={[issue(), issue('450000000000000002')]}
  onOpen={vi.fn()} onOpenDiagnostics={vi.fn()} onOpenCampaigns={vi.fn()} {...overrides} />;

afterEach(() => { cleanup(); localStorage.clear(); });

it('combines existing authorized findings with local briefs; does not disclose private notes or fetch', () => {
  expect(writeCampaignBrief(scope, brief, null).status).toBe('saved');
  const open = vi.fn();
  const fetch = vi.fn();
  vi.stubGlobal('fetch', fetch);
  try {
    render(draw({ onOpen: open }));
    expect(screen.getByText('Winter event')).toBeVisible();
    expect(screen.getByText('Last known finding', { exact: false })).toBeVisible();
    expect(screen.queryByText('Another server')).not.toBeInTheDocument();
    expect(screen.queryByText('Private note')).not.toBeInTheDocument();
    const launch = screen.getByRole('button', { name: 'Open Missing permission' });
    launch.focus();
    expect(launch).toHaveFocus();
    fireEvent.click(launch);
    expect(open).toHaveBeenCalledWith(expect.objectContaining({ issueId: 'issue_1', destination: 'issues' }));
    expect(fetch).not.toHaveBeenCalled();
  } finally { vi.unstubAllGlobals(); }
});

it('parks work only for this account and server, restores it and distinguishes unavailable diagnostics', () => {
  expect(writeCampaignBrief(scope, brief, null).status).toBe('saved');
  const owner = render(draw());
  fireEvent.click(screen.getByRole('button', { name: 'Park Winter event' }));
  expect(screen.queryByText('Winter event')).not.toBeInTheDocument();
  expect(screen.getByRole('button', { name: 'Review 1' })).toHaveFocus();
  owner.unmount();
  const second = render(draw());
  fireEvent.click(screen.getByRole('button', { name: 'Later 1' }));
  expect(screen.getByText('Winter event')).toBeVisible();
  fireEvent.click(screen.getByRole('button', { name: 'Return Winter event' }));
  expect(screen.getByText('Nothing set aside.')).toBeVisible();
  second.unmount();
  render(draw({ guildId: '450000000000000002', issues: undefined }));
  expect(screen.queryByText('Winter event')).not.toBeInTheDocument();
  expect(screen.getByText('Diagnostics have not been loaded for this server.')).toBeVisible();
});

it('does not keep a newly reopened finding parked', () => {
  const owner = render(draw());
  fireEvent.click(screen.getByRole('button', { name: 'Park Missing permission' }));
  expect(screen.queryByText('Missing permission')).not.toBeInTheDocument();
  owner.rerender(draw({ issues: [{ ...issue(), status: 'reopened', reopenedAt: '2027-01-03T00:00:00.000Z' }] }));
  expect(screen.getByText('Missing permission')).toBeVisible();
});
