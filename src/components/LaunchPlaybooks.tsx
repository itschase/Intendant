import { useId, useRef, useState } from 'react';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle, DialogTrigger } from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { launchView, launchWorkspaces, type LaunchPlan } from '@/lib/launch-desk';
import { draftFromLaunchPlaybook, exportLaunchPlaybook, MAX_PLAYBOOK_BYTES, parseLaunchPlaybook, starterPlaybooks, type LaunchPlaybook } from '@/lib/launch-playbooks';

function PlaybookSteps({ playbook }: { playbook: LaunchPlaybook }) {
  return <ol className="divide-y rounded-md border" aria-label="Playbook steps">
    {playbook.steps.map((step, index) => <li key={index} className="px-3 py-2 text-sm">
      <p className="break-words font-medium">{index + 1}. {step.title}</p>
      <p className="text-xs text-muted-foreground">{launchWorkspaces[step.workspace].label}{step.view && ' / ' + launchView(step.workspace, step.view)?.label}</p>
    </li>)}
  </ol>;
}

export function LaunchPlaybooks({ onDraft, disabled }: { onDraft: (draft: LaunchPlan) => void; disabled: boolean }) {
  const id = useId();
  const generation = useRef(0);
  const [open, setOpen] = useState(false);
  const [preview, setPreview] = useState<LaunchPlaybook>();
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);
  function pick(template: LaunchPlaybook) {
    generation.current++;
    setLoading(false); setError(''); setPreview(template);
  }
  async function read(file: File | undefined) {
    const current = ++generation.current;
    setPreview(undefined); setError(''); setLoading(false);
    if (!file) return;
    if (file.size > MAX_PLAYBOOK_BYTES) { setError('This file exceeds the 16 KB playbook limit.'); return; }
    setLoading(true);
    try {
      const template = parseLaunchPlaybook(await file.text());
      if (generation.current !== current) return;
      if (template) setPreview(template);
      else setError('This file is not a valid Intendant launch playbook.');
    } catch {
      if (generation.current === current) setError('Could not read this playbook file.');
    } finally { if (generation.current === current) setLoading(false); }
  }
  return <Dialog open={open} onOpenChange={value => {
    generation.current++;
    setOpen(value); setPreview(undefined); setError(''); setLoading(false);
  }}>
    <DialogTrigger asChild><Button type="button" variant="outline" disabled={disabled}>Launch playbooks</Button></DialogTrigger>
    <DialogContent className="max-h-[85dvh] overflow-y-auto">
      <DialogHeader><DialogTitle>Launch playbooks</DialogTitle>
        <DialogDescription>Start a checklist from a starter or an exported playbook. Nothing is saved until you save the draft.</DialogDescription>
      </DialogHeader>
      <div className="flex flex-wrap gap-2" role="group" aria-label="Starter playbooks">
        {starterPlaybooks.map(template => <Button key={template.title} type="button" size="sm" variant="outline"
          aria-pressed={preview === template} onClick={() => pick(template)}>{template.title}</Button>)}
      </div>
      <div className="space-y-1">
        <Label htmlFor={id}>Import playbook file</Label>
        <Input id={id} type="file" accept=".json,application/json" onChange={event => {
          const file = event.currentTarget.files?.[0];
          event.currentTarget.value = '';
          void read(file);
        }} />
      </div>
      {loading && <p role="status" className="text-sm">Reading playbook…</p>}
      {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
      {preview && <div className="space-y-2">
        <h3 className="break-words text-sm font-semibold">{preview.title}</h3>
        <PlaybookSteps playbook={preview} />
        <Button type="button" disabled={disabled} onClick={() => {
          setOpen(false); setPreview(undefined); onDraft(draftFromLaunchPlaybook(preview));
        }}>Use as new draft</Button>
      </div>}
    </DialogContent>
  </Dialog>;
}

export function ExportLaunchPlaybook({ plan }: { plan: LaunchPlan }) {
  const template = exportLaunchPlaybook(plan);
  if (!template) return null;
  const href = 'data:application/json;charset=utf-8,' + encodeURIComponent(JSON.stringify(template, null, 2));
  return <Dialog>
    <DialogTrigger asChild><Button type="button" variant="outline">Export playbook</Button></DialogTrigger>
    <DialogContent className="max-h-[85dvh] overflow-y-auto">
      <DialogHeader><DialogTitle>Export playbook</DialogTitle><DialogDescription>
        Review the saved title and step names before sharing. Dates, progress, Discord receipts and IDs are not exported.
      </DialogDescription></DialogHeader>
      <p className="break-words text-sm font-semibold">{template.title}</p>
      <PlaybookSteps playbook={template} />
      <Button asChild><a href={href} download="intendant-launch-playbook.json">Download playbook</a></Button>
    </DialogContent>
  </Dialog>;
}
