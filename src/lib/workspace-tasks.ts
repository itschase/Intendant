import type { NavTab } from '../../shared/types';
import type { RouteQueryState } from './routing';

type Task = { label: string; tab: NavTab; query: RouteQueryState; keywords: string };

export const workspaceTasks = {
  compose: { label: 'Compose a message', tab: 'embeds', query: { studio: 'compose' }, keywords: 'write draft send new embed' },
  templates: { label: 'Saved templates', tab: 'embeds', query: { studio: 'templates' }, keywords: 'template library saved drafts revisions' },
  scheduled: { label: 'Scheduled messages', tab: 'embeds', query: { studio: 'scheduled' }, keywords: 'queued schedule send later time' },
  sent: { label: 'Sent receipts', tab: 'embeds', query: { studio: 'sent' }, keywords: 'sent history delivery receipt published attempts' },
  managed: { label: 'Managed messages', tab: 'embeds', query: { studio: 'managed' }, keywords: 'owned feature embeds edit manage messages creator bot' },
  scheduleConflicts: { label: 'Check schedule conflicts', tab: 'publishing-calendar', query: { calendar: 'conflicts' }, keywords: 'overlap collision same channel publishing calendar double booking' },
  sourceProblems: { label: 'Review source problems', tab: 'creator-sources', query: { sourceView: 'attention' }, keywords: 'failed feed stale thumbnail provider refresh not updating missing social' },
  alertOverlap: { label: 'Find overlapping alerts', tab: 'creator-sources', query: { sourceView: 'review' }, keywords: 'duplicate alerts youtube twitch double notifications same channel' },
  prepareAlerts: { label: 'Reuse a profile for alerts', tab: 'creator-sources', query: { sourceView: 'ready-alert' }, keywords: 'saved profile social creator add configure stream alerts channels' },
  roleOrder: { label: 'Reorder Discord roles', tab: 'server-operations', query: { ops: 'order' }, keywords: 'sort rearrange role hierarchy adjust move positions drag' },
  fleet: { label: 'Compare managed servers', tab: 'server-operations', query: { ops: 'fleet' }, keywords: 'fleet differences bot permissions channels access' },
  roleDisplay: { label: 'Edit role names and display', tab: 'server-operations', query: { ops: 'display' }, keywords: 'bulk rename role hoist grouping' },
  openDiagnostics: { label: 'Review open diagnostics', tab: 'issues', query: { status: 'open' }, keywords: 'errors issues delivery permissions failures needs attention' },
  unread: { label: 'Review unread notifications', tab: 'notifications', query: { unread: true }, keywords: 'inbox unread alerts notices' },
  discordActivity: { label: 'Review Discord activity', tab: 'activity', query: { source: 'discord' }, keywords: 'audit Discord logs activity changes' },
  announcements: { label: 'Edit welcome and goodbye', tab: 'announcements', query: {}, keywords: 'join leave greet welcome message bans boosts announcements' },
  creatorPosts: { label: 'Manage creator posts', tab: 'creator-hub', query: {}, keywords: 'featured social profiles cover thumbnails posts curate pin' },
  channels: { label: 'Check where the bot can post', tab: 'channel-directory', query: {}, keywords: 'channel destination permission send embed attachments webhook' },
  embedPermissions: { label: 'Check which channels allow embeds', tab: 'channel-directory', query: { channelCheck: 'canEmbed' }, keywords: 'missing embed links permissions bot channel message preview blocked' },
  attachmentPermissions: { label: 'Check which channels allow attachments', tab: 'channel-directory', query: { channelCheck: 'canAttach' }, keywords: 'missing attach files permission upload images blocked' },
  rolePanels: { label: 'Manage self-serve roles', tab: 'role-panels', query: {}, keywords: 'reaction role buttons assign select opt in' },
  colorRoles: { label: 'Set up color roles', tab: 'role-panels', query: { panelTab: 'color-roles' }, keywords: 'color name palette swatch gradient roles' },
  network: { label: 'Connect servers', tab: 'networks', query: {}, keywords: 'network connect link server role sync owner peer' },
} as const satisfies Record<string, Task>;

export type WorkspaceTaskId = keyof typeof workspaceTasks;
export const workspaceTaskIds = Object.keys(workspaceTasks) as WorkspaceTaskId[];
