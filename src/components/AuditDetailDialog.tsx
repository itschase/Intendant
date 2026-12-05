import { Link2 } from 'lucide-react';
import type { AuditRecord } from '../../shared/types';
import { Button } from '@/components/ui/button';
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
  onCopyLink?: (record: AuditRecord) => void;
}

export function AuditDetailDialog({
  record,
  guildName,
  isFixture,
  onOpenChange,
  onCopyLink,
}: AuditDetailDialogProps) {
  return (
    <Dialog open={record !== null} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-lg">
        <DialogHeader>
          <div className="flex flex-wrap items-start justify-between gap-2 pr-6">
            <div>
              <DialogTitle>
                {isFixture ? 'Example audit record' : 'Activity details'}
              </DialogTitle>
              <DialogDescription>
                {isFixture
                  ? 'Simulated diagnostic record for previewing this server.'
                  : `Recorded for ${guildName} only.`}
              </DialogDescription>
            </div>
            {record && onCopyLink ? (
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() => onCopyLink(record)}
              >
                <Link2 className="size-3.5" aria-hidden="true" />
                <span>Copy link</span>
              </Button>
            ) : null}
          </div>
        </DialogHeader>

        {record ? (
          <div className="space-y-4 text-sm font-normal">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="text-sm font-medium text-foreground">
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
                <dt className="text-[13px] text-muted-foreground">Server</dt>
                <dd className="mt-0.5 text-sm font-normal text-foreground">{guildName}</dd>
              </div>
              <div>
                <dt className="text-[13px] text-muted-foreground">Actor</dt>
                <dd className="mt-0.5 text-sm font-normal text-foreground">
                  {record.actorLabel}
                </dd>
              </div>
              <div>
                <dt className="text-[13px] text-muted-foreground">
                  {isFixture ? 'Simulated time' : 'Local time'}
                </dt>
                <dd className="mt-0.5 text-sm font-normal tabular-nums text-foreground">
                  {formatLocalTime(record.createdAt, isFixture)}
                </dd>
              </div>
              <div>
                <dt className="text-[13px] text-muted-foreground">Trigger</dt>
                <dd className="mt-0.5 text-sm font-normal text-foreground">
                  {record.source === 'interaction'
                    ? 'Discord slash command'
                    : 'Dashboard action'}
                </dd>
              </div>
            </dl>

            <Separator />

            <div>
              <p className="text-[13px] text-muted-foreground">Outcome summary</p>
              <p className="mt-1 text-sm font-normal leading-relaxed text-foreground">
                {record.summary}
              </p>
            </div>

            <Separator />

            <div className="space-y-1.5">
              <p className="text-[13px] font-medium text-muted-foreground">
                Technical details
              </p>
              <dl className="grid grid-cols-1 gap-2 rounded-md bg-muted/40 p-3 text-[13px] text-muted-foreground sm:grid-cols-2">
                <div>
                  <dt className="font-sans text-[13px]">Server ID</dt>
                  <dd className="font-mono text-foreground tabular-nums">{record.guildId}</dd>
                </div>
                <div>
                  <dt className="font-sans text-[13px]">Record ID</dt>
                  <dd className="font-mono text-foreground tabular-nums break-all">{record.id}</dd>
                </div>
                <div>
                  <dt className="font-sans text-[13px]">Event key</dt>
                  <dd className="font-mono text-foreground">{record.action}</dd>
                </div>
                <div className="sm:col-span-2">
                  <dt className="font-sans text-[13px]">Timestamp (ISO)</dt>
                  <dd className="font-mono text-foreground tabular-nums break-all">
                    {record.createdAt}
                  </dd>
                </div>
                {record.interactionId ? (
                  <div className="sm:col-span-2">
                    <dt className="font-sans text-[13px]">Interaction ID</dt>
                    <dd className="font-mono text-foreground tabular-nums">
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
