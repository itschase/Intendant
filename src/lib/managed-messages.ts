import type { NavTab } from '../../shared/types';

export const managedMessages = [
  { route: 'creator-hub', name: 'Creator Hub', detail: 'Profile cards, recent posts, and the pinned hub message.' },
  { route: 'social', name: 'Social Alerts', detail: 'Messages sent when connected creators publish or go live.' },
  { route: 'announcements', name: 'Announcements', detail: 'Welcome, goodbye, boost, and ban messages.' },
  { route: 'content-bundles', name: 'Content Bundles', detail: 'Cross-platform link cards and their source lists.' },
  { route: 'role-panels', name: 'Role Panels', detail: 'Messages members use to choose roles.' },
  { route: 'fan-subscriptions', name: 'Fan Subscriptions', detail: 'Opt-in panels for creator and community alerts.' },
] satisfies Array<{ route: NavTab; name: string; detail: string }>;
