import { useState } from 'react';
import type { GuildDetail, GuildIssue } from '../../shared/types';
import { Button } from '@/components/ui/button';
import { Checkbox } from '@/components/ui/checkbox';
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle, DialogTrigger } from '@/components/ui/dialog';
import { Textarea } from '@/components/ui/textarea';
import { buildDiagnosticsReport, DIAGNOSTICS_REPORT_LIMIT, summarizeDiagnosticFinding } from '@/lib/diagnostics-report';

type Props = {
  detail: GuildDetail;
  issues: readonly GuildIssue[];
  fixture: boolean;
  refreshing: boolean;
  checkFailed: boolean;
};

export function DiagnosticsHandoff({ detail, issues, fixture, refreshing, checkFailed }: Props) {
  const [open, setOpen] = useState(false);
  const eligible = issues.filter(issue => issue.guildId === detail.guild.id);
  const [selected, setSelected] = useState<string[]>([]);
  const included = eligible.filter(issue => selected.includes(issue.id));
  const body = open ? buildDiagnosticsReport(detail, included, refreshing ? 'refreshing' : checkFailed ? 'failed' : 'loaded', fixture) : '';
  return <Dialog open={open} onOpenChange={next => {
    if (next) setSelected(eligible.filter(issue => issue.status !== 'resolved').slice(0, DIAGNOSTICS_REPORT_LIMIT).map(issue => issue.id));
    setOpen(next);
  }}>
    <DialogTrigger asChild><Button variant="outline" size="sm">Prepare report</Button></DialogTrigger>
    {open && <DialogContent className="max-h-[85dvh] overflow-y-auto sm:max-w-xl">
      <DialogHeader>
        <DialogTitle>Diagnostics report</DialogTitle>
        <DialogDescription>Preview a shareable report from the loaded checks. It does not include names, message contents, IDs or audit details.</DialogDescription>
      </DialogHeader>
      {!!eligible.length && <fieldset className="min-w-0 space-y-2">
        <legend className="text-sm font-medium">Findings to include ({included.length}/{DIAGNOSTICS_REPORT_LIMIT})</legend>
        <ul className="max-h-40 divide-y divide-border overflow-y-auto rounded-md border">
          {eligible.map((issue, index) => {
            const row = summarizeDiagnosticFinding(issue, fixture);
            const checked = selected.includes(issue.id);
            return <li key={issue.id}>
              <label className="flex items-start gap-2 px-2.5 py-2">
                <Checkbox checked={checked} className="mt-0.5" disabled={!checked && included.length >= DIAGNOSTICS_REPORT_LIMIT}
                  onCheckedChange={next => setSelected(previous => next === true
                    ? [...previous.filter(id => id !== issue.id), issue.id]
                    : previous.filter(id => id !== issue.id))} />
                <span className="min-w-0 break-words text-sm">
                  {index + 1}. {row.title} <span className="text-muted-foreground">({row.status}{issue.stale ? ', recheck needed' : ''})</span>
                </span>
              </label>
            </li>;
          })}
        </ul>
      </fieldset>}
      <div className="space-y-2">
        <label htmlFor="diagnostics-handoff-preview" className="text-sm font-medium">Report preview</label>
        <Textarea id="diagnostics-handoff-preview" value={body} readOnly rows={7} className="font-mono text-xs" />
        <div className="flex justify-end">
          <Button asChild><a download="intendant-diagnostics.txt"
            href={'data:text/plain;charset=utf-8,' + encodeURIComponent(body)}>Download report</a></Button>
        </div>
      </div>
    </DialogContent>}
  </Dialog>;
}
