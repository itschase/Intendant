import { useEffect, useId, useState } from 'react';
import type { NavTab } from '../../shared/types';
import type { RouteQueryState } from '@/lib/routing';
import { ExportLaunchPlaybook, LaunchPlaybooks } from '@/components/LaunchPlaybooks';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle, DialogTrigger } from '@/components/ui/dialog';
import {
  AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription,
  AlertDialogFooter, AlertDialogHeader, AlertDialogTitle,
} from '@/components/ui/alert-dialog';
import { Textarea } from '@/components/ui/textarea';
import {
  blankLaunch, duplicateLaunch, formatLaunchHandoff, launchDateIsValid, launchKey, launchReceipt, launchView, launchViews, launchWorkspaces, LAUNCH_STATES,
  MAX_LAUNCHES, MAX_STEPS, newLaunchStep, parseLaunchPlan, readLaunchPlans, saveLaunchPlans, summarizeLaunch,
  type LaunchPlan, type LaunchScope, type LaunchState, type LaunchStep, type LaunchWorkspace,
} from '@/lib/launch-desk';

type Props = LaunchScope & { onOpenWorkspace: (tab: NavTab, query?: RouteQueryState) => void; onDirtyChange?: (guildId: string, dirty: boolean) => void };
type Pending = { action: () => void; title: string; description: string; confirm: string };
const workspaces = Object.keys(launchWorkspaces) as LaunchWorkspace[];
const statuses = Object.keys(LAUNCH_STATES) as LaunchState[];

export function LaunchDeskView(props: Props) {
  const key = launchKey(props);
  if (!key) return <section className="space-y-2" aria-labelledby="launch-heading">
    <h1 id="launch-heading" className="text-2xl font-semibold">Launch Desk</h1>
    <p className="text-sm text-muted-foreground">Open a server while signed in to use Launch Desk.</p>
  </section>;
  return <LaunchDeskWorkspace key={key} {...props} />;
}

function LaunchDeskWorkspace(props: Props) {
  const { onOpenWorkspace, onDirtyChange, guildId } = props;
  const [plans, setPlans] = useState(() => readLaunchPlans(props));
  const [draft, setDraft] = useState<LaunchPlan>();
  const [showArchived, setShowArchived] = useState(false);
  const [workspace, setWorkspace] = useState<LaunchWorkspace>('campaign-briefs');
  const [pending, setPending] = useState<Pending>();
  const [error, setError] = useState('');
  const [status, setStatus] = useState('');
  const saved = plans.find(plan => plan.id === draft?.id);
  const dirty = !!draft && JSON.stringify(draft) !== JSON.stringify(saved);
  useEffect(() => {
    onDirtyChange?.(guildId, dirty);
    return () => onDirtyChange?.(guildId, false);
  }, [dirty, guildId, onDirtyChange]);
  useEffect(() => {
    if (!dirty) return;
    function preventExit(event: BeforeUnloadEvent) {
      event.preventDefault();
      event.returnValue = '';
    }
    window.addEventListener('beforeunload', preventExit);
    return () => window.removeEventListener('beforeunload', preventExit);
  }, [dirty]);
  const active = plans.filter(plan => !plan.archived);
  const archived = plans.filter(plan => plan.archived);
  const visible = [...(showArchived ? archived : active)].sort((a, b) =>
    (a.date || '9999').localeCompare(b.date || '9999') || a.title.localeCompare(b.title));
  const next = draft ? summarizeLaunch(draft) : undefined;

  function open(plan?: LaunchPlan) {
    setDraft(plan); setError(''); setStatus('');
  }

  function guard(action: () => void) {
    if (!dirty) action();
    else setPending({ action, title: 'Discard changes?', description: 'Unsaved changes to this launch plan will be lost.', confirm: 'Discard changes' });
  }

  function persist(nextPlans: LaunchPlan[]) {
    if (JSON.stringify(readLaunchPlans(props)) !== JSON.stringify(plans)) {
      setError('This launch list changed in another tab. Reload before saving.');
      return false;
    }
    if (!saveLaunchPlans(props, nextPlans)) {
      setError('Could not save in this browser. Check that browser storage is available.');
      return false;
    }
    setPlans(nextPlans); setError('');
    return true;
  }

  function save() {
    if (!draft) return;
    if (!draft.title.trim()) { setError('Enter a launch name.'); return; }
    if (!launchDateIsValid(draft.date)) { setError('Enter a valid date.'); return; }
    const invalid = draft.steps.find(step => !step.title.trim() || (step.receipt && !launchReceipt(step.receipt, guildId)));
    if (invalid) { setError('Each step needs a name. Receipt links must be Discord messages from this server.'); return; }
    const clean = parseLaunchPlan(draft, guildId);
    if (!clean) { setError('Review the launch details and try again.'); return; }
    if (persist(saved ? plans.map(plan => plan.id === clean.id ? clean : plan) : [...plans, clean])) {
      setDraft(clean); setStatus('Launch saved.');
    }
  }

  function updateStep(index: number, step: LaunchStep) {
    if (!draft) return;
    setDraft({ ...draft, steps: draft.steps.map((current, i) => i === index ? step : current) });
    setStatus(''); setError('');
  }

  function openStep(step: LaunchStep) {
    const target = launchView(step.workspace, step.view);
    const navigate = () => target ? onOpenWorkspace(step.workspace, target.query) : onOpenWorkspace(step.workspace);
    if (onDirtyChange) navigate();
    else guard(navigate);
  }

  function moveStep(index: number, offset: number) {
    if (!draft || index + offset < 0 || index + offset >= draft.steps.length) return;
    const steps = [...draft.steps];
    [steps[index], steps[index + offset]] = [steps[index + offset], steps[index]];
    setDraft({ ...draft, steps }); setStatus('');
  }

  return <section className="mx-auto w-full max-w-6xl space-y-5" aria-labelledby="launch-heading">
    <header className="flex flex-wrap items-start justify-between gap-3">
      <div>
        <h1 id="launch-heading" className="text-balance text-2xl font-semibold">Launch Desk</h1>
        <p className="text-pretty text-sm text-muted-foreground">Plan what goes out, in order. Saved in this browser; nothing is scheduled or sent.</p>
      </div>
      <div className="flex flex-wrap gap-2">
        <LaunchPlaybooks disabled={plans.length >= MAX_LAUNCHES} onDraft={plan => guard(() => { setShowArchived(false); open(plan); })} />
        <Button type="button" disabled={plans.length >= MAX_LAUNCHES} onClick={() => guard(() => { setShowArchived(false); open(blankLaunch()); })}>
          New launch
        </Button>
      </div>
      {plans.length >= MAX_LAUNCHES && <p className="text-xs text-muted-foreground">Delete a plan to make room for another.</p>}
    </header>
    <div className="grid items-start gap-4 lg:grid-cols-[minmax(14rem,1fr)_minmax(0,2fr)]">
      <Card>
        <CardHeader><CardTitle>Launches</CardTitle></CardHeader>
        <CardContent className="space-y-3">
          <div role="group" aria-label="Filter launches" className="flex flex-wrap gap-2">
            <Button type="button" size="sm" variant={!showArchived ? 'secondary' : 'ghost'} aria-pressed={!showArchived} onClick={() => setShowArchived(false)}>Active ({active.length})</Button>
            <Button type="button" size="sm" variant={showArchived ? 'secondary' : 'ghost'} aria-pressed={showArchived} onClick={() => setShowArchived(true)}>Archived ({archived.length})</Button>
          </div>
          {!visible.length ? <p className="text-sm text-muted-foreground">{showArchived ? 'No archived launches.' : 'No active launches.'}</p> :
            <ul className="divide-y">
              {visible.map(plan => <li key={plan.id} className="py-1">
                <Button type="button" variant={plan.id === draft?.id ? 'secondary' : 'ghost'} aria-pressed={plan.id === draft?.id}
                  className="h-auto w-full flex-col items-start gap-0 whitespace-normal py-2 text-left" onClick={() => {
                    if (plan.id !== draft?.id) guard(() => open(plan));
                  }}>
                  <span className="max-w-full break-words">{plan.title}</span>
                  <span className="text-xs tabular-nums text-muted-foreground">{plan.date || 'No target date'} · {summarizeLaunch(plan).checked}/{plan.steps.length} checked</span>
                </Button>
              </li>)}
            </ul>}
        </CardContent>
      </Card>
      {draft ? <Card className="min-w-0">
        <CardHeader><CardTitle>{draft.archived ? 'Archived launch' : saved ? 'Launch plan' : 'New launch'}</CardTitle></CardHeader>
        <CardContent className="space-y-4">
          <div className="grid gap-3 sm:grid-cols-[minmax(0,1fr)_minmax(0,10rem)]">
            <div className="space-y-1"><Label htmlFor="launch-title">Launch name</Label>
              <Input id="launch-title" value={draft.title} readOnly={draft.archived} maxLength={100}
                onChange={event => { setDraft({ ...draft, title: event.target.value }); setError(''); setStatus(''); }} />
            </div>
            <div className="min-w-0 space-y-1"><Label htmlFor="launch-date">Target date</Label>
              <Input id="launch-date" type="date" value={draft.date} min="2000-01-01" max="2099-12-31" readOnly={draft.archived}
                onChange={event => { setDraft({ ...draft, date: event.target.value }); setError(''); setStatus(''); }} />
            </div>
          </div>
          {!!draft.steps.length && <div className="border-y py-2 text-sm">
            {next?.next ? <p className="break-words"><span className="font-medium">Next:</span> {next.next.title}</p> :
              <p>All steps checked by you. Discord delivery is not verified here.</p>}
          </div>}
          {!draft.archived && <div className="space-y-1">
            <Label htmlFor="launch-workspace">Workspace for next step</Label>
            <div className="flex flex-wrap items-center gap-2">
              <Select value={workspace} onValueChange={value => setWorkspace(value as LaunchWorkspace)}>
                <SelectTrigger id="launch-workspace" className="min-w-0 max-w-full"><SelectValue /></SelectTrigger>
                <SelectContent>{workspaces.map(value => <SelectItem value={value} key={value}>{launchWorkspaces[value].label}</SelectItem>)}</SelectContent>
              </Select>
              <Button type="button" variant="outline" size="sm" disabled={draft.steps.length >= MAX_STEPS}
                onClick={() => { setDraft({ ...draft, steps: [...draft.steps, newLaunchStep(workspace)] }); setStatus(''); }}>Add step</Button>
            </div>
          </div>}
          <ol className="space-y-3">
            {draft.steps.map((step, index) => <li className="min-w-0 rounded-md border p-3" key={step.id}>
              <LaunchStepRow step={step} index={index} count={draft.steps.length} guildId={guildId} archived={draft.archived}
                onUpdate={updated => updateStep(index, updated)} onOpen={() => openStep(step)}
                onMove={offset => moveStep(index, offset)} onRemove={() => {
                  setDraft({ ...draft, steps: draft.steps.filter(item => item.id !== step.id) }); setStatus('');
                }} />
            </li>)}
          </ol>
          {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
          {status && <p role="status" className="text-sm text-muted-foreground">{status}</p>}
          <div className="flex flex-wrap gap-2 border-t pt-3">
            {!draft.archived && <Button type="button" disabled={!dirty} onClick={save}>Save launch</Button>}
            {saved && <>
              <LaunchHandoff plan={saved} />
              <ExportLaunchPlaybook plan={saved} />
              <Button type="button" variant="outline" disabled={plans.length >= MAX_LAUNCHES} onClick={() => guard(() => {
                setShowArchived(false); open(duplicateLaunch(saved));
              })}>Duplicate plan</Button>
              <Button type="button" variant="outline" onClick={() => guard(() => {
                const updated = { ...saved, archived: !saved.archived };
                if (persist(plans.map(plan => plan.id === saved.id ? updated : plan))) {
                  setDraft(updated); setShowArchived(updated.archived); setStatus(updated.archived ? 'Launch archived.' : 'Launch restored.');
                }
              })}>{saved.archived ? 'Restore' : 'Archive'}</Button>
              {saved.archived && <Button type="button" variant="ghost" onClick={() => setPending({
                title: 'Delete this archived launch?', description: 'This removes the plan from this browser. Discord messages are not changed.',
                confirm: 'Delete launch', action: () => { if (persist(plans.filter(plan => plan.id !== saved.id))) open(); },
              })}>Delete</Button>}
            </>}
          </div>
        </CardContent>
      </Card> : <Card><CardContent><p className="text-sm text-muted-foreground">Choose a launch or start a new one.</p></CardContent></Card>}
    </div>
    <AlertDialog open={!!pending} onOpenChange={open => { if (!open) setPending(undefined); }}>
      <AlertDialogContent>
        <AlertDialogHeader><AlertDialogTitle>{pending?.title}</AlertDialogTitle>
          <AlertDialogDescription>{pending?.description}</AlertDialogDescription></AlertDialogHeader>
        <AlertDialogFooter><AlertDialogCancel>Cancel</AlertDialogCancel>
          <AlertDialogAction variant="destructive" onClick={() => pending?.action()}>{pending?.confirm}</AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  </section>;
}

function LaunchStepRow({ step, index, count, guildId, archived, onUpdate, onOpen, onMove, onRemove }: {
  step: LaunchStep; index: number; count: number; guildId: string; archived: boolean;
  onUpdate: (step: LaunchStep) => void; onOpen: () => void; onMove: (offset: number) => void; onRemove: () => void;
}) {
  const id = useId();
  const destination = launchWorkspaces[step.workspace];
  const views = launchViews(step.workspace);
  const receipt = launchReceipt(step.receipt, guildId);
  return <div className="space-y-3">
    <div className="flex flex-wrap items-center justify-between gap-2">
      <p className="text-sm font-medium">{index + 1}. {destination.label}</p>
      <Button type="button" variant="outline" size="sm" onClick={onOpen}>Open {destination.label}</Button>
    </div>
    <p className="text-sm text-muted-foreground">{destination.action}</p>
    <div className="grid gap-2 sm:grid-cols-[minmax(0,1fr)_auto]">
      <div className="space-y-1"><Label htmlFor={id + '-title'}>Step {index + 1} name</Label>
        <Input id={id + '-title'} value={step.title} maxLength={100} readOnly={archived}
          onChange={event => onUpdate({ ...step, title: event.target.value })} />
      </div>
      <div className="space-y-1"><Label htmlFor={id + '-state'}>Step {index + 1} status</Label>
        <Select value={step.state} disabled={archived} onValueChange={value => onUpdate({ ...step, state: value as LaunchState })}>
          <SelectTrigger id={id + '-state'} className="w-full"><SelectValue /></SelectTrigger>
          <SelectContent>{statuses.map(state => <SelectItem key={state} value={state}>{LAUNCH_STATES[state]}</SelectItem>)}</SelectContent>
        </Select>
      </div>
    </div>
    {views.length > 0 && <div className="max-w-xs space-y-1">
      <Label htmlFor={id + '-view'}>Section for step {index + 1}</Label>
      <Select value={step.view ?? 'default'} disabled={archived} onValueChange={value => {
        onUpdate({ ...step, view: launchView(step.workspace, value)?.id });
      }}>
        <SelectTrigger id={id + '-view'} className="w-full"><SelectValue /></SelectTrigger>
        <SelectContent>
          <SelectItem value="default">Workspace default</SelectItem>
          {views.map(view => <SelectItem key={view.id} value={view.id}>{view.label}</SelectItem>)}
        </SelectContent>
      </Select>
    </div>}
    <details className="space-y-2 text-sm">
      <summary className="cursor-pointer">Message receipt {receipt ? '(added)' : '(optional)'}</summary>
      <div className="space-y-1"><Label htmlFor={id + '-receipt'}>Discord message link for step {index + 1}</Label>
        <Input id={id + '-receipt'} type="url" value={step.receipt} maxLength={120} readOnly={archived}
          aria-invalid={!!step.receipt && !receipt} onChange={event => onUpdate({ ...step, receipt: event.target.value })} />
        {step.receipt && !receipt && <p className="text-xs text-destructive">Use a message link from this server.</p>}
        {receipt && <a className="text-sm underline underline-offset-4" href={receipt} target="_blank" rel="noreferrer">Open message on Discord</a>}
      </div>
    </details>
    {!archived && <div className="flex flex-wrap gap-1">
      <Button type="button" variant="ghost" size="sm" disabled={index === 0} aria-label={'Move step ' + (index + 1) + ' up'} onClick={() => onMove(-1)}>Move up</Button>
      <Button type="button" variant="ghost" size="sm" disabled={index + 1 === count} aria-label={'Move step ' + (index + 1) + ' down'} onClick={() => onMove(1)}>Move down</Button>
      <Button type="button" variant="ghost" size="sm" aria-label={'Remove step ' + (index + 1)} onClick={onRemove}>Remove</Button>
    </div>}
  </div>;
}

function LaunchHandoff({ plan }: { plan: LaunchPlan }) {
  const text = formatLaunchHandoff(plan);
  return <Dialog>
    <DialogTrigger asChild><Button type="button" variant="outline">Launch handoff</Button></DialogTrigger>
    <DialogContent className="max-h-[85dvh] overflow-y-auto sm:max-w-xl">
      <DialogHeader>
        <DialogTitle>Launch handoff</DialogTitle>
        <DialogDescription>Review the saved plan before sharing. Message links are not included.</DialogDescription>
      </DialogHeader>
      <Textarea aria-label="Launch handoff preview" rows={8} value={text} readOnly />
      <Button asChild className="justify-self-end"><a href={'data:text/plain;charset=utf-8,' + encodeURIComponent(text)} download="intendant-launch.txt">Download handoff</a></Button>
    </DialogContent>
  </Dialog>;
}
