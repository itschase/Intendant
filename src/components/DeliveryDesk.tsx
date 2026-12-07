import { useEffect, useRef, useState } from 'react';
import { announcementDeliveryLabel, type AnnouncementDeliveryStatus } from '../../shared/announcement-readiness';
import type { DeliveryDiagnosticsResponse } from '../../shared/delivery-diagnostics';
import { Button } from '@/components/ui/button';
import { buildDashboardPath } from '@/lib/routing';
import { StatusBadge } from './StatusBadge';
import { StudioDeliveryTriage } from './StudioDeliveryTriage';

function announcementNext(status: AnnouncementDeliveryStatus) {
  if (status.dispatchBlockReason === 'outside_managed_guild') return 'Allow this server in the event receiver before testing delivery.';
  if (status.dispatchBlockReason === 'invalid_scope') return 'Correct the receiver’s server configuration before testing delivery.';
  if (!status.receiverConfigured) return 'Configure a member-event receiver; a channel webhook cannot receive join or leave events.';
  if (!status.dispatchEnabled || !status.intakeEnabled) return 'Check the receiver and intake settings before testing an announcement.';
  return 'Configuration alone does not verify delivery. Review a receipt for the event in Announcements.';
}

const providerLabels: Record<DeliveryDiagnosticsResponse['providers'][number]['state'], string> = {
  'setup-required': 'Setup needed',
  'connection-unverified': 'Connection not verified',
  'manual-poll-available': 'Can check manually',
};

type DeliveryDeskProps = { guildId: string; accountId?: string; fixture: boolean };

export function DeliveryDesk(props: DeliveryDeskProps) {
  return <GuildDeliveryDesk key={props.accountId + ':' + props.guildId + ':' + props.fixture} {...props} />;
}

function GuildDeliveryDesk({ guildId, accountId, fixture }: DeliveryDeskProps) {
  const heading = useRef<HTMLHeadingElement>(null);
  const active = useRef<AbortController | null>(null);
  const [data, setData] = useState<DeliveryDiagnosticsResponse>();
  const [loading, setLoading] = useState(false);
  const [notice, setNotice] = useState('');
  useEffect(() => {
    if (window.location.hash === '#announcement-delivery') heading.current?.focus();
    return () => { active.current?.abort(); };
  }, []);
  const snapshot = data?.guildId === guildId ? data : undefined;

  async function load() {
    if (active.current || fixture) return;
    const controller = new AbortController();
    active.current = controller;
    setLoading(true);
    setData(undefined);
    setNotice('');
    try {
      const response = await fetch('/api/guilds/' + encodeURIComponent(guildId) + '/delivery-diagnostics', {
        method: 'GET', credentials: 'same-origin', signal: controller.signal,
      });
      if (controller.signal.aborted) return;
      if (response.status === 401 || response.status === 403) {
        setNotice('Server access could not be verified. Sign in or check your Discord permissions.');
        return;
      }
      if (!response.ok) throw new Error();
      const result = await response.json() as DeliveryDiagnosticsResponse;
      if (result.guildId !== guildId || !Array.isArray(result.providers) || !Array.isArray(result.studio?.publications)
        || typeof result.studio.scheduleConfigured !== 'boolean') throw new Error();
      if (!controller.signal.aborted) setData(result);
    } catch {
      if (!controller.signal.aborted) setNotice('Delivery information could not be loaded. Status remains unverified.');
    } finally {
      if (active.current === controller) active.current = null;
      if (!controller.signal.aborted) setLoading(false);
    }
  }

  const to = (tab: 'social' | 'announcements' | 'embeds', studio?: 'sent' | 'scheduled') =>
    buildDashboardPath({ guildId, tab, ...(studio ? { query: { studio } } : {}) });
  return <section id="announcement-delivery" aria-labelledby="delivery-desk-title" className="scroll-mt-6 space-y-3 rounded-lg border border-border bg-card p-4">
    <div className="flex flex-wrap items-start justify-between gap-2">
      <div>
        <h2 id="delivery-desk-title" ref={heading} tabIndex={-1} className="font-semibold">Delivery checklist</h2>
        {!snapshot && <p className="text-sm text-muted-foreground">{fixture ? 'Preview only. No live delivery checks.' : 'Load setup status and recent Studio receipts. Nothing will be sent.'}</p>}
      </div>
      {!fixture && <Button type="button" size="sm" variant="outline" disabled={loading} onClick={() => void load()}>{loading ? 'Loading delivery checks.' : snapshot ? 'Refresh checklist' : 'Load delivery checklist'}</Button>}
    </div>
    {notice && <p role="alert" className="text-sm text-destructive">{notice}</p>}
    {snapshot && <div className="grid gap-4 lg:grid-cols-3">
      <section className="min-w-0 space-y-2" aria-labelledby="delivery-announcements">
        <h3 className="text-sm font-medium" id="delivery-announcements">Announcements</h3>
        {snapshot.announcements ? <>
          <StatusBadge tone="unknown" label={announcementDeliveryLabel(snapshot.announcements)} />
          <dl className="grid grid-cols-2 gap-2 text-xs">
            <div><dt className="text-muted-foreground">Receiver</dt><dd>{snapshot.announcements.receiverMode === 'external' ? 'External, not verified' : snapshot.announcements.receiverConfigured ? 'Configured, not verified' : 'Not configured'}</dd></div>
            <div><dt className="text-muted-foreground">Event intake</dt><dd>{snapshot.announcements.intakeEnabled ? 'On' : 'Off'}</dd></div>
          </dl>
          <p className="text-xs text-muted-foreground">{announcementNext(snapshot.announcements)}</p>
        </> : <p className="text-xs text-muted-foreground">Announcement settings require the server owner.</p>}
        {snapshot.announcements && <a className="text-xs underline underline-offset-4" href={to('announcements')}>Open Announcements</a>}
      </section>
      <section className="min-w-0 space-y-2" aria-labelledby="delivery-providers">
        <h3 className="text-sm font-medium" id="delivery-providers">Social Alerts</h3>
        <p className="text-xs text-muted-foreground">Setup only. This does not check a provider subscription or prove delivery.</p>
        <dl className="space-y-1 text-xs">
          {snapshot.providers.map(provider => <div key={provider.label} className="flex flex-wrap justify-between gap-x-2">
            <dt>{provider.label}</dt><dd className="text-muted-foreground">{providerLabels[provider.state] ?? 'Unverified'}</dd>
          </div>)}
        </dl>
        <a className="text-xs underline underline-offset-4" href={to('social')}>Open Social Alerts</a>
      </section>
      <section className="min-w-0 space-y-2" aria-labelledby="delivery-studio">
        <h3 className="text-sm font-medium" id="delivery-studio">Embed Studio</h3>
        <p className="text-xs text-muted-foreground">{snapshot.studio.scheduleConfigured
          ? 'Scheduled delivery is configured. A run still needs a receipt.'
          : 'Scheduled delivery is inactive. Saved schedules do not send.'} <a className="underline underline-offset-4" href={to('embeds', 'scheduled')}>Open Scheduled</a></p>
      </section>
    </div>}
    {snapshot && <StudioDeliveryTriage guildId={guildId} accountId={accountId} records={snapshot.studio.publications} sentPath={to('embeds', 'sent')} />}
  </section>;
}
