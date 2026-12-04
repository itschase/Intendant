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
      return 'Module disabled';
    case 'denied':
      return 'Denied';
    case 'unavailable':
      return 'Unavailable';
    case 'unknown':
    default:
      return 'Unknown';
  }
}
