import { useEffect, useState } from 'react';
import { toast } from 'sonner';
import type { NetworkSocialDestination, NetworkSocialOptions, NetworkSocialWorkspace } from '../../shared/network-social-alerts';
import type { IntendantAdapter } from '@/lib/data-adapter';
import { buildDashboardPath } from '@/lib/routing';
import { DiscordChannelPicker } from './DiscordChannelPicker';
import { DiscordMultiRolePicker } from './DiscordRolePicker';
import { Button } from './ui/button';
import { Checkbox } from './ui/checkbox';
import { Dialog, DialogClose, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from './ui/dialog';

interface Props {
  guildId: string;
  ruleId: string;
  ruleName: string;
  adapter: IntendantAdapter;
  onClose: () => void;
}

function displayError(value: unknown, fallback: string) {
  return value instanceof Error ? value.message : fallback;
}

const deliveryStatus: Record<NonNullable<NetworkSocialDestination['latest']>['status'], string> = {
  pending: 'Processing', sent: 'Sent', edited: 'Updated', skipped_cooldown: 'Skipped during cooldown',
  skipped_filter: 'Skipped by filter', paused: 'Paused', failed: 'Failed', ambiguous: 'Unconfirmed',
  blocked_permissions: 'Blocked by permissions', rate_limited: 'Rate limited',
};

export function NetworkSocialDestinationsDialog({ guildId, ruleId, ruleName, adapter, onClose }: Props) {
  const [workspace, setWorkspace] = useState<NetworkSocialWorkspace | null>(null);
  const [workspaceError, setWorkspaceError] = useState('');
  const [selection, setSelection] = useState({ guildId: '', channelId: '', roleIds: [] as string[], enabled: true });
  const [options, setOptions] = useState<NetworkSocialOptions | null>(null);
  const [formError, setFormError] = useState('');
  const [busy, setBusy] = useState(false);
  const [workspaceRefresh, setWorkspaceRefresh] = useState(0);

  useEffect(() => {
    let ignore = false;
    void adapter.getNetworkSocialDestinations?.(guildId, ruleId).then(
      value => { if (!ignore) setWorkspace(value); },
      error => { if (!ignore) setWorkspaceError(displayError(error, 'Could not load network servers.')); },
    );
    return () => { ignore = true; };
  }, [adapter, guildId, ruleId, workspaceRefresh]);

  useEffect(() => {
    if (!selection.guildId) return;
    let ignore = false;
    void adapter.getNetworkSocialOptions?.(guildId, ruleId, selection.guildId).then(
      value => { if (!ignore) setOptions(value); },
      error => { if (!ignore) setFormError(displayError(error, 'Could not load Discord channels and roles.')); },
    );
    return () => { ignore = true; };
  }, [adapter, guildId, ruleId, selection.guildId]);

  function pickServer(id: string) {
    if (id === selection.guildId) return;
    const saved = workspace?.destinations.find(item => item.guildId === id);
    setOptions(null);
    setFormError('');
    setSelection({ guildId: id, channelId: saved?.channelId ?? '', roleIds: saved?.roleIds ?? [], enabled: saved?.enabled ?? true });
  }

  function updateDestination(destination: NetworkSocialDestination) {
    setWorkspace(prev => prev && ({
      ...prev, destinations: [...prev.destinations.filter(item => item.guildId !== destination.guildId), destination],
    }));
  }

  async function save() {
    if (busy || !adapter.saveNetworkSocialDestination || !selection.channelId || !options) return;
    setFormError('');
    setBusy(true);
    try {
      const result = await adapter.saveNetworkSocialDestination(guildId, ruleId, selection);
      updateDestination(result);
      toast.success('Network destination saved');
    } catch (error) {
      setFormError(displayError(error, 'Could not save the destination.'));
    } finally {
      setBusy(false);
    }
  }

  async function pause(destination: NetworkSocialDestination) {
    if (busy || !adapter.pauseNetworkSocialDestination) return;
    setFormError('');
    setBusy(true);
    try {
      await adapter.pauseNetworkSocialDestination(guildId, ruleId, destination.guildId);
      updateDestination({ ...destination, enabled: false });
      setSelection(prev => prev.guildId === destination.guildId ? { ...prev, enabled: false } : prev);
      toast.success('Network destination paused');
    } catch (error) {
      setFormError(displayError(error, 'Could not pause the destination.'));
    } finally {
      setBusy(false);
    }
  }

  const validSelection = Boolean(options?.channels.some(channel => channel.id === selection.channelId)) &&
    selection.roleIds.every(id => options?.roles.some(role => role.id === id));
  const serverChoices = workspace?.servers ?? [];

  return (
    <Dialog open onOpenChange={open => { if (!open && !busy) onClose(); }}>
      <DialogContent className="max-h-[90dvh] overflow-y-auto sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>Network destinations</DialogTitle>
          <DialogDescription>{ruleName} · Post new events to connected servers using each server’s own channel and mentions.</DialogDescription>
        </DialogHeader>

        {workspaceError ? <p role="alert" className="text-sm text-destructive">{workspaceError}</p> : null}
        {!workspace && !workspaceError ? <p role="status" className="text-sm text-muted-foreground">Checking network access…</p> : null}
        {workspace && workspace.destinations.length > 0 ? (
          <ul className="divide-y overflow-hidden rounded-md border">
            {workspace.destinations.map(destination => {
              const server = serverChoices.find(item => item.id === destination.guildId);
              return (
                <li key={destination.guildId} className="flex flex-wrap items-center justify-between gap-2 px-3 py-2">
                  <div className="min-w-0">
                    <p className="break-words text-sm font-medium">{server?.name ?? 'Disconnected server'}</p>
                    <p className="break-words text-xs text-muted-foreground">#{destination.channelName} · {destination.enabled ? 'Configured' : 'Paused'}</p>
                    {destination.latest ? <p className="text-xs text-muted-foreground">
                      {deliveryStatus[destination.latest.status]} · <time dateTime={destination.latest.at}>{new Date(destination.latest.at).toLocaleString()}</time>
                    </p> : <p className="text-xs text-muted-foreground">No delivery recorded for these settings.</p>}
                    {destination.ruleId && <a className="text-xs underline" href={buildDashboardPath({
                      guildId: destination.guildId, tab: 'social', ruleId: destination.ruleId,
                    })}>Open destination alert</a>}
                  </div>
                  <div className="flex gap-1">
                    {server ? <Button aria-label={'Edit ' + server.name} type="button" variant="outline" size="sm" disabled={busy} onClick={() => pickServer(server.id)}>Edit</Button> : null}
                    {destination.enabled ? <Button aria-label={'Pause ' + (server?.name ?? destination.channelName)} type="button" variant="ghost" size="sm" disabled={busy} onClick={() => void pause(destination)}>Pause</Button> : null}
                  </div>
                </li>
              );
            })}
          </ul>
        ) : null}

        {workspace && serverChoices.length === 0 ? (
          <p className="text-sm text-muted-foreground">No connected servers where you are an Administrator.</p>
        ) : null}
        {serverChoices.length > 0 ? (
          <div className="grid gap-3">
            <DiscordChannelPicker kind="server" label="Destination server" choices={serverChoices}
              value={selection.guildId} onChange={pickServer} disabled={busy} placeholder="Select a connected server" />
            {selection.guildId && !options && !formError ? <p role="status" className="text-sm text-muted-foreground">Loading Discord channels and roles…</p> : null}
            {options ? <>
              <DiscordChannelPicker label="Destination channel" choices={options.channels}
                value={selection.channelId} onChange={channelId => setSelection(prev => ({ ...prev, channelId }))} disabled={busy} />
              <DiscordMultiRolePicker label="Roles to notify" roles={options.roles} selectedIds={selection.roleIds}
                onChange={roleIds => setSelection(prev => ({ ...prev, roleIds }))} maxSelected={10} disabled={busy} />
              <label className="flex items-center gap-2 text-sm">
                <Checkbox checked={selection.enabled} disabled={busy} onCheckedChange={value => setSelection(prev => ({ ...prev, enabled: value === true }))} />
                Enable delivery
              </label>
              <p className="text-xs text-muted-foreground">Posts as Intendant. Saving copies the source alert’s current message and filters to this server.</p>
            </> : null}
          </div>
        ) : null}
        {formError ? <p role="alert" className="break-words text-sm text-destructive">{formError}</p> : null}

        <DialogFooter>
          {(workspace || workspaceError) && <Button type="button" variant="outline" disabled={busy} onClick={() => {
            setWorkspaceError('');
            setWorkspaceRefresh(value => value + 1);
          }}>Refresh destinations</Button>}
          <DialogClose asChild><Button type="button" variant="outline" disabled={busy}>Close</Button></DialogClose>
          {options ? <Button type="button" disabled={!validSelection || busy}
            onClick={() => void save()}>{busy ? 'Working…' : 'Save destination'}</Button> : null}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
