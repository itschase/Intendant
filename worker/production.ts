import handler, { communityAnnouncementCron } from './index';
import { hasExternalAnnouncementReceiver, hasManagedAnnouncementScope } from './lib/announcement-scope';
import type { Env } from './types';

export { AnnouncementGateway } from './lib/announcement-gateway';

export default {
  fetch: handler.fetch,
  async scheduled(event: ScheduledController, env: Env) {
    const allowDispatch = hasExternalAnnouncementReceiver(env) && hasManagedAnnouncementScope(env);
    await handler.scheduled(event, event.cron === communityAnnouncementCron && !allowDispatch
      ? { ...env, COMMUNITY_ANNOUNCEMENTS_ENABLED: 'false' }
      : env);
  },
} satisfies ExportedHandler<Env>;
