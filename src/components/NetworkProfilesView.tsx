import { useEffect, useId, useState, type FormEvent } from 'react';
import { toast } from 'sonner';
import { profileDescriptionLimit, profileLabelLimit, type NetworkProfileChange, type NetworkProfiles } from '../../shared/network-profiles';
import { Button } from './ui/button';
import { Input } from './ui/input';
import { Label } from './ui/label';
import { Skeleton } from './ui/skeleton';
import { Textarea } from './ui/textarea';

type Props = {
  guildId: string;
  csrfToken: string | null;
  accountId?: string;
  fixture?: boolean;
};
const sample: NetworkProfiles = {
  networkName: 'Community network',
  serverName: 'Community server',
  network: { displayName: '', description: '', accentHex: '', version: 0 },
  server: { label: '', description: '', version: 0 },
};

function ProfileForm({ initial, placeholder, canSave, save }: {
  initial: NetworkProfileChange;
  placeholder: string;
  canSave: boolean;
  save: (change: NetworkProfileChange) => Promise<void>;
}) {
  const network = initial.scope === 'network';
  const initialLabel = initial.scope === 'network' ? initial.displayName : initial.label;
  const initialAccent = initial.scope === 'network' ? initial.accentHex : '';
  const [label, setLabel] = useState(initialLabel);
  const [description, setDescription] = useState(initial.description);
  const [accentHex, setAccentHex] = useState(initialAccent);
  const [working, setWorking] = useState(false);
  const id = useId();
  const color = accentHex.trim().toUpperCase();
  const colorValid = !color || /^#[0-9A-F]{6}$/.test(color);
  const changed = label.trim() !== initialLabel || description.trim() !== initial.description || color !== initialAccent;

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!canSave || !changed || working || !colorValid) return;
    setWorking(true);
    try {
      if (network) await save({ scope: 'network', version: initial.version, displayName: label, description, accentHex: color });
      else await save({ scope: 'server', version: initial.version, label, description });
    } finally {
      setWorking(false);
    }
  }

  return (
    <form onSubmit={submit} className="min-w-0 space-y-3 rounded-lg border bg-card p-4">
      <div className="space-y-1">
        <h3 className="text-sm font-semibold">{network ? 'Network profile' : 'Server profile'}</h3>
        <p className="text-xs text-muted-foreground">{network ? 'Private name and branding for this network workspace.' : 'Private details for this server only.'}</p>
      </div>
      <div className="grid gap-1.5">
        <Label htmlFor={id + '-label'}>{network ? 'Network display name' : 'Server label'}</Label>
        <Input id={id + '-label'} placeholder={placeholder} maxLength={profileLabelLimit} disabled={working} value={label} onChange={event => setLabel(event.target.value)} />
      </div>
      <div className="grid gap-1.5">
        <Label htmlFor={id + '-description'}>{network ? 'Network description' : 'Server description'}</Label>
        <Textarea id={id + '-description'} rows={2} maxLength={profileDescriptionLimit} disabled={working} value={description} onChange={event => setDescription(event.target.value)} />
      </div>
      {network ? (
        <div className="grid gap-1.5">
          <Label htmlFor={id + '-accent'}>Brand accent</Label>
          <div className="flex items-center gap-2">
            <Input id={id + '-accent'} value={accentHex} disabled={working} maxLength={7} placeholder="#AABBCC" className="w-32" autoComplete="off"
              aria-invalid={!colorValid} aria-describedby={!colorValid ? id + '-color-error' : undefined}
              onChange={event => setAccentHex(event.target.value)} />
            <span aria-hidden className="size-8 shrink-0 rounded-md border" style={colorValid && color ? { backgroundColor: color } : undefined} />
          </div>
          {!colorValid ? <p id={id + '-color-error'} className="text-xs text-destructive">Enter a six-digit hex color, or leave this blank.</p> : null}
        </div>
      ) : null}
      {network ? (
        <div className="flex items-start gap-2 rounded-md border bg-muted/30 px-3 py-2">
          <span aria-hidden className="mt-1 size-2 shrink-0 rounded-full bg-muted-foreground" style={colorValid && color ? { backgroundColor: color } : undefined} />
          <div className="min-w-0">
            <p className="break-words text-sm font-medium">{label.trim() || placeholder}</p>
            {description.trim() ? <p className="whitespace-pre-wrap break-words text-xs text-muted-foreground">{description.trim()}</p> : null}
          </div>
        </div>
      ) : null}
      <Button size="sm" type="submit" disabled={!canSave || !changed || !colorValid || working}>
        {working ? 'Saving…' : network ? 'Save network profile' : 'Save server profile'}
      </Button>
    </form>
  );
}

function NetworkProfilesContent({ guildId, csrfToken, fixture }: Props) {
  const endpoint = '/api/guilds/' + encodeURIComponent(guildId) + '/network-profile';
  const [data, setData] = useState<NetworkProfiles | null>(fixture ? sample : null);
  const [error, setError] = useState('');
  const [reload, setReload] = useState(0);

  useEffect(() => {
    if (fixture) return;
    const request = new AbortController();
    fetch(endpoint, { cache: 'no-store', signal: request.signal })
      .then(async response => {
        const result = await response.json();
        if (request.signal.aborted) return;
        if (!response.ok) throw new Error(result.error || 'Could not load the profiles.');
        setData(result);
        setError('');
      })
      .catch((failure: unknown) => {
        if (!request.signal.aborted) setError(failure instanceof Error ? failure.message : 'Could not load the profiles.');
      });
    return () => request.abort();
  }, [endpoint, fixture, reload]);

  async function save(change: NetworkProfileChange) {
    if (!csrfToken || fixture) return;
    setError('');
    try {
      const response = await fetch(endpoint, {
        method: 'POST',
        headers: { 'content-type': 'application/json', 'x-csrf-token': csrfToken },
        body: JSON.stringify(change),
      });
      const result = await response.json();
      if (response.status === 401 || response.status === 403) setData(null);
      if (!response.ok) throw new Error(result.error || 'Could not save the profile.');
      const saved = result as NetworkProfiles;
      setData(current => !current ? saved : change.scope === 'network'
        ? { ...current, network: saved.network, networkName: saved.networkName }
        : { ...current, server: saved.server, serverName: saved.serverName });
      toast.success(change.scope === 'network' ? 'Network profile saved.' : 'Server profile saved.');
    } catch (failure) {
      const message = failure instanceof Error ? failure.message : 'Could not save the profile.';
      setError(message);
      toast.error(message);
    }
  }

  return (
    <section aria-label="Network and server profiles" className="space-y-3">
      {error ? (
        <div role="alert" className="flex flex-wrap items-center gap-3">
          <p className="text-sm text-destructive">{error}</p>
          <Button size="sm" variant="outline" onClick={() => { setError(''); setData(null); setReload(value => value + 1); }}>Reload profiles</Button>
        </div>
      ) : null}
      {!data && !error ? <Skeleton className="h-52" /> : null}
      {data ? (
        <div className="grid gap-3 lg:grid-cols-2">
          <ProfileForm key={'server-' + data.server.version} initial={{ scope: 'server', ...data.server }} placeholder={data.serverName} canSave={!fixture && Boolean(csrfToken)} save={save} />
          {data.network ? (
            <ProfileForm key={'network-' + data.network.version} initial={{ scope: 'network', ...data.network }} placeholder={data.networkName ?? 'Network'} canSave={!fixture && Boolean(csrfToken)} save={save} />
          ) : (
            <div className="rounded-lg border bg-card p-4">
              <h3 className="text-sm font-semibold">Network profile</h3>
              <p className="mt-1 text-xs text-muted-foreground">Available on the server that owns the network.</p>
            </div>
          )}
        </div>
      ) : null}
    </section>
  );
}

export function NetworkProfilesView(props: Props) {
  return <NetworkProfilesContent key={(props.accountId ?? '') + ':' + props.guildId + ':' + Boolean(props.fixture)} {...props} />;
}
