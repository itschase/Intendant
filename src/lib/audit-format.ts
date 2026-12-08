import type { AuditRecord } from '../../shared/types';
import type { StatusTone } from '@/components/StatusBadge';

export function outcomeToTone(outcome: AuditRecord['outcome']): StatusTone {
  switch (outcome) {
    case 'ok':
      return 'success';
    case 'missing_permissions':
    case 'disabled':
      return 'warning';
    case 'denied':
    case 'not_installed':
      return 'danger';
    case 'unavailable':
    case 'unknown':
    default:
      return 'unknown';
  }
}

export function outcomeLabel(outcome: AuditRecord['outcome']): string {
  switch (outcome) {
    case 'ok':
      return 'Passed';
    case 'missing_permissions':
      return 'Missing permissions';
    case 'not_installed':
      return 'Not installed';
    case 'disabled':
      return 'Diagnostics off';
    case 'denied':
      return 'Denied';
    case 'unavailable':
      return 'Unavailable';
    case 'unknown':
    default:
      return 'Unknown';
  }
}

export function formatActionLabel(action: string): string {
  switch (action) {
    case 'intendant.check':
      return 'Slash command check (/intendant check)';
    case 'diagnostics.refresh':
      return 'Dashboard permission check';
    case 'module.toggle':
      return 'Diagnostics setting updated';
    case 'issue.acknowledge':
      return 'Issue acknowledged';
    case 'issue.reopen':
      return 'Issue reopened';
    case 'notifications.preferences':
      return 'Notification preferences updated';
    case 'notifications.test_send':
      return 'Staff-channel test notification';
    case 'notifications.digest_send':
      return 'Staff-channel digest delivery';
    case 'role.reorder':
      return 'Discord role order changed';
    case 'role.membership_batch':
      return 'Bulk member role changes';
    case 'role.display_batch':
      return 'Bulk role display edits';
    case 'appearance.update':
      return 'Workspace appearance updated';
    case 'appearance.reset':
      return 'Workspace appearance reset';
    case 'appearance.discord_nickname':
      return 'Discord bot nickname updated';
    default:
      return action;
  }
}

export function formatLocalTime(raw: string | null | undefined, isFixture = false): string {
  if (!raw) return 'Not checked yet';
  if (raw.includes('(simulated)') || isFixture) {
    const cleaned = raw.replace(/\s*\(simulated\)\s*$/i, '').trim();
    const parsed = Date.parse(cleaned);
    if (!Number.isNaN(parsed)) {
      const formatted = new Intl.DateTimeFormat(undefined, {
        month: 'short',
        day: 'numeric',
        hour: 'numeric',
        minute: '2-digit',
      }).format(new Date(parsed));
      return `${formatted} (simulated)`;
    }
    return raw;
  }
  const parsed = Date.parse(raw);
  if (Number.isNaN(parsed)) return raw;
  return new Intl.DateTimeFormat(undefined, {
    month: 'short',
    day: 'numeric',
    year: 'numeric',
    hour: 'numeric',
    minute: '2-digit',
  }).format(new Date(parsed));
}
