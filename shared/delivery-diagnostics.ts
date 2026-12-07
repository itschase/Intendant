import type { AnnouncementDeliveryStatus } from './announcement-readiness';
import type { EmbedPublicationStatus } from './types';

export interface DeliveryDiagnosticPublication {
  id: string;
  status: EmbedPublicationStatus;
  channelName: string;
  channelId: string;
  threadId: string | null;
  discordMessageId: string | null;
  isTest: boolean;
  createdAt: string;
}

export interface DeliveryDiagnosticsResponse {
  guildId: string;
  announcements: AnnouncementDeliveryStatus | null;
  providers: Array<{ label: string; state: 'setup-required' | 'connection-unverified' | 'manual-poll-available' }>;
  studio: { scheduleConfigured: boolean; publications: DeliveryDiagnosticPublication[] };
}
