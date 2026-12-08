import { buildDashboardPath } from '@/lib/routing';
import { DiscordChannelPicker } from './DiscordChannelPicker';
import { RolePanelRehearsal } from './RolePanelRehearsal';
import { RolePanelPublicationReview } from './RolePanelPublicationReview';
import { ColorRolesView } from './ColorRolesView';
import { useEffect, useState } from 'react';
import { parseRolePanelSettings, type RolePanel, type RolePanelSettings } from '../../shared/role-panels';
import type { AutoRoleOption } from './AutoRolesCard';
import { Alert, AlertDescription } from '@/components/ui/alert';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Skeleton } from '@/components/ui/skeleton';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { Textarea } from '@/components/ui/textarea';

type Choice = { id: string; name: string };
type Inventory = { channels: Choice[]; roles: Choice[]; prerequisites: Choice[]; canReadAuditLog: boolean };
type State = { panels: RolePanel[]; inventory: Inventory | null };
type Props = {
  purpose?: 'fan-subscriptions';
  guildId: string;
  roles?: AutoRoleOption[];
  channels?: (Choice & { type: number })[];
  csrfToken: string | null;
  fixture: boolean;
  panelTab?: 'role-panels' | 'color-roles';
  onPanelTabChange?: (tab: 'role-panels' | 'color-roles') => void;
};
const fixtureOptions: Inventory = {
  channels: [{ id: '910000000000000001', name: 'choose-roles' }],
  roles: [{ id: '920000000000000001', name: 'Announcements' }, { id: '920000000000000002', name: 'Game nights' }],
  prerequisites: [{ id: '920000000000000003', name: 'Member' }],
  canReadAuditLog: true,
};
const blank = (purpose?: 'fan-subscriptions'): RolePanelSettings => ({
  ...(purpose ? { purpose } : {}),
  title: purpose ? 'Choose your creator alerts' : '',
  description: purpose ? 'Choose the creator and platform alerts you want to follow. Use this panel again to change your choices.' : '',
  channelId: '', layout: 'buttons', mode: purpose ? 'many' : 'one', prerequisiteRoleId: null,
  options: [{ roleId: '', label: '' }],
});
const newKey = () => crypto.randomUUID().replaceAll('-', '');

function PanelSelect({ id, label, value, choices, onChange, disabled, className }: {
  id: string; label: string; value: string; choices: Choice[]; onChange: (value: string) => void; disabled?: boolean; className?: string;
}) {
  return <div className={className ?? 'space-y-1.5'}>
    <Label htmlFor={id}>{label}</Label>
    <Select value={value} onValueChange={onChange} disabled={disabled || !choices.length}>
      <SelectTrigger id={id} className="w-full"><SelectValue placeholder={choices.length ? 'Choose…' : 'None available'} /></SelectTrigger>
      <SelectContent>
        {value && !choices.some(choice => choice.id === value) && <SelectItem value={value} disabled>Unavailable ({value})</SelectItem>}
        {choices.map(choice => <SelectItem key={choice.id} value={choice.id}>{choice.name}</SelectItem>)}
      </SelectContent>
    </Select>
  </div>;
}

export function RolePanelsView(props: Props) {
  const [localTab, setLocalTab] = useState<'role-panels' | 'color-roles'>(props.panelTab ?? 'role-panels');
  const activeTab = props.purpose ? 'role-panels' : (props.panelTab ?? localTab);
  const setTab = (next: 'role-panels' | 'color-roles') => {
    setLocalTab(next);
    props.onPanelTabChange?.(next);
  };
  if (props.purpose) return <RolePanelWorkspace key={props.guildId + ':' + props.purpose} {...props} />;
  return (
    <Tabs className="gap-4" value={activeTab} activationMode="manual" onValueChange={(v) => setTab(v === 'color-roles' ? 'color-roles' : 'role-panels')}>
      <TabsList aria-label="Role pickers">
        <TabsTrigger value="role-panels">Role panels</TabsTrigger>
        <TabsTrigger value="color-roles">Color roles</TabsTrigger>
      </TabsList>
      <TabsContent value="role-panels">
        <RolePanelWorkspace key={props.guildId} {...props} />
      </TabsContent>
      <TabsContent value="color-roles">
        <ColorRolesView
          key={'color-roles:' + props.guildId + ':' + props.fixture}
          guildId={props.guildId}
          roles={props.roles}
          channels={props.channels}
          csrfToken={props.csrfToken}
          fixture={props.fixture}
        />
      </TabsContent>
    </Tabs>
  );
}

export function FanSubscriptionsView(props: Omit<Props, 'purpose'>) {
  return <RolePanelsView {...props} purpose="fan-subscriptions" />;
}

function RolePanelWorkspace({ guildId, roles, channels, csrfToken, fixture, purpose }: Props) {
  const endpoint = '/api/guilds/' + encodeURIComponent(guildId) + '/community/role-panels';
  const storage = 'intendant:fixture:role-panels:' + guildId;
  const [state, setState] = useState<State>();
  const [selected, setSelected] = useState<RolePanel | null>(null);
  const [draft, setDraft] = useState(() => blank(purpose));
  const [refresh, setRefresh] = useState(0);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  useEffect(() => {
    const controller = new AbortController();
    async function load() {
      if (fixture) {
        const inventory = { ...fixtureOptions,
          channels: channels?.length ? channels.filter(channel => [0, 5].includes(channel.type)) : fixtureOptions.channels,
          roles: roles?.length ? roles.filter(role => !role.isEveryone && role.manageability === 'manageable') : fixtureOptions.roles,
          prerequisites: roles?.length ? roles.filter(role => !role.isEveryone) : fixtureOptions.prerequisites,
        };
        return { panels: JSON.parse(localStorage.getItem(storage) ?? '[]') as RolePanel[], inventory };
      }
      const response = await fetch(endpoint, { signal: controller.signal, credentials: 'same-origin' });
      if (!response.ok) {
        const detail = await response.json().catch(() => null);
        throw new Error(detail?.error ?? 'Could not load role panels.');
      }
      return response.json() as Promise<State>;
    }
    void load().then(data => { if (!controller.signal.aborted) setState(data); }, failure => {
      if (!controller.signal.aborted) setError(failure instanceof Error ? failure.message : 'Could not load role panels.');
    });
    return () => controller.abort();
  }, [channels, endpoint, fixture, refresh, roles, storage]);

  function open(panel: RolePanel | null) {
    setSelected(panel);
    setDraft(panel ?? blank(purpose));
    setError('');
    setNotice('');
  }

  async function persist(action: 'save' | 'publish' | 'disable') {
    setBusy(true);
    setError('');
    setNotice('');
    try {
      const settings = parseRolePanelSettings(draft);
      if (action !== 'disable' && !settings) throw new Error('Choose a channel, name this panel, and give each role a distinct option.');
      let panel: RolePanel;
      let controlsRemoved = true;
      if (fixture) {
        if (action === 'disable' && !selected) return;
        panel = { ...(settings ?? selected!), id: selected?.id ?? newKey(), revision: newKey(),
          messageId: action === 'publish' ? selected?.messageId ?? '930000000000000001' : selected?.messageId ?? null,
          enabled: action === 'publish' };
        localStorage.setItem(storage, JSON.stringify([...(state?.panels ?? []).filter(item => item.id !== panel.id), panel]));
      } else {
        const response = await fetch(endpoint, {
          method: 'POST', credentials: 'same-origin',
          headers: { 'Content-Type': 'application/json', 'X-CSRF-Token': csrfToken ?? '' },
          body: JSON.stringify({ action, id: selected?.id, revision: selected?.revision, settings }),
        });
        const result = await response.json().catch(() => null);
        if (!response.ok || !result?.panel) throw new Error(result?.error ?? 'Could not save this role panel.');
        panel = result.panel as RolePanel;
        controlsRemoved = result.controlsRemoved === true;
      }
      open(panel);
      setState(previous => previous ? { ...previous, panels: [...previous.panels.filter(item => item.id !== panel.id), panel]
        .sort((a, b) => a.title.localeCompare(b.title)) } : previous);
      setNotice(action === 'save' ? 'Draft saved.' : action === 'disable'
        ? controlsRemoved ? 'Panel disabled. Existing roles were kept.' : 'Panel disabled. Discord controls could not be cleared.'
        : fixture ? 'Fixture preview updated. Nothing was posted to Discord.'
          : selected?.messageId ? 'Discord message updated.' : 'Role panel posted.');
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : 'Could not save this role panel.');
    } finally { setBusy(false); }
  }

  const inventory = state?.inventory;
  const valid = Boolean(parseRolePanelSettings(draft));
  // The renderer needs valid options, but rehearsal does not require a destination.
  const rehearsal = parseRolePanelSettings({ ...draft, channelId: draft.channelId || '100000000000000000' });
  const rehearsalRoles = inventory ? new Map(inventory.roles.map(role => [role.id, role.name])) : null;
  const max = draft.layout === 'buttons' ? 5 : 10;
  const editable = fixture || Boolean(csrfToken);
  const canSave = editable && valid && !busy && Boolean(inventory);
  const update = <K extends keyof RolePanelSettings>(key: K, value: RolePanelSettings[K]) =>
    setDraft(previous => ({ ...previous, [key]: value }));
  const visiblePanels = state?.panels.filter(panel => panel.purpose === purpose) ?? [];
  return <section className="space-y-4" aria-labelledby="role-panels-heading">
    <header className="flex flex-wrap items-center justify-between gap-3">
      <h2 id="role-panels-heading" className="text-xl font-semibold">{purpose ? 'Fan Subscriptions' : 'Role Panels'}</h2>
      <Button variant="outline" disabled={!state || busy} onClick={() => open(null)}>{purpose ? 'New subscription panel' : 'New panel'}</Button>
    </header>
    {purpose && <p className="text-sm text-muted-foreground">Give members a choice of creator or platform alerts. Use dedicated roles, then explicitly select those same mention roles in <a className="underline underline-offset-4" href={buildDashboardPath({ guildId, tab: 'social' })}>Social Alerts</a>. Posting a panel alone does not send alerts.</p>}
    {error && <Alert variant="destructive"><AlertDescription>{error}{!state && <Button size="sm" variant="outline" className="mt-2"
      onClick={() => { setError(''); setRefresh(value => value + 1); }}>Retry</Button>}</AlertDescription></Alert>}
    {notice && <p role="status" className="text-sm text-muted-foreground">{notice}</p>}
    {!state && !error && <Skeleton className="h-36 w-full" />}
    {state && <div className="grid items-start gap-4 lg:grid-cols-[minmax(0,1fr)_minmax(0,1.9fr)]">
      <div className="space-y-4">
        <Card><CardHeader><CardTitle>Saved panels</CardTitle></CardHeader><CardContent className="grid gap-2">
          {visiblePanels.length ? visiblePanels.map(panel => <Button key={panel.id} variant={selected?.id === panel.id ? 'secondary' : 'ghost'}
            className="h-auto min-h-9 justify-between whitespace-normal text-left" disabled={busy} onClick={() => open(panel)}>
            <span className="min-w-0 break-words">{panel.title}</span>
            <Badge variant="outline">{panel.enabled ? 'Live' : panel.messageId ? 'Disabled' : 'Draft'}</Badge>
          </Button>) : <p className="text-sm text-muted-foreground">No saved panels.</p>}
        </CardContent></Card>
        <Card><CardHeader><CardTitle>Message preview</CardTitle></CardHeader><CardContent className="space-y-3">
          {rehearsal ? <RolePanelRehearsal key={selected?.id ?? 'new'} settings={rehearsal} roleNames={rehearsalRoles}
            prerequisiteName={inventory?.prerequisites.find(role => role.id === draft.prerequisiteRoleId)?.name} />
            : <div className="space-y-2">
              <p className="break-words font-medium">{draft.title || 'Choose your roles'}</p>
              {draft.description && <p className="whitespace-pre-wrap break-words text-sm">{draft.description}</p>}
              <p className="text-pretty text-sm text-muted-foreground">Name this panel and set a role and label for each option to try it.</p>
            </div>}
          {selected?.messageId && !fixture && <a className="inline-block text-sm underline underline-offset-4" href={`https://discord.com/channels/${guildId}/${selected.channelId}/${selected.messageId}`}
            target="_blank" rel="noreferrer">Open Discord message</a>}
        </CardContent></Card>
      </div>
      <Card><CardHeader><CardTitle>{selected ? 'Edit panel' : 'New panel'}</CardTitle></CardHeader>
        <CardContent className="space-y-4">
          {!inventory && <p className="text-sm text-muted-foreground">Discord channels and roles could not be verified.</p>}
          <div className="space-y-1.5"><Label htmlFor="rp-title">Title</Label>
            <Input id="rp-title" value={draft.title} maxLength={100} onChange={e => update('title', e.target.value)} /></div>
          <div className="space-y-1.5"><Label htmlFor="rp-description">Description</Label>
            <Textarea id="rp-description" value={draft.description} maxLength={1500} onChange={e => update('description', e.target.value)} /></div>
          <DiscordChannelPicker id="rp-channel" label="Channel" value={draft.channelId} choices={inventory?.channels ?? []}
            unavailableLabel="Previously selected channel (unavailable)" onChange={value => update('channelId', value)} disabled={!!selected?.messageId} />
          <div className="grid gap-3 sm:grid-cols-2">
            <PanelSelect id="rp-layout" label="Layout" value={draft.layout}
              choices={[{ id: 'buttons', name: 'Buttons' }, { id: 'select', name: 'Dropdown' }]}
              onChange={value => update('layout', value as RolePanelSettings['layout'])} />
            {!purpose && <PanelSelect id="rp-mode" label="Selection" value={draft.mode}
              choices={[{ id: 'one', name: 'Pick one' }, { id: 'many', name: 'Pick many' }]}
              onChange={value => update('mode', value as RolePanelSettings['mode'])} />}
          </div>
          <PanelSelect id="rp-prerequisite" label="Required role" value={draft.prerequisiteRoleId ?? 'none'}
            choices={[{ id: 'none', name: 'None' }, ...inventory?.prerequisites ?? []]} onChange={value => update('prerequisiteRoleId', value === 'none' ? null : value)} />
          <fieldset className="space-y-3"><legend className="text-sm font-medium">{purpose ? 'Subscription topics' : 'Role options'}</legend>
            {draft.options.length > max && <p className="text-sm text-muted-foreground">Buttons support up to {max} options.</p>}
            {draft.options.map((option, i) => {
              const patch = (partial: Partial<typeof option>) => update('options', draft.options.map((entry, n) => i === n ? { ...entry, ...partial } : entry));
              return <div key={i} className="grid items-end gap-2 sm:grid-cols-[1fr_1fr_auto]">
                <PanelSelect id={'rp-role-' + i} label={(purpose ? 'Alert role ' : 'Role ') + (i + 1)} value={option.roleId}
                  choices={(inventory?.roles ?? []).filter(role => role.id !== draft.prerequisiteRoleId
                    && !draft.options.some((entry, n) => n !== i && entry.roleId === role.id))}
                  onChange={value => patch({ roleId: value, label: option.label || inventory?.roles.find(role => role.id === value)?.name.slice(0, 80) || '' })} />
                <div className="space-y-1.5"><Label htmlFor={'rp-label-' + i}>Label {i + 1}</Label>
                  <Input id={'rp-label-' + i} maxLength={80} value={option.label} onChange={e => patch({ label: e.target.value })} /></div>
                <Button variant="ghost" aria-label={'Remove option ' + (i + 1)} disabled={draft.options.length <= 1}
                  onClick={() => update('options', draft.options.filter((_, n) => i !== n))}>Remove</Button>
              </div>;
            })}
            <Button variant="outline" disabled={draft.options.length >= max}
              onClick={() => update('options', [...draft.options, { roleId: '', label: '' }])}>{purpose ? 'Add topic' : 'Add role'}</Button>
          </fieldset>
          <div className="flex flex-wrap gap-2">
            {!selected?.messageId && <Button variant={selected ? 'outline' : 'default'} disabled={!canSave}
              onClick={() => void persist('save')}>Save draft</Button>}
            <RolePanelPublicationReview draft={draft} inventory={inventory} saved={!!selected}
              message={selected?.messageId ? selected.enabled ? 'update' : 'enable' : 'new'}
              editable={editable} busy={busy} fixture={fixture} onPublish={() => void persist('publish')} />
            {selected?.enabled && <Button variant="outline" disabled={busy || !editable}
              onClick={() => void persist('disable')}>Disable panel</Button>}
          </div>
        </CardContent>
      </Card>
    </div>}
  </section>;
}
