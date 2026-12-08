import type { NavTab } from '../../shared/types';

export const managedMessages = [
  { route: 'creator-hub', name: 'Creator Hub', detail: 'Edit social cards, covers, recent posts, and the pinned hub.', searchTerms: 'tiktok youtube twitch kick instagram profile links banner' },
  { route: 'social', name: 'Social Alerts', detail: 'Edit alerts for new uploads and live streams.', searchTerms: 'tiktok youtube twitch kick instagram clips videos posts notifications' },
  { route: 'announcements', name: 'Announcements', detail: 'Edit welcome, goodbye, boost, and ban messages.', searchTerms: 'join leave member' },
  { route: 'content-bundles', name: 'Content Bundles', detail: 'Edit collections of links that publish together.', searchTerms: 'showcase playlist posts' },
  { route: 'role-panels', name: 'Role Panels', detail: 'Edit messages members use to choose roles.', searchTerms: 'buttons picker role menus' },
  { route: 'fan-subscriptions', name: 'Fan Subscriptions', detail: 'Edit opt-in panels for creator and community alerts.', searchTerms: 'role notifications button' },
] satisfies Array<{ route: NavTab; name: string; detail: string; searchTerms: string }>;
