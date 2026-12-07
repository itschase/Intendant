import { useMemo, useState } from 'react';
import type { GuildRoleItem, GuildRolesResponse, PermissionReviewChannel } from '../../shared/types';
import { DiscordChannelPicker } from './DiscordChannelPicker';
import { StatusBadge } from './StatusBadge';
import { Button } from './ui/button';
import { StudioSelect } from './ui/studio-select';

type Finding = { label: string; state: 'met' | 'blocked' | 'unknown'; next: string };

function Check({ finding }: { finding: Finding }) {
  const state = finding.state;
  return <li className="flex flex-wrap items-start justify-between gap-x-3 gap-y-1 border-b border-border py-2 last:border-b-0">
    <div className="min-w-0 flex-1">
      <p className="text-sm font-medium">{finding.label}</p>
      <p className="break-words text-xs text-muted-foreground">{finding.next}</p>
    </div>
    <StatusBadge tone={state === 'met' ? 'success' : state === 'blocked' ? 'warning' : 'unknown'}
      label={state === 'met' ? 'Permission met' : state === 'blocked' ? 'Blocked' : 'Unknown'} />
  </li>;
}

function deliveryFindings(channel: PermissionReviewChannel): Finding[] {
  return [
    {
      label: 'Post a text message',
      state: channel.canSend ? 'met' : 'blocked',
      next: channel.canSend
        ? 'Intendant can view and send in this channel.'
        : 'Check View Channel and Send Messages for Intendant in this channel.',
    },
    {
      label: 'Post an embed',
      state: channel.canEmbed ? 'met' : 'blocked',
      next: channel.canEmbed
        ? 'Intendant can send messages with Embed Links.'
        : channel.canSend ? 'Enable Embed Links for Intendant in this channel.' : 'Resolve text posting first, then check Embed Links.',
    },
    {
      label: 'Post a banner or attachment',
      state: channel.canAttach ? 'met' : 'blocked',
      next: channel.canAttach
        ? 'Intendant can send messages with Attach Files.'
        : channel.canSend ? 'Enable Attach Files for Intendant in this channel.' : 'Resolve text posting first, then check Attach Files.',
    },
    {
      label: 'Create or manage a webhook',
      state: channel.canManageWebhooks ? 'met' : 'blocked',
      next: channel.canManageWebhooks
        ? 'Intendant has channel permission to manage webhooks. An existing webhook still needs separate verification.'
        : 'Check View Channel and Manage Webhooks for Intendant. Posting as the bot does not require Manage Webhooks.',
    },
  ];
}

function roleFinding(role: GuildRoleItem): Finding {
  const label = 'Assign ' + role.name;
  switch (role.manageability) {
    case 'manageable':
      return { label, state: 'met', next: 'Intendant has Manage Roles and this role is below its highest role. The target member and workflow still need their own checks.' };
    case 'blocked_hierarchy':
      return { label, state: 'blocked', next: 'Choose a lower role, or review the order in Discord Server Settings → Roles. Intendant must be above the target role.' };
    case 'blocked_bot_highest':
      return { label, state: 'blocked', next: 'Choose a different role. Intendant cannot assign its own highest role.' };
    case 'blocked_missing_permission':
      return { label, state: 'blocked', next: 'Grant Intendant Manage Roles only if it should assign roles in this server.' };
    case 'blocked_managed':
      return { label, state: 'blocked', next: 'Discord or an integration manages this role. Choose a server-managed role instead.' };
    case 'blocked_everyone':
      return { label, state: 'blocked', next: 'Everyone already has the baseline role. Choose a different role.' };
    default:
      return { label, state: 'unknown', next: 'Intendant’s current position or authority could not be confirmed.' };
  }
}

export function RoleWorkflowPermissionReview({ data, historical, onRefresh, refreshing }: {
  data: GuildRolesResponse;
  historical: boolean;
  onRefresh(): void;
  refreshing: boolean;
}) {
  const [channelId, setChannelId] = useState('');
  const [roleId, setRoleId] = useState('');
  const available = !historical && data.channelCoverage.status === 'partial_verified'
    ? data.deliveryChannels : undefined;
  const channel = available?.find(item => item.id === channelId);
  const role = historical ? undefined : data.roles.find(item => item.id === roleId);
  const channelChoices = useMemo(() => {
    const names = new Map<string, number>();
    for (const item of available ?? []) names.set(item.name, (names.get(item.name) ?? 0) + 1);
    return (available ?? []).map((item) => ({
      id: item.id,
      name: item.name,
      detail: (names.get(item.name) ?? 0) > 1 ? item.id : (item.type === 'announcement' ? 'Announcement' : undefined),
    })).sort((a, b) => a.name.localeCompare(b.name) || a.id.localeCompare(b.id));
  }, [available]);

  return <details className="min-w-0 rounded-lg border border-border bg-card px-4 py-3">
    <summary className="cursor-pointer text-sm font-medium">Review workflow permissions</summary>
    <section aria-label="Workflow permission review" className="mt-3 space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="text-sm text-muted-foreground">Read-only. Check a channel or role before configuring a workflow.</p>
        <Button type="button" size="sm" variant="outline" disabled={refreshing} onClick={onRefresh}>Recheck permissions</Button>
      </div>
      {historical ? <p role="status" className="text-sm text-muted-foreground">Current permissions are unknown. Recheck before relying on a previous result.</p> :
        <div className="grid items-start gap-3 lg:grid-cols-2">
          <section aria-label="Message delivery checks" className="min-w-0 rounded-md border border-border p-3">
            <h3 className="mb-2 text-sm font-semibold">Message delivery</h3>
            {channelChoices.length ? <>
              <DiscordChannelPicker label="Delivery channel to review" choices={channelChoices} value={channel?.id ?? ''}
                onChange={setChannelId} placeholder="Choose a channel" />
              {channel ? <ul aria-label="Observed delivery permissions" className="mt-2">{deliveryFindings(channel).map(finding =>
                <Check key={finding.label} finding={finding} />)}</ul>
                : channelId && <p className="mt-2 text-xs text-muted-foreground">That channel is no longer in the checked list. Choose another.</p>}
            </> : <p className="text-sm text-muted-foreground">{available
              ? 'No text or announcement channels in the checked list.'
              : 'Channel permissions are unknown. Recheck to try again.'}</p>}
            <p className="mt-2 text-xs text-muted-foreground">Threads, feature activation, and actual delivery are not checked here.</p>
          </section>
          <section aria-label="Role assignment checks" className="min-w-0 rounded-md border border-border p-3">
            <h3 className="mb-2 text-sm font-semibold">Role assignment</h3>
            {data.roles.length ? <StudioSelect label="Role to review" options={data.roles.map(item => ({
              value: item.id, label: item.name + ' (position ' + item.position + ')',
            }))} value={role?.id ?? ''} onChange={setRoleId} placeholder="Choose a role" />
              : <p className="text-sm text-muted-foreground">No roles in the checked list.</p>}
            {role ? <ul aria-label="Observed role assignment permissions" className="mt-2"><Check finding={roleFinding(role)} /></ul>
              : roleId && <p className="mt-2 text-xs text-muted-foreground">That role is no longer in the checked list. Choose another.</p>}
            <p className="mt-2 text-xs text-muted-foreground">Role panels and automatic roles can impose additional restrictions.</p>
          </section>
        </div>}
    </section>
  </details>;
}

