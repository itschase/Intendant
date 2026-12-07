import { IconExternalLink } from '@tabler/icons-react';
import { useEffect, useEffectEvent, useRef, useState } from 'react';
import type { SocialAlertMessage, SocialDeliveryMessageDetails } from '../../shared/types';
import { readSocialAlertMessage } from '../../shared/social-alert-message';
import { SocialAlertComposer } from '@/components/SocialAlertComposer';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Skeleton } from '@/components/ui/skeleton';
import { isSafeDiscordMessageUrl } from '@/lib/discord-urls';

export type LoadSocialDeliveryMessage = (deliveryId: string) => Promise<SocialDeliveryMessageDetails>;
export type SaveSocialDeliveryMessage = (deliveryId: string, message: SocialAlertMessage) => Promise<SocialDeliveryMessageDetails>;

interface SocialDeliveryEditorProps {
  deliveryId: string;
  eventTitle: string;
  onLoad: LoadSocialDeliveryMessage;
  onSave: SaveSocialDeliveryMessage;
  onClose: () => void;
  onSaved: () => void;
  onRestoreFocus: () => void;
}

export function SocialDeliveryEditor({ deliveryId, eventTitle, onLoad, onSave, onClose, onSaved, onRestoreFocus }: SocialDeliveryEditorProps) {
  const [loaded, setLoaded] = useState<{ details?: SocialDeliveryMessageDetails; error?: string }>();
  const [draft, setDraft] = useState<SocialAlertMessage>();
  const [attempt, setAttempt] = useState(0);
  const [saving, setSaving] = useState(false);
  const [saveError, setSaveError] = useState('');
  const submitting = useRef(false);
  const load = useEffectEvent((id: string) => onLoad(id));
  const alive = useRef(false);

  useEffect(() => {
    alive.current = true;
    let active = true;
    void load(deliveryId).then((details) => {
      if (details.deliveryId !== deliveryId) throw new Error('Could not verify the selected Discord message.');
      if (!active) return;
      setLoaded({ details });
      setDraft(details.message);
    }).catch((error: unknown) => {
      if (active) setLoaded({ error: error instanceof Error ? error.message : 'Could not load this Discord message.' });
    });
    return () => { active = false; alive.current = false; };
  }, [attempt, deliveryId]);

  const details = loaded?.details?.deliveryId === deliveryId ? loaded.details : undefined;
  const discordMessageUrl = details?.discordMessageUrl;
  const normalized = draft ? readSocialAlertMessage(draft) : null;
  const changed = normalized && details
    ? JSON.stringify(normalized) !== JSON.stringify(readSocialAlertMessage(details.message))
    : false;

  async function save() {
    if (!normalized || !changed || submitting.current) return;
    submitting.current = true;
    setSaving(true);
    setSaveError('');
    try {
      const result = await onSave(deliveryId, normalized);
      if (result.deliveryId !== deliveryId) throw new Error('Could not confirm the selected Discord message was updated.');
      if (alive.current) onSaved();
    } catch (error) {
      if (alive.current) setSaveError(error instanceof Error ? error.message : 'Could not edit this Discord message.');
    } finally {
      submitting.current = false;
      if (alive.current) setSaving(false);
    }
  }

  return (
    <Dialog open onOpenChange={(open) => { if (!open && !submitting.current) onClose(); }}>
      <DialogContent
        className="max-h-[calc(100dvh-1rem)] min-w-0 gap-4 overflow-y-auto p-4 sm:max-h-[calc(100dvh-2rem)] sm:max-w-3xl sm:p-6 lg:max-w-5xl"
        showCloseButton={!saving}
        onCloseAutoFocus={(event) => { event.preventDefault(); onRestoreFocus(); }}
      >
        <DialogHeader className="pr-8">
          <DialogTitle>Edit sent Discord message</DialogTitle>
          <DialogDescription>
            Update this message in place. No new post, role ping, or alert setting change.
          </DialogDescription>
        </DialogHeader>
        <div className="flex min-w-0 flex-wrap items-center justify-between gap-2 border-y border-border py-3 text-sm">
          <div className="min-w-0 space-y-1">
            <p className="break-words font-medium">{details?.eventTitle ?? eventTitle}</p>
            {details ? <p className="break-words text-muted-foreground">Destination: #{details.channelName}</p> : null}
          </div>
          {isSafeDiscordMessageUrl(discordMessageUrl) ? (
            <Button asChild size="sm" variant="outline">
              <a href={discordMessageUrl} target="_blank" rel="noopener noreferrer">
                <IconExternalLink aria-hidden="true" /> Open in Discord{' '}<span className="sr-only"> (new tab)</span>
              </a>
            </Button>
          ) : null}
        </div>
        {!loaded ? (
          <div className="space-y-3" role="status">
            <span className="sr-only">Loading sent message</span>
            <Skeleton className="h-8 w-full" />
            <Skeleton className="h-28 w-full" />
          </div>
        ) : null}
        {loaded?.error ? (
          <div className="space-y-2">
            <p role="alert" className="text-sm text-destructive">{loaded.error}</p>
            <Button size="sm" variant="outline" onClick={() => { setLoaded(undefined); setAttempt((n) => n + 1); }}>Retry load</Button>
          </div>
        ) : null}
        <form onSubmit={(event) => { event.preventDefault(); void save(); }} aria-busy={saving || undefined} className="min-w-0 space-y-4">
          {details && draft ? (
            <fieldset disabled={saving} className="min-w-0">
              <SocialAlertComposer provider={details.provider} value={draft} onChange={setDraft}
                previewVariables={details.previewVariables} senderName={details.senderName} senderAvatarUrl={details.senderAvatarUrl} />
            </fieldset>
          ) : null}
          {draft && !normalized ? <p role="alert" className="text-sm text-destructive">Check the alert message settings and accent color.</p> : null}
          {saveError ? <p role="alert" className="text-sm text-destructive">{saveError}</p> : null}
          <DialogFooter>
            <Button type="button" variant="outline" disabled={saving} onClick={onClose}>Cancel</Button>
            <Button type="submit" disabled={!changed || saving}>{saving ? 'Saving changes…' : 'Save changes'}</Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

