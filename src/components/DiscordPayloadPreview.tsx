import { useState } from 'react';
import type { EmbedValidationResult } from '../../shared/embed-validation';
import { Button } from '@/components/ui/button';

export function DiscordPayloadPreview({ validation }: { validation: EmbedValidationResult }) {
  const [copyStatus, setCopyStatus] = useState('');
  const [open, setOpen] = useState(false);
  if (!validation.valid) return null;
  const json = open ? JSON.stringify(validation.discordPayload, (key, value: unknown) =>
    key === 'url' && typeof value === 'string'
      ? value.replace(/(\/api\/media\/public\/[^/?#]+\/)[^/?#]+/g, '$1[redacted]')
      : value, 2) : '';
  return <details className="min-w-0 rounded-md border px-3 py-2" onToggle={event => setOpen(event.currentTarget.open)}>
    <summary className="cursor-pointer text-sm font-medium">Preview JSON</summary>
    {open && <div className="mt-2 space-y-2">
      <p className="text-xs text-muted-foreground">Message body only. Private media keys are hidden.</p>
      <pre tabIndex={0} aria-label="Discord message JSON" className="max-h-56 overflow-auto whitespace-pre-wrap break-all rounded bg-muted p-2 text-xs">{json}</pre>
      <div className="flex flex-wrap items-center gap-2">
        <Button type="button" size="sm" variant="outline" onClick={async () => {
          try { await navigator.clipboard.writeText(json); setCopyStatus('Copied JSON.'); }
          catch { setCopyStatus('Could not copy automatically. Select the JSON to copy it.'); }
        }}>Copy JSON</Button>
        <span role="status" className="text-xs text-muted-foreground">{copyStatus}</span>
      </div>
    </div>}
  </details>;
}
