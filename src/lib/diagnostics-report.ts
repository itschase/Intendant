import type { GuildDetail, GuildIssue, IssueLifecycleStatus, IssueSeverity } from '../../shared/types';

export const DIAGNOSTICS_REPORT_LIMIT = 20;
const CHECKS = new Map<string, { title: string; next: string }>([
  ['bot-not-installed', { title: 'Bot installation', next: 'Check whether Intendant is installed in the server.' }],
  ['missing-administrator', { title: 'Bot permissions', next: 'Review the Intendant role permissions in Discord.' }],
  ['bot-role-not-first', { title: 'Bot role position', next: 'Check whether the bot role is above the roles it needs to manage.' }],
  ['bot-role-unverified', { title: 'Bot role position unverified', next: 'Run the check again or ask the server owner to confirm the role position.' }],
  ['diagnostics-disabled', { title: 'Diagnostics disabled', next: 'Review the Diagnostics setting in Setup.' }],
]);
const fallback = { title: 'Other check', next: 'Open the finding in Diagnostics for details.' };
const STATUS: Record<IssueLifecycleStatus, string> = { open: 'Open', reopened: 'Reopened', acknowledged: 'Acknowledged', resolved: 'Resolved' };
const SEVERITY: Record<IssueSeverity, string> = { error: 'Action needed', warning: 'Needs attention', unknown: 'Unverified' };

function timestamp(raw: string | null | undefined, fixture = false): string {
  const value = fixture ? raw?.replace(/ \(simulated\)$/, '') : raw;
  // Accept ISO timestamps only; no arbitrary strings enter the shareable file.
  if (!value || !/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d(?:\.\d{1,9})?Z$/.test(value)) return 'Not recorded';
  const date = new Date(value);
  return Number.isFinite(date.valueOf()) ? date.toISOString() : 'Not recorded';
}

export function summarizeDiagnosticFinding(issue: GuildIssue, fixture = false) {
  const check = CHECKS.get(issue.ruleKey) ?? fallback;
  return {
    title: check.title,
    status: STATUS[issue.status] ?? 'Unverified',
    severity: SEVERITY[issue.severity] ?? 'Unverified',
    verifiedAt: timestamp(issue.lastVerifiedAt, fixture),
    freshness: issue.stale ? 'Recheck needed' : issue.lastVerifiedAt ? 'Last recorded result' : 'Not verified',
    next: issue.stale ? 'Run the check again before making changes.' : issue.status === 'resolved' ? 'No action recorded.' : check.next,
  };
}

export function buildDiagnosticsReport(detail: GuildDetail, issues: readonly GuildIssue[], state: 'refreshing' | 'failed' | 'loaded', fixture = false) {
  const install = detail.botAccess.installationStatus;
  const access = detail.botAccess.hasAdministratorGrant;
  const rows = issues.filter(issue => issue.guildId === detail.guild.id).slice(0, DIAGNOSTICS_REPORT_LIMIT);
  return [
    fixture ? 'Intendant Diagnostics report (sample data)' : 'Intendant Diagnostics report',
    'Check: ' + (state === 'refreshing' ? 'In progress. Showing earlier results.' : state === 'failed' ? 'Latest action failed. Showing earlier results.' : 'Snapshot of the last loaded results.'),
    'Recorded check time (UTC): ' + timestamp(detail.botAccess.checkedAt, fixture),
    'Last successful check (UTC): ' + timestamp(detail.botAccess.lastSuccessfulCheckAt, fixture),
    'Installation: ' + (install === 'installed' ? 'Installed' : install === 'not_installed' ? 'Not installed' : 'Not verified'),
    'Administrator permission: ' + (access === true ? 'Recorded' : access === false ? 'Not granted' : 'Not verified'),
    'Findings included: ' + rows.length,
    ...(rows.length ? [] : ['No findings selected. This does not confirm that delivery works.']),
    ...rows.flatMap((issue, index) => {
      const row = summarizeDiagnosticFinding(issue, fixture);
      return ['', (index + 1) + '. ' + row.title, '   ' + row.severity + ' / ' + row.status + ' / ' + row.freshness,
        '   Last verified (UTC): ' + row.verifiedAt, '   Next step: ' + row.next];
    }),
    '',
    'Server names, Discord IDs, audit details and message contents are not included.',
    'This report does not test Discord message delivery.',
    '',
  ].join('\r\n');
}
