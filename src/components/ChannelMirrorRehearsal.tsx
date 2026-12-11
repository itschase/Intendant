import { useState } from 'react';
import { planMirrorDelivery } from '../../shared/channel-mirror-plan';
import { SearchableOptionPicker } from './DiscordRolePicker';

const scenarios = [
  { id: 'unverified', name: 'Audience unverified' },
  { id: 'wider', name: 'Destination reaches more people' },
  { id: 'no-consent', name: 'Network linked without content consent' },
  { id: 'approved', name: 'Consent and audience verified' },
] as const;
type Scenario = (typeof scenarios)[number]['id'];

const route = {
  source: { guildId: '190000000000000001', channelId: '190000000000000002' },
  destination: { guildId: '190000000000000003', channelId: '190000000000000004' },
  active: true, networkLinkActive: true,
};

export function ChannelMirrorRehearsal() {
  const [scenario, setScenario] = useState<Scenario>('unverified');
  const result = planMirrorDelivery({ ...route, crossServerConsent: scenario !== 'no-consent' }, {
    ...route.source, messageId: '190000000000000005', action: 'create', origin: 'human',
  }, {
    sourceReadable: true, destinationWritable: true,
    audience: scenario === 'unverified' ? 'unverified' : scenario === 'wider' ? 'wider' : 'verified-equivalent-or-narrower',
  });
  return <details className="rounded-lg border p-3 sm:p-4">
    <summary className="cursor-pointer font-semibold">Channel mirrors</summary>
    <div className="mt-3 space-y-3">
      <p className="text-sm text-muted-foreground">Delivery unavailable. A live mirror needs approved Message Content access, explicit source and destination consent, and a verified audience check.</p>
      <SearchableOptionPicker label="Example route" value={scenario} choices={scenarios.map(({ id, name }) => ({ id, name }))}
        onChange={value => setScenario(value as Scenario)} />
      <p className="text-sm" role="status">
        {result.action === 'create' ? 'This example passes the routing check. Delivery would suppress mentions.'
          : result.action === 'skip' && result.reason === 'link_unapproved' ? 'Blocked. A connected network does not grant content consent.'
            : 'Blocked. The destination audience must be verified as equivalent or narrower.'}
      </p>
    </div>
  </details>;
}
