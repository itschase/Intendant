import type { Env } from '../types';

/** The publishing runner and workspace share this explicit deployment opt-in. */
export const scheduledTasksCron = '*/5 * * * *';
export const isStudioScheduleDeliveryEnabled = (env: Pick<Env, 'STUDIO_SCHEDULE_DELIVERY_ENABLED'>) =>
  env.STUDIO_SCHEDULE_DELIVERY_ENABLED === 'true';
