import { useRef, useState } from 'react';
import {
  IconArrowDown as ArrowDown, IconArrowUp as ArrowUp, IconX as Remove,
} from '@tabler/icons-react';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle, DialogTrigger } from '@/components/ui/dialog';
import { Textarea } from '@/components/ui/textarea';
import { buildDashboardPath } from '@/lib/routing';
import {
  buildSetupPlan, canManageSetupGoal, formatSetupPlan, moveSetupPriority, readSetupPlan, setupGoals, writeSetupPlan,
  type SetupPlanEvidence, type SetupPlanRow,
} from '@/lib/setup-plan';
import type { SetupGoalKey } from '@/lib/setup-progress';

type Props = {
  storageKey: string | null;
  guildId: string;
  evidence: SetupPlanEvidence;
  selected: SetupGoalKey;
  checked: Partial<Record<SetupGoalKey, readonly number[]>>;
  onReviewGoal: (goal: SetupGoalKey) => void;
  onReviewPrerequisite: (target: string) => void;
};

const statusLabel: Record<SetupPlanRow['status'], string> = {
  'owner-needed': 'Owner needed',
  'install-needed': 'Bot not installed',
  'check-needed': 'Access not verified',
  'permissions-needed': 'Administrator missing',
  'role-order': 'Role order needs review',
  workspace: 'Verify in workspace',
};

const prerequisiteTarget: Partial<Record<SetupPlanRow['status'], { id: string; label: string }>> = {
  'install-needed': { id: 'setup-step-install', label: 'Review installation' },
  'check-needed': { id: 'setup-next-heading', label: 'Review bot access' },
  'permissions-needed': { id: 'setup-step-admin', label: 'Review Administrator access' },
  'role-order': { id: 'setup-step-hierarchy', label: 'Review role order' },
};

export function SetupPlan({ storageKey, guildId, evidence, selected, checked, onReviewGoal, onReviewPrerequisite }: Props) {
  const [order, setOrder] = useState(() => readSetupPlan(storageKey));
  const [storageError, setStorageError] = useState(false);
  const [feedback, setFeedback] = useState('');
  const addButton = useRef<HTMLButtonElement>(null);
  const heading = useRef<HTMLHeadingElement>(null);
  const rowRefs = useRef<Partial<Record<SetupGoalKey, HTMLHeadingElement | null>>>({});
  const rows = buildSetupPlan(order, checked, evidence);
  const selectedGoal = setupGoals.find(goal => goal.key === selected)!;
  const isAdded = order.includes(selected);
  const addUnavailable = !canManageSetupGoal(selectedGoal, evidence);
  const next = rows.find(row => row.status !== 'owner-needed' && row.nextItem);
  const hasPrerequisites = rows.some(row => row.status !== 'workspace');

  function update(nextOrder: SetupGoalKey[], announcement: string) {
    setOrder(nextOrder);
    if (storageKey) setStorageError(!writeSetupPlan(storageKey, nextOrder));
    setFeedback(announcement);
  }

  return (
    <section aria-labelledby="setup-plan-heading" className="space-y-3 border-t border-border pt-4">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div className="min-w-0 space-y-1">
          <h3 ref={heading} id="setup-plan-heading" tabIndex={-1} className="rounded-sm text-sm font-semibold focus-visible:ring-2 focus-visible:ring-ring">Setup plan</h3>
          <p className="text-sm text-pretty text-muted-foreground">{rows.length
            ? next ? 'Up next: ' + next.goal.title
              : hasPrerequisites ? 'Review the requirements below.' : 'Your planned checklists are complete.'
            : 'Add goals to decide what to set up first.'}</p>
        </div>
        <Button ref={addButton} size="sm" type="button" variant="outline"
          aria-label={isAdded ? 'Added to plan: ' + selectedGoal.title : 'Add to plan: ' + selectedGoal.title}
          aria-disabled={isAdded || addUnavailable}
          onClick={() => {
            if (isAdded || addUnavailable) return;
            update([...order, selected], selectedGoal.title + ' added to the plan.');
          }}>
          {isAdded ? 'Added to plan' : 'Add to plan'}
        </Button>
      </div>
      {addUnavailable && !isAdded && <p className="text-xs text-muted-foreground">{selectedGoal.key === 'network' ? 'Discord Administrator is required.' : 'Only the server owner can add this goal.'}</p>}
      {rows.length > 0 && <>
        <ol aria-label="Setup plan priorities" className="divide-y divide-border rounded-md border border-border">
          {rows.map((row, index) => {
            const { key, title, tab, action } = row.goal;
            const target = prerequisiteTarget[row.status];
            return (
              <li key={key} className="space-y-2 p-3">
                <div className="flex flex-wrap items-start justify-between gap-2">
                  <div className="min-w-0 space-y-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <h4 ref={node => { rowRefs.current[key] = node; }} tabIndex={-1}
                        className="rounded-sm text-sm font-medium focus-visible:ring-2 focus-visible:ring-ring">
                        <span className="mr-1 tabular-nums text-muted-foreground" aria-hidden="true">{index + 1}.</span>{title}
                      </h4>
                      <Badge variant="outline">{row.status === 'owner-needed' && key === 'network' ? 'Administrator needed' : statusLabel[row.status]}</Badge>
                    </div>
                    <p className="text-pretty text-xs text-muted-foreground">{row.requirement}</p>
                    {row.status !== 'owner-needed' && <p className="text-pretty text-xs">
                      {row.nextItem ? 'Next checklist item: ' + row.nextItem : 'Personal checklist complete.'}
                      <span className="ml-1 tabular-nums text-muted-foreground">({row.done}/{row.total})</span>
                    </p>}
                  </div>
                  <div className="flex items-center gap-1">
                    {([-1, 1] as const).map(direction => {
                      const label = 'Move ' + title + (direction === -1 ? ' up' : ' down');
                      const unavailable = index + direction < 0 || index + direction >= rows.length;
                      return <Button key={direction} type="button" size="icon-sm" variant="ghost" title={label} aria-label={label}
                        disabled={unavailable} onClick={() => {
                          update(moveSetupPriority(order, key, direction), title + ' moved to priority ' + (index + direction + 1) + '.');
                          rowRefs.current[key]?.focus();
                        }}>
                        {direction === -1 ? <ArrowUp aria-hidden="true" /> : <ArrowDown aria-hidden="true" />}
                      </Button>;
                    })}
                    <Button type="button" size="icon-sm" variant="ghost" title={'Remove ' + title} aria-label={'Remove ' + title + ' from plan'}
                      onClick={() => {
                        const neighbor = rows[index + 1]?.goal.key ?? rows[index - 1]?.goal.key;
                        (neighbor ? rowRefs.current[neighbor] : addButton.current ?? heading.current)?.focus();
                        update(order.filter(item => item !== key), title + ' removed from the plan.');
                      }}><Remove aria-hidden="true" /></Button>
                  </div>
                </div>
                {row.status !== 'owner-needed' && (
                  <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
                    <Button size="sm" variant="outline" asChild><a href={buildDashboardPath({ guildId, tab })}>{action}</a></Button>
                    {target && <Button type="button" size="sm" variant="ghost" onClick={() => onReviewPrerequisite(target.id)}>{target.label}</Button>}
                    {selected !== key && <Button type="button" size="sm" variant="ghost"
                      onClick={() => onReviewGoal(key)} aria-label={'Review checklist for ' + title}>Review checklist</Button>}
                  </div>
                )}
              </li>
            );
          })}
        </ol>
        <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
          <SetupPlanHandoff rows={rows} />
          <p className="text-xs text-muted-foreground">
            {storageKey && !storageError ? 'Saved in this browser.' : 'Kept for this visit only.'}
          </p>
        </div>
      </>}
      {storageError && <p role="alert" className="text-sm text-destructive">This browser could not save the plan.</p>}
      <p role="status" className="sr-only">{feedback}</p>
    </section>
  );
}

function SetupPlanHandoff({ rows }: { rows: readonly SetupPlanRow[] }) {
  const text = formatSetupPlan(rows);
  const textarea = useRef<HTMLTextAreaElement>(null);
  const [feedback, setFeedback] = useState('');

  async function copy() {
    try {
      await window.navigator.clipboard.writeText(text);
      setFeedback('Plan copied.');
    } catch {
      textarea.current?.focus();
      textarea.current?.select();
      setFeedback('Text selected. Copy it with your keyboard or touch menu.');
    }
  }

  return (
    <Dialog onOpenChange={() => setFeedback('')}>
      <DialogTrigger asChild><Button type="button" variant="outline" size="sm">Share plan</Button></DialogTrigger>
      <DialogContent className="max-h-[85dvh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle>Share setup plan</DialogTitle>
          <DialogDescription>Copy a snapshot of the goals and next steps. It includes no server names, IDs, or links.</DialogDescription>
        </DialogHeader>
        <Textarea ref={textarea} readOnly aria-label="Setup plan text" value={text} className="max-h-[45dvh] min-h-32 resize-y overflow-y-auto" />
        <DialogFooter>
          <Button type="button" onClick={() => void copy()}>Copy plan</Button>
        </DialogFooter>
        <p role="status" className={feedback ? 'text-xs text-muted-foreground' : 'sr-only'}>{feedback}</p>
      </DialogContent>
    </Dialog>
  );
}
