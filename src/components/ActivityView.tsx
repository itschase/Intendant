import { useMemo, useState } from 'react';
import type { AuditOutcome, AuditRecord, GuildDetail } from '../../shared/types';
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from '@/components/ui/card';
import { Separator } from '@/components/ui/separator';
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table';
import { StatusBadge } from '@/components/StatusBadge';
import { outcomeLabel, outcomeToTone } from '@/lib/audit-format';

interface ActivityViewProps {
  detail: GuildDetail;
  isFixture: boolean;
  onSelectAudit: (record: AuditRecord) => void;
}

type FilterOption = 'all' | AuditOutcome;

export function ActivityView({
  detail,
  isFixture,
  onSelectAudit,
}: ActivityViewProps) {
  const [outcomeFilter, setOutcomeFilter] = useState<FilterOption>('all');

  const filtered = useMemo(() => {
    if (outcomeFilter === 'all') return detail.auditEvents;
    return detail.auditEvents.filter((item) => item.outcome === outcomeFilter);
  }, [detail.auditEvents, outcomeFilter]);

  const filterButtons: Array<{ value: FilterOption; label: string }> = [
    { value: 'all', label: 'All' },
    { value: 'ok', label: 'Passed' },
    { value: 'missing_permissions', label: 'Missing permissions' },
    { value: 'disabled', label: 'Disabled' },
    { value: 'denied', label: 'Denied' },
    { value: 'unknown', label: 'Unknown' },
  ];

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-xl font-semibold tracking-tight text-foreground">
          {isFixture ? 'Example Activity' : 'Activity & Audit History'}
        </h1>
        <p className="mt-1 text-sm text-muted-foreground">
          {isFixture
            ? `Simulated audit records isolated to ${detail.guild.name}. These demonstrate the Phase 0 audit view and do not represent live Discord interactions.`
            : `Guild-scoped diagnostic outcomes stored in D1 for ${detail.guild.name}.`}
        </p>
      </div>

      <div
        role="group"
        aria-label="Filter activity by outcome"
        className="flex flex-wrap items-center gap-1.5"
      >
        {filterButtons.map((btn) => {
          const active = outcomeFilter === btn.value;
          return (
            <button
              key={btn.value}
              type="button"
              onClick={() => setOutcomeFilter(btn.value)}
              aria-pressed={active}
              className={`rounded-md border px-2.5 py-1.5 text-xs font-medium whitespace-nowrap transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring ${
                active
                  ? 'border-primary bg-primary text-primary-foreground'
                  : 'border-border bg-card text-muted-foreground hover:bg-muted hover:text-foreground'
              }`}
            >
              {btn.label}
            </button>
          );
        })}
      </div>

      <Card>
        <CardHeader className="pb-3">
          <CardTitle className="text-base font-medium">
            {isFixture ? 'Example audit records' : 'Recorded outcomes'}
          </CardTitle>
          <CardDescription>
            Click or press Enter on any record to inspect actor, scope, and interaction deduplication metadata.
          </CardDescription>
        </CardHeader>
        <Separator />
        <CardContent className="p-0">
          {filtered.length === 0 ? (
            <div className="px-6 py-8 text-sm text-muted-foreground">
              No audit records match the selected filter for {detail.guild.name}.
            </div>
          ) : (
            <>
              <div className="hidden md:block">
                <Table>
                  <TableHeader>
                    <TableRow>
                      <TableHead className="pl-6">Action</TableHead>
                      <TableHead>Actor</TableHead>
                      <TableHead>Outcome</TableHead>
                      <TableHead className="pr-6 text-right">
                        {isFixture ? 'Example time' : 'Timestamp'}
                      </TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {filtered.map((record) => (
                      <TableRow
                        key={record.id}
                        className="cursor-pointer"
                        tabIndex={0}
                        onClick={() => onSelectAudit(record)}
                        onKeyDown={(e) => {
                          if (e.key === 'Enter' || e.key === ' ') {
                            e.preventDefault();
                            onSelectAudit(record);
                          }
                        }}
                      >
                        <TableCell className="pl-6 font-medium text-foreground">
                          <div>{record.action}</div>
                          <div className="text-xs font-normal text-muted-foreground">
                            {record.summary}
                          </div>
                        </TableCell>
                        <TableCell className="text-sm text-foreground">
                          {record.actorLabel}
                        </TableCell>
                        <TableCell>
                          <StatusBadge
                            tone={outcomeToTone(record.outcome)}
                            label={outcomeLabel(record.outcome)}
                          />
                        </TableCell>
                        <TableCell className="pr-6 text-right font-mono text-xs tabular-nums text-muted-foreground">
                          {record.createdAt}
                        </TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              </div>

              <div className="divide-y divide-border md:hidden">
                {filtered.map((record) => (
                  <button
                    key={record.id}
                    type="button"
                    onClick={() => onSelectAudit(record)}
                    className="flex w-full flex-col gap-2 px-6 py-4 text-left transition-colors hover:bg-muted/50 focus-visible:bg-muted/60 focus-visible:outline-none"
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span className="text-sm font-medium text-foreground">
                        {record.action}
                      </span>
                      <StatusBadge
                        tone={outcomeToTone(record.outcome)}
                        label={outcomeLabel(record.outcome)}
                      />
                    </div>
                    <p className="text-xs text-muted-foreground">
                      {record.actorLabel}
                      <span aria-hidden="true"> · </span>
                      <span className="font-mono tabular-nums">
                        {record.createdAt}
                      </span>
                    </p>
                    <p className="text-xs text-foreground leading-relaxed">
                      {record.summary}
                    </p>
                  </button>
                ))}
              </div>
            </>
          )}
        </CardContent>
      </Card>
    </div>
  );
}
