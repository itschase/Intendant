import { StatusBadge } from '@/components/StatusBadge';
import type { SourceEvidence } from '@/lib/creator-source-operations';

export function CreatorSourceEvidence({ title, observation }: { title: string; observation: SourceEvidence }) {
  const tone = observation.state === 'attention' ? 'warning' : observation.state === 'observed' ? 'success' : 'unknown';
  const lines = [
    ['Last checked', observation.checkedAt],
    [title === 'Hub feed' ? 'Last good check' : 'Last event received', observation.succeededAt],
    ['Last delivery', observation.deliveredAt],
  ] as const;
  return <div className="space-y-1 border-l pl-2" aria-label={title + ' evidence'}>
    <StatusBadge label={observation.label} tone={tone} />
    <dl className="flex flex-wrap gap-x-3 gap-y-1 text-xs text-muted-foreground">
      {lines.map(([label, at]) => at && <div className="flex flex-wrap gap-1" key={label}>
        <dt>{label}:</dt><dd><time dateTime={at}>{new Date(at).toLocaleString()}</time></dd>
      </div>)}
    </dl>
  </div>;
}
