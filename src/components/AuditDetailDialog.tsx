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
import {
  formatActionLabel,
  formatLocalTime,
  outcomeLabel,
  outcomeToTone,
} from '@/lib/audit-format';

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
            {isFixture ? 'Example audit record' : 'Activity details'}
          </DialogTitle>
          <DialogDescription>
            {isFixture
              ? 'Simulated diagnostic record for previewing this server.'
              : `Recorded for ${guildName} only.`}
          </DialogDescription>
        </DialogHeader>

        {record ? (
          <div className="space-y-4 text-sm">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="font-medium text-foreground">
                {formatActionLabel(record.action)}
              </span>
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
                  {isFixture ? 'Simulated time' : 'Local time'}
                </dt>
                <dd className="mt-0.5 tabular-nums text-foreground">
                  {formatLocalTime(record.createdAt, isFixture)}
                </dd>
              </div>
              <div>
                <dt className="text-xs text-muted-foreground">Trigger</dt>
                <dd className="mt-0.5 text-foreground">
                  {record.source === 'interaction'
                    ? 'Discord slash command'
                    : 'Dashboard check'}
                </dd>
              </div>
            </dl>

            <Separator />

            <div>
              <p className="text-xs text-muted-foreground">Outcome summary</p>
              <p className="mt-1 text-foreground leading-relaxed">{record.summary}</p>
            </div>

            <Separator />

            <div className="space-y-1.5">
              <p className="text-xs font-medium text-muted-foreground">
                Technical details
              </p>
              <dl className="grid grid-cols-1 gap-2 rounded-md bg-muted/40 p-3 font-mono text-xs text-muted-foreground sm:grid-cols-2">
                <div>
                  <dt className="text-[11px]">Server ID</dt>
                  <dd className="text-foreground tabular-nums">{record.guildId}</dd>
                </div>
                <div>
                  <dt className="text-[11px]">Event key</dt>
                  <dd className="text-foreground">{record.action}</dd>
                </div>
                <div className="sm:col-span-2">
                  <dt className="text-[11px]">Timestamp (ISO)</dt>
                  <dd className="text-foreground tabular-nums break-all">
                    {record.createdAt}
                  </dd>
                </div>
                {record.interactionId ? (
                  <div className="sm:col-span-2">
                    <dt className="text-[11px]">Interaction ID</dt>
                    <dd className="text-foreground tabular-nums">
                      {record.interactionId}
                    </dd>
                  </div>
                ) : null}
              </dl>
            </div>
          </div>
        ) : null}
      </DialogContent>
    </Dialog>
  );
}
