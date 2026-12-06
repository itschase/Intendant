import { useEffect, useRef, useState } from 'react';
import { Button } from '@/components/ui/button';
import { buildDashboardPath } from '@/lib/routing';
import { announcementDeliveryLabel, type AnnouncementDeliveryStatus } from '../../shared/announcement-readiness';

export function AnnouncementDeliveryIssues({ guildId, fixture }: { guildId: string; fixture: boolean }) {
  const headingRef = useRef<HTMLHeadingElement>(null);
  useEffect(() => {
    if (window.location.hash === '#announcement-delivery') headingRef.current?.focus();
  }, [guildId]);
  const [check, setCheck] = useState(0);
  const [snapshot, setSnapshot] = useState<{attempt: number; data?: AnnouncementDeliveryStatus; denied?: boolean}>();
  useEffect(() => {
    if (fixture) return;
    const controller = new AbortController();
    const path = '/api/guilds/' + encodeURIComponent(guildId) + '/announcements?readiness=1';
    void (async () => {
      try {
        const response = await fetch(path, { credentials: 'same-origin', signal: controller.signal });
        if (response.status === 401 || response.status === 403) {
          if (!controller.signal.aborted) setSnapshot({ attempt:check, denied:true });
          return;
        }
        if (!response.ok) throw new Error('Delivery check failed');
        const data = await response.json() as AnnouncementDeliveryStatus;
        if (typeof data.intakeEnabled !== 'boolean' || typeof data.dispatchEnabled !== 'boolean' ||
            typeof data.receiverConfigured !== 'boolean') throw new Error('Unexpected status');
        if (!controller.signal.aborted) setSnapshot({ attempt:check, data });
      } catch {
        if (!controller.signal.aborted) setSnapshot({ attempt:check });
      }
    })();
    return () => controller.abort();
  }, [check, fixture, guildId]);

  const current = snapshot?.attempt === check ? snapshot : undefined;
  const status = current?.data;
  const gateway = status?.gatewayStatus;
  const gatewayLabel = gateway?.ready ? 'Connected' : gateway?.reason === 'no_enabled_rules' ? 'Idle'
    : gateway?.reason === 'receiver_unreachable' ? 'Unavailable'
    : /^(?:gateway|socket)_close_4014$/.test(gateway?.reason ?? '') ? 'Intent rejected'
    : /^(?:gateway|socket)_close_4004$/.test(gateway?.reason ?? '') ? 'Credentials rejected'
    : /^(?:starting|connecting|receiver_retry|identify_cooldown|socket_open(?:ing)?|socket_waiting_for_.*)$/.test(gateway?.reason ?? '')
      ? 'Connecting' : 'Not verified';
  const next = status?.dispatchBlockReason === 'invalid_scope' ? 'The server allowlist configuration for managed announcement delivery is invalid.'
    : status?.dispatchBlockReason === 'outside_managed_guild' ? 'Intendant isn’t set up to post in this server yet. Turning on an announcement here won’t fix that.'
    : status?.receiverConfigured === false ? 'The Discord event receiver needs to be configured. A channel webhook does not receive member events.'
    : gatewayLabel === 'Intent rejected' ? 'Check Server Members Intent in the Discord Developer Portal.'
    : gatewayLabel === 'Credentials rejected' ? 'Check the bot credentials in Intendant’s deployment.'
    : status?.dispatchEnabled === false ? 'Posting is turned off in Intendant.'
    : gatewayLabel === 'Idle' ? 'Enable an announcement in Announcements, then refresh this check.'
    : status?.intakeEnabled === false ? 'Intendant isn’t listening for member events in this server.'
    : status?.receiverMode === 'external' ? 'Check the external receiver separately. Its connection is not verified here.'
    : status && !gateway?.ready ? 'Refresh to check whether Intendant is connected to Discord.'
    : status ? 'For past posts, open Delivery history in Announcements.' : '';
  return <section id="announcement-delivery" aria-labelledby="announcement-delivery-title" className="scroll-mt-6 space-y-2 rounded-lg border border-border bg-card p-4">
    <div className="flex flex-wrap items-start justify-between gap-2">
      <div>
        <h2 id="announcement-delivery-title" ref={headingRef} tabIndex={-1} className="scroll-mt-6 font-medium">Announcement delivery</h2>
        <p role="status" aria-busy={!fixture&&!current} className="text-sm text-muted-foreground">{fixture ? 'Preview only' : current?.denied ? 'Owner access required'
          : !current ? 'Checking delivery' : status ? announcementDeliveryLabel(status) : 'Delivery check unavailable'}</p>
      </div>
      {!fixture && <Button type="button" variant="outline" size="sm" disabled={!current} onClick={()=>setCheck(v=>v+1)}>Refresh delivery status</Button>}
    </div>
    {status && <>
      <dl className="grid grid-cols-2 gap-2 text-xs sm:grid-cols-4">
        <div><dt className="text-muted-foreground">Receiver</dt><dd>{status.receiverMode==='managed'?'Managed':status.receiverMode==='external'?'External':'Not configured'}</dd></div>
        <div><dt className="text-muted-foreground">Discord connection</dt><dd>{gatewayLabel}</dd></div>
        <div><dt className="text-muted-foreground">Listening for events</dt><dd>{status.intakeEnabled?'On':'Off'}</dd></div>
        <div><dt className="text-muted-foreground">Posting</dt><dd>{status.dispatchEnabled?'On':'Off'}</dd></div>
      </dl>
      <p className="text-sm text-muted-foreground">{next}</p>
    </>}
    <a className="text-xs underline underline-offset-4" href={buildDashboardPath({guildId,tab:'announcements'})}>Open Announcements</a>
  </section>;
}
