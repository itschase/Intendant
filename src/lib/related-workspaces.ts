import type { NavTab } from '../../shared/types';

const related: Partial<Record<NavTab, readonly NavTab[]>> = {
  overview: ['setup', 'channel-directory', 'server-operations'],
  setup: ['roles', 'channel-directory', 'issues'],
  roles: ['server-operations', 'role-panels', 'activity'],
  issues: ['operator-review', 'activity', 'channel-directory'],
  activity: ['issues', 'operator-review', 'roles'],
  notifications: ['issues', 'activity'],
  members: ['roles', 'role-panels', 'moderation'],
  moderation: ['members', 'activity', 'roles'],
  appearance: ['brand-kits', 'embeds'],
  embeds: ['publishing-calendar', 'content-bundles', 'brand-kits'],
  announcements: ['channel-directory', 'issues', 'embeds'],
  stats: ['statistics-channels', 'members'],
  'statistics-channels': ['stats', 'channel-directory'],
  social: ['creator-sources', 'creator-hub', 'channel-directory'],
  'creator-hub': ['creator-sources', 'content-bundles', 'launch-desk'],
  networks: ['multi-server-publish', 'blueprints', 'roles'],
  'role-panels': ['roles', 'fan-subscriptions', 'channel-directory'],
  'brand-kits': ['appearance', 'blueprints', 'embeds'],
  'content-bundles': ['creator-hub', 'launch-desk', 'embeds'],
  blueprints: ['brand-kits', 'creator-hub', 'networks'],
  'member-perks': ['fan-subscriptions', 'members'],
  'multi-server-publish': ['networks', 'channel-directory', 'embeds'],
  'creator-teams': ['campaign-briefs', 'launch-desk'],
  'creator-sources': ['creator-hub', 'social'],
  'campaign-briefs': ['launch-desk', 'content-bundles', 'publishing-calendar'],
  'operator-review': ['issues', 'activity', 'setup'],
  'fan-subscriptions': ['role-panels', 'member-perks', 'roles'],
  'channel-directory': ['roles', 'announcements', 'embeds'],
  'launch-desk': ['campaign-briefs', 'publishing-calendar', 'content-bundles'],
  'server-operations': ['roles', 'channel-directory', 'networks'],
  'publishing-calendar': ['embeds', 'launch-desk', 'issues'],
};

export function relatedWorkspaces(tab: NavTab): readonly NavTab[] {
  return related[tab] ?? [];
}
