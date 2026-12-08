import type { StudioDeliveryChange } from '@/lib/delivery-check-snapshot';
import type { DeliveryDiagnosticPublication } from '../../shared/delivery-diagnostics';

const labels: Record<DeliveryDiagnosticPublication['status'], string> = {
  pending: 'Awaiting confirmation',
  ambiguous: 'Unconfirmed',
  failed: 'Failed',
  blocked_permissions: 'Permission blocked',
  rate_limited: 'Rate limited',
  sent: 'Recorded as sent',
  edited: 'Edited record',
  deleted: 'Deleted record',
};

export function StudioDeliveryChanges({ changes, sentPath }: { changes: readonly StudioDeliveryChange[]; sentPath: string }) {
  if (!changes.length) return <p className="text-xs text-muted-foreground">No Studio changes in the recent window since the previous check.</p>;
  return <details className="rounded-md border border-border p-3 text-xs">
    <summary className="cursor-pointer text-sm font-medium">Studio changes since the previous check ({changes.length})</summary>
    <p className="pt-2 text-pretty text-muted-foreground">Only recent records are compared. A record leaving this list does not mean Discord deleted it.</p>
    <ul className="mt-2 space-y-2" aria-label="Changes in recent Studio records">
      {changes.map(change => {
        const record = change.kind === 'left-window' ? change.previous : change.current;
        return <li key={record.id} className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1 border-t border-border pt-2">
          <div className="min-w-0">
            <span className="break-all font-medium">{record.channelName ? '#' + record.channelName : 'Discord destination'}</span>
            <span className="ml-2 text-muted-foreground">{record.isTest ? 'Test send' : 'Live publish'}</span>
            <p className="text-pretty text-muted-foreground">
              {change.kind === 'left-window' ? 'Outside the recent window'
                : change.kind === 'first-seen' ? 'New to this check: ' + labels[record.status]
                : change.previous.status !== change.current.status
                  ? labels[change.previous.status] + ' → ' + labels[record.status]
                  : 'Recorded delivery details changed'}
            </p>
          </div>
          <a className="underline underline-offset-4" href={sentPath + '#studio-record=' + record.id}>Inspect Studio record</a>
        </li>;
      })}
    </ul>
  </details>;
}
