import { useState } from 'react';
import { StudioSelect } from '@/components/ui/studio-select';
import { announcementRehearsalCases, rehearseAnnouncement } from '../../shared/announcement-rehearsal';
import type { AnnouncementEventKind } from '../../shared/announcement-events';
import type { AnnouncementDeliveryStatus } from '../../shared/announcement-readiness';
import type { AnnouncementMessage } from '../../shared/announcement-message';

const formatLabels = { plain: 'Plain message', classic: 'Classic embed', components_v2: 'Components V2' } satisfies Record<AnnouncementMessage['mode'], string>;

type Props = {
  kind: AnnouncementEventKind;
  enabled: boolean;
  waitForScreening: boolean;
  status: AnnouncementDeliveryStatus;
  channelName?: string;
  channelIssue?: string;
  messageIssue?: string;
  dmEnabled: boolean;
  artwork: boolean;
  format: AnnouncementMessage['mode'];
};

export function AnnouncementEventRehearsal({kind, enabled, waitForScreening, status, channelName, channelIssue, messageIssue, dmEnabled, artwork, format}: Props) {
  const [scenario, setScenario] = useState('normal');
  const result = rehearseAnnouncement(kind, scenario, waitForScreening);
  const transport = !status.dispatchEnabled ? 'Automatic delivery is off for this server.'
    : !status.intakeEnabled ? 'This server is not accepting events.'
    : status.receiverConfigured === false ? 'The event receiver is not configured.'
    : !status.gatewayStatus?.ready ? 'The event receiver has not been verified; actual delivery is not confirmed.'
    : '';
  const inactive = !enabled || !result.eligible;
  const destinations = inactive ? 'No delivery for this scenario.' : transport || messageIssue ? 'Automatic delivery is not confirmed.'
    : channelIssue || !channelName ? 'The channel destination is not ready.' : 'Would attempt to post in #' + channelName + '.';
  const copy = artwork ? formatLabels[format] + ' with the generated banner' : formatLabels[format];
  return <details className="min-w-0 rounded-lg border border-border p-4">
    <summary className="cursor-pointer text-sm font-semibold">Rehearse an event</summary>
    <div className="mt-3 grid gap-3">
      <p className="text-xs text-muted-foreground">Uses this draft and a simulated Discord event. Nothing is sent or saved.</p>
      <div className="max-w-md">
        <StudioSelect label="Event scenario" value={scenario} options={announcementRehearsalCases[kind]} onChange={setScenario}/>
      </div>
      <dl aria-live="polite" className="grid min-w-0 gap-2 text-sm sm:grid-cols-[auto_minmax(0,1fr)] sm:gap-x-4">
        <dt className="font-medium">Event</dt><dd>{enabled ? result.explanation : 'This announcement is off in the draft.'}</dd>
        <dt className="font-medium">Channel</dt><dd>{destinations}{!inactive&&channelIssue ? ' ' + channelIssue : ''}</dd>
        {(kind === 'join' || kind === 'ban')&&<>
          <dt className="font-medium">Direct message</dt>
          <dd>{!dmEnabled ? 'No DM copy configured.' : inactive ? 'No DM for this scenario.'
            : transport || messageIssue ? 'Automatic DM delivery is not confirmed.'
            : result.dmClosed ? 'Discord would reject the DM. This does not stop the channel post.'
            : 'Would attempt a separate DM; Discord may reject it.'}</dd>
        </>}
        <dt className="font-medium">Draft format</dt><dd>{copy}{messageIssue ? '. ' + messageIssue : ''}</dd>
        {transport && <><dt className="font-medium">Live status</dt><dd>{transport}</dd></>}
      </dl>
    </div>
  </details>;
}
