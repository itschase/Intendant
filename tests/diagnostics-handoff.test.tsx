// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest';
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import type { GuildIssue } from '../shared/types';
import IssuesView from '../src/components/IssuesView';
import { FixturePreviewAdapter } from '../src/fixture/fixture-adapter';
import { buildDiagnosticsReport, DIAGNOSTICS_REPORT_LIMIT } from '../src/lib/diagnostics-report';

afterEach(() => { cleanup(); vi.unstubAllGlobals(); });
const guildId = '100000000000000001';
const privateText = 'private-channel https://discord.com/example TOKEN alice';
const issue: GuildIssue = {
  id: 'private-id', guildId, issueKey: 'private-key', ruleKey: 'missing-administrator', targetId: 'private-target',
  severity: 'warning', status: 'open', title: privateText, affectedTarget: privateText, reason: privateText,
  expectedResult: privateText, observedResult: privateText, suggestedFix: privateText,
  evidence: { secret: privateText }, stale: false, firstSeenAt: '', lastSeenAt: '',
  lastVerifiedAt: '2026-12-01T19:42:00Z', acknowledgedAt: null, acknowledgedByUserId: null, resolvedAt: null,
  reopenedAt: null, lastAuditEventId: 'private-audit',
};

it('uses only fixed descriptions and valid timestamps, and caps findings to the authorized server', async () => {
  const detail = await new FixturePreviewAdapter().getGuildDetail(guildId);
  detail.botAccess.summary = privateText;
  detail.botAccess.checkedAt = privateText;
  const body = buildDiagnosticsReport(detail, [
    { ...issue, guildId: 'other-guild' }, { ...issue, ruleKey: '__proto__', lastVerifiedAt: privateText, stale: true },
    ...Array.from({ length: 30 }, (_, index) => ({ ...issue, id: 'private-id-' + index })),
  ], 'failed', true);
  expect(body).toContain('sample data');
  expect(body).toContain('Latest action failed');
  expect(body).toContain('Findings included: ' + DIAGNOSTICS_REPORT_LIMIT);
  expect(body).toContain('Other check');
  expect(body).toContain('Recheck needed');
  expect(body).toContain('Recorded check time (UTC): Not recorded');
  expect(body).toContain('2026-12-01T19:42:00.000Z');
  expect(body).not.toMatch(/Alder|private-|https:|TOKEN|alice|__proto__|100000000000000001/);
});

it('opens from Diagnostics, previews selected findings before download, and makes no external calls', async () => {
  const detail = await new FixturePreviewAdapter().getGuildDetail(guildId);
  detail.issues = [issue, { ...issue, id: 'resolved-id', ruleKey: 'diagnostics-disabled', status: 'resolved' }];
  const fetcher = vi.fn();
  vi.stubGlobal('fetch', fetcher);
  const onRefresh = vi.fn();
  const { rerender } = render(<IssuesView detail={detail} accountId="operator" isFixture isRefreshing={false}
    actionError={null} onRefresh={onRefresh} onOpenSetup={() => {}} onOpenActivity={() => {}} />);
  fireEvent.click(screen.getByRole('button', { name: 'Prepare report' }));
  const modal = screen.getByRole('dialog', { name: 'Diagnostics report' });
  expect((within(modal).getByLabelText('Report preview') as HTMLTextAreaElement).value).toContain('Findings included: 1');
  const optional = within(modal).getByRole('checkbox', { name: /Diagnostics disabled/ });
  expect(optional).not.toBeChecked();
  fireEvent.click(optional);
  const download = within(modal).getByRole('link', { name: 'Download report' });
  expect(download).toHaveAttribute('download', 'intendant-diagnostics.txt');
  const downloaded = decodeURIComponent(download.getAttribute('href')!.split(',')[1]);
  expect(downloaded).toContain('Findings included: 2');
  expect(downloaded).toContain('Diagnostics disabled');
  expect(downloaded).not.toContain(privateText);
  expect(fetcher).not.toHaveBeenCalled();
  expect(onRefresh).not.toHaveBeenCalled();
  rerender(<IssuesView detail={detail} accountId="other" isFixture isRefreshing={false}
    actionError={null} onRefresh={onRefresh} onOpenSetup={() => {}} onOpenActivity={() => {}} />);
  expect(screen.queryByRole('dialog')).toBeNull();
});
