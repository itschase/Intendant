import { useEffect, useRef, useState } from 'react';
import { announcementDeliveryLabel, type AnnouncementDeliveryStatus } from '../../shared/announcement-readiness';
import type { DeliveryDiagnosticsResponse } from '../../shared/delivery-diagnostics';
import { Button } from '@/components/ui/button';
import { buildDashboardPath } from '@/lib/routing';
import { StatusBadge } from './StatusBadge';
import { StudioDeliveryTriage } from './StudioDeliveryTriage';
import { StudioDeliveryChanges } from './StudioDeliveryChanges';
import { buildDeliveryCheckSnapshot, DELIVERY_CHECK_TIMEOUT_MS, type DeliveryCheckSnapshot } from '@/lib/delivery-check-snapshot';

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
  const active = useRef<{ controller: AbortController; timer: number } | null>(null);
  const [check, setCheck] = useState<DeliveryCheckSnapshot>();
  const [loading, setLoading] = useState(false);
  const [notice, setNotice] = useState('');
  useEffect(() => {
    if (window.location.hash === '#announcement-delivery') heading.current?.focus();
    return () => {
      const request = active.current;
      active.current = null;
      if (request) {
        window.clearTimeout(request.timer);
        request.controller.abort();
      }
    };
  }, []);
  const snapshot = check?.data.guildId === guildId ? check.data : undefined;

  async function load() {
    if (active.current || fixture) return;
    const controller = new AbortController();
    const timer = window.setTimeout(() => {
      if (active.current?.controller !== controller) return;
      active.current = null;
      controller.abort();
      setLoading(false);
      setNotice(snapshot ? 'Refresh timed out. Showing the previous check.' : 'Delivery check timed out. Try again.');
    }, DELIVERY_CHECK_TIMEOUT_MS);
    active.current = { controller, timer };
    setLoading(true);
    setNotice('');
    const unavailable = snapshot ? 'Could not refresh. Showing the previous check.'
      : 'Delivery information could not be loaded. Status remains unverified.';
    try {
      const response = await fetch('/api/guilds/' + encodeURIComponent(guildId) + '/delivery-diagnostics', {
        method: 'GET', credentials: 'same-origin', signal: controller.signal,
      });
      if (controller.signal.aborted) return;
      if (response.status === 429 || response.status >= 500) {
        setNotice(unavailable);
        return;
      }
      if (!response.ok) {
        setCheck(undefined);
        setNotice(response.status === 401 || response.status === 403
          ? 'Server access could not be verified. Sign in or check your Discord permissions.'
          : 'Delivery information could not be loaded. Status remains unverified.');
        return;
      }
      const result = await response.json().catch(() => null) as DeliveryDiagnosticsResponse | null;
      if (controller.signal.aborted) return;
      if (result?.guildId !== guildId || !Array.isArray(result.providers) || !Array.isArray(result.studio?.publications)
        || typeof result.studio.scheduleConfigured !== 'boolean'
        || result.providers.some(provider => !provider || typeof provider.label !== 'string')
        || result.studio.publications.some(record => !record || typeof record.id !== 'string')) {
        setCheck(undefined);
        setNotice('Delivery information could not be loaded. Status remains unverified.');
        return;
      }
      setCheck(buildDeliveryCheckSnapshot(result, check));
    } catch {
      if (!controller.signal.aborted) setNotice(unavailable);
    } finally {
      window.clearTimeout(timer);
      if (active.current?.controller === controller) {
        active.current = null;
        setLoading(false);
      }
    }
  }

  const to = (tab: 'social' | 'announcements' | 'embeds', studio?: 'sent' | 'scheduled') =>
    buildDashboardPath({ guildId, tab, ...(studio ? { query: { studio } } : {}) });
  return <section id="announcement-delivery" aria-labelledby="delivery-desk-title" className="scroll-mt-6 space-y-3 rounded-lg border border-border bg-card p-4">
    <div className="flex flex-wrap items-start justify-between gap-2">
      <div>
        <h2 id="delivery-desk-title" ref={heading} tabIndex={-1} className="font-semibold">Delivery checklist</h2>
        {snapshot && check && <p className="text-xs text-muted-foreground">
          {loading ? 'Refreshing · ' : ''}Last checked <time dateTime={check.checkedAt} className="tabular-nums">{new Date(check.checkedAt).toLocaleString()}</time>
        </p>}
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
    {snapshot && check?.changes && <StudioDeliveryChanges changes={check.changes} sentPath={to('embeds', 'sent')} />}
    {snapshot && <StudioDeliveryTriage guildId={guildId} accountId={accountId} records={snapshot.studio.publications} sentPath={to('embeds', 'sent')} />}
  </section>;
}
