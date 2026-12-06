import handler, { communityAnnouncementCron } from './index';
import { hasManagedAnnouncementConfig, hasManagedAnnouncementScope } from './lib/announcement-scope';
import type { Env } from './types';

export { AnnouncementGateway } from './lib/announcement-gateway';

export default {
  fetch: handler.fetch,
  async scheduled(event: ScheduledController, env: Env, ctx: ExecutionContext) {
    if (event.cron === communityAnnouncementCron && hasManagedAnnouncementConfig(env) && env.ANNOUNCEMENT_GATEWAY) {
      if (hasManagedAnnouncementScope(env)) {
        ctx.waitUntil(env.ANNOUNCEMENT_GATEWAY.getByName('discord-shard-0').serviceTick());
      }
      // The managed receiver owns announcement dispatch; preserve all other scheduled features.
      await handler.scheduled(event, { ...env, COMMUNITY_ANNOUNCEMENTS_ENABLED: 'false' });
      return;
    }
    await handler.scheduled(event, env);
  },
} satisfies ExportedHandler<Env>;
