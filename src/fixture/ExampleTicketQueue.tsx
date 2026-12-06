import { useEffect, useReducer, useRef } from 'react';
import { Badge } from '@/components/ui/badge';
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
import {
  createExampleTicketQueue,
  EXAMPLE_TICKET_LIMIT,
  type ExampleTicketStatus,
  updateExampleTicketQueue,
} from './example-ticket-state';

interface ExampleTicketQueueProps {
  guildId: string;
  guildName: string;
}

const QUEUES: ReadonlyArray<{
  status: ExampleTicketStatus;
  label: string;
  action: 'claim' | 'close' | 'reopen';
  actionLabel: string;
}> = [
  { status: 'open', label: 'Open', action: 'claim', actionLabel: 'Claim ticket' },
  { status: 'claimed', label: 'Claimed', action: 'close', actionLabel: 'Close ticket' },
  { status: 'closed', label: 'Closed', action: 'reopen', actionLabel: 'Reopen ticket' },
];

export function ExampleTicketQueue(props: ExampleTicketQueueProps) {
  return <ScopedExampleTicketQueue key={props.guildId} {...props} />;
}

function ScopedExampleTicketQueue({ guildId, guildName }: ExampleTicketQueueProps) {
  const [queue, dispatch] = useReducer(updateExampleTicketQueue, guildId, createExampleTicketQueue);
  const pendingFocus = useRef<string | null>(null);
  const ticketButtons = useRef(new Map<string, HTMLButtonElement>());

  useEffect(() => {
    if (!pendingFocus.current) return;
    ticketButtons.current.get(pendingFocus.current)?.focus();
    pendingFocus.current = null;
  }, [queue]);
  const counts = QUEUES.map(({ status, label }) => {
    const count = queue.tickets.filter((ticket) => ticket.status === status).length;
    return label + ': ' + count;
  }).join('. ');

  return (
    <Dialog>
      <DialogTrigger asChild>
        <Button type="button" size="sm" variant="outline">Example ticket queue</Button>
      </DialogTrigger>
      <DialogContent showCloseButton={false} className="flex max-h-[calc(100dvh-2rem)] flex-col sm:max-w-xl">
        <DialogHeader>
          <DialogTitle>Example ticket queue</DialogTitle>
          <DialogDescription>
            Synthetic tickets for {guildName}. Nothing is saved or sent to Discord. Switching servers resets this example.
          </DialogDescription>
        </DialogHeader>

        <div className="min-h-0 space-y-4 overflow-y-auto px-0.5">
          <p className="text-sm text-muted-foreground">
            Open a sample ticket, claim it, and close it when resolved. Reopening sends it back to Open.
          </p>
          <div className="flex flex-wrap items-center gap-2">
            <Button
              type="button"
              size="sm"
              disabled={queue.tickets.length >= EXAMPLE_TICKET_LIMIT}
              onClick={() => dispatch({ type: 'open', guildId })}
            >
              Open sample ticket
            </Button>
            {queue.tickets.length >= EXAMPLE_TICKET_LIMIT ? (
              <p className="text-sm text-muted-foreground">Example ticket limit reached.</p>
            ) : null}
          </div>
          <p role="status" className="sr-only">{counts}</p>
          {QUEUES.map(({ status, label, action, actionLabel }) => {
            const tickets = queue.tickets.filter((ticket) => ticket.status === status);
            return (
              <section key={status} aria-label={label + ' tickets'} className="space-y-2">
                <div className="flex items-center gap-2">
                  <h3 className="text-sm font-medium">{label}</h3>
                  <Badge variant="outline">{tickets.length}</Badge>
                </div>
                {tickets.length === 0 ? <p className="text-sm text-muted-foreground">No {status} tickets.</p> : (
                  <ul className="divide-y divide-border rounded-lg border border-border">
                    {tickets.map((ticket) => (
                      <li key={ticket.reference} className="flex flex-wrap items-center justify-between gap-2 p-2.5">
                        <div className="min-w-0">
                          <p className="font-medium">{ticket.subject}</p>
                          <p className="font-mono text-xs text-muted-foreground wrap-anywhere">{ticket.reference}</p>
                        </div>
                        <Button
                          type="button"
                          size="sm"
                          variant="outline"
                          aria-label={actionLabel + ': ' + ticket.subject}
                          ref={(button) => {
                            if (button) ticketButtons.current.set(ticket.reference, button);
                            else ticketButtons.current.delete(ticket.reference);
                          }}
                          onClick={() => {
                            pendingFocus.current = ticket.reference;
                            dispatch({ type: action, guildId, reference: ticket.reference });
                          }}
                        >
                          {actionLabel}
                        </Button>
                      </li>
                    ))}
                  </ul>
                )}
              </section>
            );
          })}
        </div>

        <DialogFooter showCloseButton />
      </DialogContent>
    </Dialog>
  );
}
