import { useRef, useState } from 'react';
import type { NetworkWorkspace } from '../../shared/network-console';
import { connectionPlanLimit, canPlanServer, describeConnectionPlanRow, readConnectionPlan, writeConnectionPlan, type NetworkPlanServer } from '../lib/network-connection-plan';
import { DiscordChannelPicker } from './DiscordChannelPicker';
import { Button } from './ui/button';

type Props = {
  storageKey: string;
  source: NetworkPlanServer;
  servers: readonly NetworkPlanServer[];
  workspace: NetworkWorkspace;
  disabled: boolean;
  onReview: (id: string) => void;
  onConnections: (id: string) => void;
};

export function NetworkConnectionPlan({ storageKey, source, servers, workspace, disabled, onReview, onConnections }: Props) {
  const [ids, setIds] = useState(() => readConnectionPlan(storageKey).filter(id => id !== source.id));
  const heading = useRef<HTMLHeadingElement>(null);
  const [feedback, setFeedback] = useState('');
  const available = servers.filter(server => server.id !== source.id && canPlanServer(server));
  const peerMap = new Map(available.map(server => [server.id, server]));
  const choices = available.filter(server => !ids.includes(server.id)).sort((a, b) => a.name.localeCompare(b.name) || a.id.localeCompare(b.id))
    .map(server => ({
      id: server.id,
      name: server.name,
      detail: describeConnectionPlanRow(source, server, workspace).label,
    }));
  const full = ids.length >= connectionPlanLimit;

  function update(next: string[], restoreFocus = false) {
    if (!writeConnectionPlan(storageKey, next)) {
      setFeedback('This browser could not save the plan.');
      return;
    }
    if (restoreFocus) heading.current?.focus();
    setIds(next);
    setFeedback('');
  }

  return <section aria-labelledby="network-plan-heading" className="space-y-4 rounded-xl border p-4 sm:p-5">
    <header className="flex flex-wrap items-start justify-between gap-x-4 gap-y-2">
      <div>
        <h2 id="network-plan-heading" ref={heading} tabIndex={-1} className="font-semibold">Connection plan</h2>
        <p className="text-sm text-muted-foreground">Shortlist servers in this browser, then review them one at a time.</p>
      </div>
      <p aria-live="polite" className="text-sm tabular-nums text-muted-foreground">{ids.length} of {connectionPlanLimit} servers</p>
    </header>
    {choices.length > 0 && !full && <DiscordChannelPicker kind="server" label="Add server to plan" className="max-w-md"
      choices={choices} value="" onChange={id => {
        if (choices.some(choice => choice.id === id) && !ids.includes(id)) update([...ids, id], choices.length === 1 || ids.length + 1 === connectionPlanLimit);
      }} />}
    {full && <p className="text-sm text-muted-foreground">Remove a server to make room for another.</p>}
    {!ids.length && !choices.length && <p className="text-sm text-muted-foreground">No other managed servers are available to plan.</p>}
    {feedback && <p role="alert" className="text-sm text-destructive">{feedback}</p>}
    {ids.length > 0 && <ul className="divide-y border-y">
      {ids.map(id => {
        const peer = peerMap.get(id);
        const title = peer?.name ?? 'Unavailable server';
        const row = describeConnectionPlanRow(source, peer, workspace);
        return <li key={id} className="grid gap-2 py-3 sm:grid-cols-[minmax(0,1fr)_auto] sm:items-center">
          <div className="min-w-0">
            <p className="break-words text-sm font-medium">{title}</p>
            <p className="text-sm">{row.label}</p>
            <p className="break-words text-sm text-muted-foreground">{row.detail}</p>
          </div>
          <div className="flex flex-wrap gap-1.5">
            {row.next === 'review' && <Button type="button" size="sm" variant="outline" disabled={disabled}
              aria-label={`Review connection for ${title}`} onClick={() => onReview(id)}>Review connection</Button>}
            {row.next === 'connections' && <Button type="button" size="sm" variant="outline"
              aria-label={`View connection for ${title}`} onClick={() => onConnections(id)}>View connection</Button>}
            <Button type="button" size="sm" variant="ghost" aria-label={`Remove ${title} from plan`}
              onClick={() => update(ids.filter(value => value !== id), true)}>Remove</Button>
          </div>
        </li>;
      })}
    </ul>}
  </section>;
}
