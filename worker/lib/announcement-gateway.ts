import { DurableObject } from 'cloudflare:workers';
import type { Env } from '../types';

// Retain the deployed class and binding so removing the old runtime does not
// migrate or delete its state. An old alarm gets one opportunity to clear itself.
export class AnnouncementGateway extends DurableObject<Env> {
  health() {
    return { ready: false, reason: 'managed_receiver_retired' };
  }

  serviceTick() {}
  wakeForEnabledRule() {}

  async alarm() {
    await this.ctx.storage.deleteAlarm();
  }
}
