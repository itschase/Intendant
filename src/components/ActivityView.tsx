import { useMemo, useState } from 'react';
import { History, Search } from 'lucide-react';
import type { AuditOutcome, AuditRecord, GuildDetail } from '../../shared/types';
import { Button } from '@/components/ui/button';
import {
  Empty,
  EmptyContent,
  EmptyDescription,
  EmptyHeader,
  EmptyMedia,
  EmptyTitle,
} from '@/components/ui/empty';
import { Input } from '@/components/ui/input';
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
import {
  formatActionLabel,
  formatLocalTime,
  outcomeLabel,
  outcomeToTone,
} from '@/lib/audit-format';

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
  const [searchQuery, setSearchQuery] = useState('');

  const filtered = useMemo(() => {
    const query = searchQuery.trim().toLowerCase();
    return detail.auditEvents.filter((item) => {
      if (outcomeFilter !== 'all' && item.outcome !== outcomeFilter) {
        return false;
      }
      if (!query) return true;
      const actionLabel = formatActionLabel(item.action).toLowerCase();
      return (
        actionLabel.includes(query) ||
        item.actorLabel.toLowerCase().includes(query) ||
        item.summary.toLowerCase().includes(query)
      );
    });
  }, [detail.auditEvents, outcomeFilter, searchQuery]);

  const filterButtons: Array<{ value: FilterOption; label: string }> = [
    { value: 'all', label: 'All' },
    { value: 'ok', label: 'Passed' },
    { value: 'missing_permissions', label: 'Missing permissions' },
    { value: 'disabled', label: 'Diagnostics off' },
    { value: 'denied', label: 'Denied' },
    { value: 'unknown', label: 'Unknown' },
  ];

  const hasActiveFilters = outcomeFilter !== 'all' || searchQuery.trim() !== '';

  return (
    <div className="space-y-6">
      <div className="space-y-1.5">
        <h1 className="text-[28px] sm:text-[30px] leading-[1.2] font-semibold text-foreground">
          {isFixture ? 'Example Activity' : 'Activity'}
        </h1>
        <p className="text-sm font-normal leading-relaxed text-muted-foreground">
          {isFixture
            ? `Simulated audit history for ${detail.guild.name}. Select any row to inspect details.`
            : `Audit history scoped to ${detail.guild.name}. Select any row to inspect details.`}
        </p>
      </div>

      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div
          role="group"
          aria-label="Filter activity by result"
          className="flex flex-wrap items-center gap-1.5"
        >
          {filterButtons.map((btn) => {
            const active = outcomeFilter === btn.value;
            return (
              <Button
                key={btn.value}
                type="button"
                variant={active ? 'default' : 'outline'}
                size="sm"
                onClick={() => setOutcomeFilter(btn.value)}
                aria-pressed={active}
                className="text-sm font-medium"
              >
                {btn.label}
              </Button>
            );
          })}
        </div>

        <div className="relative w-full sm:w-72">
          <Search
            className="pointer-events-none absolute top-1/2 left-2.5 size-3.5 -translate-y-1/2 text-muted-foreground"
            aria-hidden="true"
          />
          <Input
            type="search"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder="Filter by actor or summary"
            aria-label="Filter activity by actor or summary"
            className="h-8 pl-8 text-sm font-normal"
          />
        </div>
      </div>

      <section aria-label="Audit records" className="rounded-lg border border-border bg-card">
        {filtered.length === 0 ? (
          <Empty className="border-0 py-10">
            <EmptyHeader>
              <EmptyMedia variant="icon">
                <History aria-hidden="true" />
              </EmptyMedia>
              <EmptyTitle>
                {hasActiveFilters ? 'No matching activity' : 'No activity recorded yet'}
              </EmptyTitle>
              <EmptyDescription>
                {hasActiveFilters
                  ? `No records for ${detail.guild.name} match the current filter.`
                  : 'Run /intendant check in Discord or run a check from Overview to record the first entry.'}
              </EmptyDescription>
            </EmptyHeader>
            {hasActiveFilters ? (
              <EmptyContent>
                <Button
                  variant="outline"
                  size="sm"
                  onClick={() => {
                    setOutcomeFilter('all');
                    setSearchQuery('');
                  }}
                >
                  Clear filters
                </Button>
              </EmptyContent>
            ) : null}
          </Empty>
        ) : (
          <>
            <div className="hidden md:block">
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead className="pl-5">Action</TableHead>
                    <TableHead>Actor</TableHead>
                    <TableHead>Result</TableHead>
                    <TableHead className="pr-5 text-right">Time</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {filtered.map((record) => (
                    <TableRow
                      key={record.id}
                      className="cursor-pointer hover:bg-accent/70 focus-visible:bg-accent focus-visible:outline-2 focus-visible:outline-ring focus-visible:-outline-offset-2"
                      tabIndex={0}
                      onClick={() => onSelectAudit(record)}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter' || e.key === ' ') {
                          e.preventDefault();
                          onSelectAudit(record);
                        }
                      }}
                    >
                      <TableCell className="pl-5 align-top whitespace-normal">
                        <div className="font-medium text-foreground">
                          {formatActionLabel(record.action)}
                        </div>
                        <div className="text-sm font-normal leading-relaxed text-muted-foreground">
                          {record.summary}
                        </div>
                      </TableCell>
                      <TableCell className="text-sm font-normal text-foreground align-top">
                        {record.actorLabel}
                      </TableCell>
                      <TableCell className="align-top">
                        <StatusBadge
                          tone={outcomeToTone(record.outcome)}
                          label={outcomeLabel(record.outcome)}
                        />
                      </TableCell>
                      <TableCell className="pr-5 text-right text-sm font-normal tabular-nums text-muted-foreground align-top">
                        {formatLocalTime(record.createdAt, isFixture)}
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
                  className="flex w-full flex-col gap-2 px-5 py-4 text-left transition-colors hover:bg-accent/70 focus-visible:bg-accent focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset focus-visible:outline-none"
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="text-sm font-medium text-foreground">
                      {formatActionLabel(record.action)}
                    </span>
                    <StatusBadge
                      tone={outcomeToTone(record.outcome)}
                      label={outcomeLabel(record.outcome)}
                    />
                  </div>
                  <Separator className="my-0.5" />
                  <dl className="grid grid-cols-2 gap-2 text-sm">
                    <div>
                      <dt className="text-[13px] text-muted-foreground">Actor</dt>
                      <dd className="font-normal text-foreground">{record.actorLabel}</dd>
                    </div>
                    <div>
                      <dt className="text-[13px] text-muted-foreground">Time</dt>
                      <dd className="font-normal tabular-nums text-foreground">
                        {formatLocalTime(record.createdAt, isFixture)}
                      </dd>
                    </div>
                  </dl>
                  <p className="text-sm font-normal leading-relaxed text-muted-foreground">
                    {record.summary}
                  </p>
                </button>
              ))}
            </div>
          </>
        )}
      </section>
    </div>
  );
}
