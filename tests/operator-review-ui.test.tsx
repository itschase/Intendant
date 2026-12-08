// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import { OperatorReviewView } from '../src/components/OperatorReviewView';
import { writeCampaignBrief, type CampaignBrief } from '../src/lib/campaign-briefs';
import { localReviewDay, reviewItems } from '../src/lib/operator-review';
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

it('orders only valid local-calendar targets and keeps stale errors out of urgent work', () => {
  const urgent = { ...issue(), id: 'fresh_error', stale: false };
  const later = { ...brief, id: 'within-week', launchDate: '2027-01-09' };
  const invalid = { ...brief, id: 'invalid', launchDate: '2027-02-29' };
  const overdue = { ...brief, id: 'overdue', launchDate: '2026-12-31' };
  const rows = reviewItems(scope.guildId, [issue(), urgent], [brief, later, invalid, overdue], '2027-01-02');
  expect(rows.map(row => [row.id, row.group, row.timing])).toEqual([
    ['issue:fresh_error', 'now', undefined],
    ['campaign:overdue', 'now', 'Target date passed'],
    ['campaign:local-brief', 'now', 'Due today'],
    ['campaign:within-week', 'upcoming', undefined],
    ['issue:issue_1', 'verify', undefined],
    ['campaign:invalid', 'planned', undefined],
  ]);
  expect(rows.at(-1)?.date).toBeUndefined();
  expect(localReviewDay(new Date(2027, 0, 2, 23, 59))).toBe('2027-01-02');
});

it('filters Review and Later without changing totals or hiding stale findings permanently', () => {
  expect(writeCampaignBrief(scope, brief, null).status).toBe('saved');
  render(draw());
  expect(screen.getByRole('heading', { name: 'Verify in Diagnostics' })).toBeVisible();
  const filter = screen.getByRole('button', { name: 'Campaign briefs' });
  fireEvent.click(filter);
  expect(filter).toHaveAttribute('aria-pressed', 'true');
  expect(screen.queryByText('Missing permission')).not.toBeInTheDocument();
  expect(screen.getByRole('button', { name: 'Review 2' })).toBeVisible();
  fireEvent.click(screen.getByRole('button', { name: 'Park Winter event' }));
  expect(screen.getByText('No items match this source.')).toBeVisible();
  fireEvent.click(screen.getByRole('button', { name: 'Later 1' }));
  expect(screen.getByText('Winter event')).toBeVisible();
  fireEvent.click(screen.getByRole('button', { name: /^Diagnostics$/ }));
  fireEvent.click(screen.getByRole('button', { name: 'Show all sources' }));
  expect(screen.getByRole('button', { name: 'All sources' })).toHaveFocus();
  expect(screen.getByText('Winter event')).toBeVisible();
});

it('starts a reusable runbook from Review Queue and keeps progress local to the account and server', () => {
  const network = vi.fn();
  vi.stubGlobal('fetch', network);
  try {
    const view = render(draw());
    fireEvent.click(screen.getByRole('button', { name: 'Runbooks' }));
    expect(screen.queryByRole('button', { name: 'Open Missing permission' })).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Prepare a Discord post' }));
    const name = screen.getByRole('textbox', { name: 'Runbook name' });
    expect(name).toHaveValue('Prepare a Discord post');
    fireEvent.change(name, { target: { value: 'Release checklist' } });
    fireEvent.click(screen.getByRole('button', { name: 'Save runbook' }));
    const step = screen.getByRole('checkbox', { name: 'Check the destination channel' });
    fireEvent.click(step);
    expect(step).toBeChecked();
    expect(screen.getByRole('button', { name: 'Release checklist 1/4 done' })).toBeVisible();

    view.rerender(draw({ accountId: '450000000000009902' }));
    expect(screen.queryByRole('button', { name: /Release checklist/ })).toBeNull();
    view.rerender(draw({ guildId: '450000000000000002' }));
    expect(screen.queryByRole('button', { name: /Release checklist/ })).toBeNull();
    view.rerender(draw());
    fireEvent.click(screen.getByRole('button', { name: 'Release checklist 1/4 done' }));
    expect(screen.getByRole('checkbox', { name: 'Check the destination channel' })).toBeChecked();
    expect(network).not.toHaveBeenCalled();
  } finally { vi.unstubAllGlobals(); }
});

it('keeps a custom draft while moving within Review Queue and can repeat a completed checklist', () => {
  render(draw());
  fireEvent.click(screen.getByRole('button', { name: 'Runbooks' }));
  fireEvent.click(screen.getByRole('button', { name: 'New runbook' }));
  fireEvent.change(screen.getByRole('textbox', { name: 'Runbook name' }), { target: { value: 'Setup pass' } });
  const steps = screen.getByRole('textbox', { name: 'Steps (one per line)' });
  fireEvent.change(steps, { target: { value: 'First step\nFirst step' } });
  fireEvent.click(screen.getByRole('button', { name: 'Save runbook' }));
  expect(screen.getByRole('alert')).toHaveTextContent('Each step needs a different name.');
  fireEvent.change(steps, { target: { value: 'First step\nSecond step' } });
  fireEvent.click(screen.getByRole('button', { name: 'Review 1' }));
  fireEvent.click(screen.getByRole('button', { name: 'Runbooks' }));
  expect(screen.getByRole('textbox', { name: 'Runbook name' })).toHaveValue('Setup pass');
  fireEvent.click(screen.getByRole('button', { name: 'Save runbook' }));
  fireEvent.click(screen.getByRole('checkbox', { name: 'First step' }));
  fireEvent.click(screen.getByRole('checkbox', { name: 'Second step' }));
  fireEvent.click(screen.getByRole('button', { name: 'Run again' }));
  expect(screen.getByRole('checkbox', { name: 'First step' })).not.toBeChecked();
  expect(screen.getByRole('checkbox', { name: 'Second step' })).not.toBeChecked();
  fireEvent.click(screen.getByRole('button', { name: 'Remove' }));
  fireEvent.click(screen.getByRole('button', { name: 'Keep runbook' }));
  expect(screen.getByRole('button', { name: 'Setup pass 0/2 done' })).toBeVisible();
});
