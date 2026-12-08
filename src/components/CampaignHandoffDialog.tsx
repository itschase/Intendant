import { useId, useRef, useState } from 'react';
import { Button } from '@/components/ui/button';
import { Checkbox } from '@/components/ui/checkbox';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { CAMPAIGN_HANDOFF_BYTES, exportCampaignHandoff, importCampaignHandoff } from '@/lib/campaign-handoff';
import { CAMPAIGN_FORMATS, type CampaignBrief } from '@/lib/campaign-briefs';
import { formatCampaignDate } from '@/lib/campaign-agenda';
import { CONTENT_BUNDLE_PLATFORM_LABELS } from '../../shared/content-bundles';

type Props = { onClose: () => void } & (
  { mode: 'export'; brief: CampaignBrief }
  | { mode: 'import'; onImport: (brief: CampaignBrief) => void }
);

export function CampaignHandoffDialog(props: Props) {
  const [includeNotes, setIncludeNotes] = useState(false);
  const [opened, setOpened] = useState<CampaignBrief | null>(null);
  const [error, setError] = useState('');
  const [reading, setReading] = useState(false);
  const field = useId();
  const readGeneration = useRef(0);
  const exporting = props.mode === 'export';
  const exportFile = exporting ? exportCampaignHandoff(props.brief, includeNotes) : '';

  async function read(file: File | undefined) {
    const generation = ++readGeneration.current;
    setOpened(null);
    setError('');
    if (!file) { setReading(false); return; }
    if (file.size > CAMPAIGN_HANDOFF_BYTES) {
      setReading(false);
      setError('This file is too large. Choose one campaign brief file (up to 24 KB).');
      return;
    }
    setReading(true);
    try {
      const candidate = importCampaignHandoff(await file.text());
      if (generation !== readGeneration.current) return;
      if (candidate) setOpened(candidate);
      else setError('This file is not a valid Intendant campaign brief.');
    } catch {
      if (generation === readGeneration.current) setError('Could not read this file.');
    } finally {
      if (generation === readGeneration.current) setReading(false);
    }
  }

  function close() {
    readGeneration.current++;
    props.onClose();
  }

  return <Dialog open onOpenChange={open => { if (!open) close(); }}>
    <DialogContent className="max-h-[calc(100dvh-2rem)] overflow-y-auto">
      <DialogHeader>
        <DialogTitle>{exporting ? 'Export saved brief' : 'Import campaign brief'}</DialogTitle>
        <DialogDescription>{exporting
          ? 'The file includes the message, links, and target date.'
          : 'Open an Intendant brief file to preview it. Importing creates a new draft.'}</DialogDescription>
      </DialogHeader>
      {exporting ? <div className="space-y-3">
        <p className="break-words font-medium">{props.brief.bundle.title}</p>
        {props.brief.notes && <div className="flex items-center gap-2">
          <Checkbox id={field} checked={includeNotes} onCheckedChange={value => setIncludeNotes(value === true)} />
          <Label htmlFor={field}>Include private notes</Label>
        </div>}
        {includeNotes && <p className="text-sm text-muted-foreground">Anyone with the file can read these notes.</p>}
      </div> : <div className="space-y-3">
        <div className="space-y-1.5">
          <Label htmlFor={field}>Campaign brief file (.json)</Label>
          <Input id={field} type="file" accept=".json,application/json" onChange={event => void read(event.target.files?.[0])} />
        </div>
        {reading && <p role="status" className="text-sm text-muted-foreground">Reading file…</p>}
        {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
        {opened && <section aria-label="Import preview" className="min-w-0 space-y-2 rounded-lg border p-3 text-sm">
          <p className="break-words font-semibold">{opened.bundle.title}</p>
          <p className="text-muted-foreground">{CAMPAIGN_FORMATS[opened.format]} · {opened.launchDate ? formatCampaignDate(opened.launchDate) : 'No target date'}</p>
          {opened.bundle.description && <p className="whitespace-pre-wrap break-words">{opened.bundle.description}</p>}
          <ul className="space-y-2">
            {opened.bundle.links.map(link => <li key={link.id} className="break-words">
              {link.label || 'Unnamed link'} · {CONTENT_BUNDLE_PLATFORM_LABELS[link.platform]}
              {link.id === opened.bundle.primaryId && ' (primary)'}
              {link.url && <span className="block text-xs text-muted-foreground">{link.url}</span>}
            </li>)}
          </ul>
          {opened.notes && <details>
            <summary className="cursor-pointer font-medium">Private notes included</summary>
            <p className="whitespace-pre-wrap break-words">{opened.notes}</p>
          </details>}
        </section>}
      </div>}
      <DialogFooter>
        <Button type="button" variant="outline" onClick={close}>Cancel</Button>
        {exporting ? <Button asChild>
          <a href={'data:application/json;charset=utf-8,' + encodeURIComponent(exportFile)}
            download="intendant-campaign-brief.json">Download brief</a>
        </Button> : <Button type="button" disabled={!opened || reading} onClick={() => {
          if (opened) props.onImport(opened);
        }}>Open as new draft</Button>}
      </DialogFooter>
    </DialogContent>
  </Dialog>;
}
