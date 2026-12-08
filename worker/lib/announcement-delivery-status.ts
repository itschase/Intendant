import type { AnnouncementDeliveryStatus } from '../../shared/announcement-readiness';
import type { Env } from '../types';
import { hasExternalAnnouncementReceiver, parseManagedAnnouncementScope } from './announcement-scope';

export function readAnnouncementDeliveryStatus(env: Env, guildId: string, intakeEnabled: boolean): AnnouncementDeliveryStatus {
  const scope = parseManagedAnnouncementScope(env);
  const receiverConfigured = hasExternalAnnouncementReceiver(env, guildId);
  const dispatchBlockReason = env.COMMUNITY_ANNOUNCEMENTS_ENABLED !== 'true' || !receiverConfigured ? 'disabled'
    : !scope.configured || !scope.valid ? 'invalid_scope'
    : !scope.guildIds.has(guildId) ? 'outside_managed_guild' : null;
  return { intakeEnabled, receiverConfigured, receiverMode: receiverConfigured ? 'external' : 'none',
    dispatchEnabled: dispatchBlockReason === null, dispatchBlockReason };
}
