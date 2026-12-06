import type { DiscordNativeAuditEntry } from '../../shared/types';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from '@/components/ui/dialog';

interface ExampleModerationCaseProps {
  guildId: string;
  entry: DiscordNativeAuditEntry;
}

export function ExampleModerationCase({ guildId, entry }: ExampleModerationCaseProps) {
  // The composite reference is stable across reopening without storing a case.
  const reference = ['EXAMPLE', guildId, entry.source, entry.id].join(':');

  return (
    <Dialog>
      <DialogTrigger asChild>
        <Button
          type="button"
          size="sm"
          variant="outline"
          aria-label={'View example case for ' + entry.actionLabel}
          className="mt-2"
        >
          View example case
        </Button>
      </DialogTrigger>
      <DialogContent showCloseButton={false}>
        <DialogHeader>
          <DialogTitle>Example moderation case</DialogTitle>
          <DialogDescription>
            Synthetic fixture only. This is not a live case and cannot change anything in Discord.
          </DialogDescription>
        </DialogHeader>
        <dl className="grid gap-3">
          <div className="grid gap-0.5">
            <dt className="text-muted-foreground">Case reference</dt>
            <dd className="font-mono wrap-anywhere">{reference}</dd>
          </div>
          <div className="grid gap-0.5">
            <dt className="text-muted-foreground">Action</dt>
            <dd>{entry.actionLabel}</dd>
          </div>
          <div className="grid gap-0.5">
            <dt className="text-muted-foreground">Source</dt>
            <dd>Discord native audit (fixture)</dd>
          </div>
          <div className="grid gap-0.5">
            <dt className="text-muted-foreground">Audit entry ID</dt>
            <dd className="font-mono wrap-anywhere">{entry.id}</dd>
          </div>
        </dl>
        <DialogFooter showCloseButton />
      </DialogContent>
    </Dialog>
  );
}
