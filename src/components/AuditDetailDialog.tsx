import type { AuditRecord } from '../../shared/types';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Separator } from '@/components/ui/separator';
import { StatusBadge } from '@/components/StatusBadge';
import { outcomeLabel, outcomeToTone } from '@/lib/audit-format';

interface AuditDetailDialogProps {
  record: AuditRecord | null;
  guildName: string;
  isFixture: boolean;
  onOpenChange: (open: boolean) => void;
}

export function AuditDetailDialog({
  record,
  guildName,
  isFixture,
  onOpenChange,
}: AuditDetailDialogProps) {
  return (
    <Dialog open={record !== null} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>
            {isFixture ? 'Example audit record' : 'Audit record detail'}
          </DialogTitle>
          <DialogDescription>
            {isFixture
              ? 'Simulated Phase 0 diagnostic record for interface review. Not backed by Discord or Cloudflare D1.'
              : 'Immutable Phase 0 guild-scoped audit outcome recorded in Cloudflare D1.'}
          </DialogDescription>
        </DialogHeader>

        {record ? (
          <div className="space-y-4 text-sm">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="font-medium text-foreground">{record.action}</span>
              <StatusBadge
                tone={outcomeToTone(record.outcome)}
                label={outcomeLabel(record.outcome)}
              />
            </div>

            <Separator />

            <dl className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <div>
                <dt className="text-xs text-muted-foreground">Server</dt>
                <dd className="mt-0.5 font-medium text-foreground">{guildName}</dd>
              </div>
              <div>
                <dt className="text-xs text-muted-foreground">Actor</dt>
                <dd className="mt-0.5 font-medium text-foreground">
                  {record.actorLabel}
                </dd>
              </div>
              <div>
                <dt className="text-xs text-muted-foreground">
                  {isFixture ? 'Simulated time' : 'Recorded at'}
                </dt>
                <dd className="mt-0.5 font-mono text-xs tabular-nums text-foreground">
                  {record.createdAt}
                </dd>
              </div>
              <div>
                <dt className="text-xs text-muted-foreground">Source</dt>
                <dd className="mt-0.5 text-foreground">
                  {record.source === 'interaction'
                    ? 'Discord interaction (/intendant check)'
                    : 'Dashboard diagnostic check'}
                </dd>
              </div>
              <div>
                <dt className="text-xs text-muted-foreground">Scope</dt>
                <dd className="mt-0.5 font-mono text-xs text-foreground">
                  guild:{record.guildId}
                </dd>
              </div>
              <div>
                <dt className="text-xs text-muted-foreground">Interaction ID</dt>
                <dd className="mt-0.5 font-mono text-xs text-foreground">
                  {record.interactionId ?? 'Dashboard action (no interaction ID)'}
                </dd>
              </div>
            </dl>

            <Separator />

            <div>
              <p className="text-xs text-muted-foreground">Summary</p>
              <p className="mt-1 text-foreground leading-relaxed">{record.summary}</p>
            </div>
          </div>
        ) : null}
      </DialogContent>
    </Dialog>
  );
}
