export interface AnnouncementDeliveryStatus {
  intakeEnabled: boolean;
  dispatchEnabled: boolean;
  receiverConfigured?: boolean;
  receiverMode?: 'managed' | 'external' | 'none';
  gatewayStatus?: { ready: boolean; reason: string };
  dispatchBlockReason?: 'disabled' | 'outside_managed_guild' | 'invalid_scope' | null;
}

export function announcementDeliveryLabel(status: AnnouncementDeliveryStatus): string {
  if (status.dispatchBlockReason === 'invalid_scope') return 'Delivery configuration invalid';
  if (status.dispatchBlockReason === 'outside_managed_guild') return 'Delivery not enabled for this server';
  if (status.receiverConfigured === false) return 'Event receiver not configured';
  if (!status.dispatchEnabled) return 'Delivery off';
  if (status.gatewayStatus?.reason === 'no_enabled_rules') return 'No announcements enabled';
  if (!status.intakeEnabled) return 'Event intake off';
  if (status.gatewayStatus?.ready && status.receiverConfigured === true) return 'Delivery ready';
  return 'Delivery connection not verified';
}
