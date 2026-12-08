import {
  IconActivity as Activity,
  IconCalendar as Calendar,
  IconRocket as Rocket,
  IconBell as Bell,
  IconBroadcast as Broadcast,
  IconClipboardList as ClipboardList,
  IconChartBar as ChartBar,
  IconGavel as Gavel,
  IconHash as Hash,
  IconHierarchy as Hierarchy,
  IconSpeakerphone as Speakerphone,
  IconInbox as Inbox,
  IconLayoutDashboard as LayoutDashboard,
  IconMessageCode as MessageCode,
  IconPalette as Palette,
  IconShield as Shield,
  IconAdjustmentsHorizontal as SlidersHorizontal,
  IconUsers as Users,
} from '@tabler/icons-react';
import type { NavTab } from '../../shared/types';

export const WORKSPACES: Array<{ label: string; items: Array<{ id: NavTab; label: string; icon: typeof LayoutDashboard }> }> = [
  { label: 'Server', items: [
    { id: 'overview', label: 'Overview', icon: LayoutDashboard },
    { id: 'channel-directory', label: 'Channel Directory', icon: Hash },
  ] },
  { label: 'Messages', items: [
    { id: 'embeds', label: 'Embed Studio', icon: MessageCode },
    { id: 'publishing-calendar', label: 'Publishing Calendar', icon: Calendar },
    { id: 'announcements', label: 'Announcements', icon: Speakerphone },
    { id: 'social', label: 'Social Alerts', icon: Broadcast },
  ] },
  { label: 'Creators', items: [
    { id: 'creator-hub', label: 'Creator Hub', icon: Broadcast },
    { id: 'creator-sources', label: 'Creator Sources', icon: Broadcast },
    { id: 'creator-teams', label: 'Creator Teams', icon: Users },
    { id: 'campaign-briefs', label: 'Campaign Briefs', icon: ClipboardList },
    { id: 'content-bundles', label: 'Content Bundles', icon: MessageCode },
    { id: 'launch-desk', label: 'Launch Desk', icon: Rocket },
  ] },
  { label: 'Community', items: [
    { id: 'roles', label: 'Roles & Permissions', icon: Shield },
    { id: 'role-panels', label: 'Role Panels', icon: Shield },
    { id: 'fan-subscriptions', label: 'Fan Subscriptions', icon: Users },
    { id: 'member-perks', label: 'Member Perks', icon: Users },
    { id: 'members', label: 'Members', icon: Users },
    { id: 'moderation', label: 'Moderation', icon: Gavel },
    { id: 'stats', label: 'Stats', icon: ChartBar },
    { id: 'statistics-channels', label: 'Statistics Channels', icon: Hash },
  ] },
  { label: 'Networks', items: [
    { id: 'networks', label: 'Network Console', icon: Hierarchy },
    { id: 'multi-server-publish', label: 'Multi-Server Publishing', icon: Speakerphone },
  ] },
  { label: 'Operations', items: [
    { id: 'server-operations', label: 'Server Operations', icon: SlidersHorizontal },
    { id: 'operator-review', label: 'Review Queue', icon: ClipboardList },
    { id: 'issues', label: 'Diagnostics', icon: Bell },
    { id: 'activity', label: 'Activity', icon: Activity },
    { id: 'notifications', label: 'Notifications', icon: Inbox },
  ] },
  { label: 'Configuration', items: [
    { id: 'setup', label: 'Setup', icon: SlidersHorizontal },
    { id: 'appearance', label: 'Appearance', icon: Palette },
    { id: 'brand-kits', label: 'Brand Kits', icon: Palette },
    { id: 'blueprints', label: 'Blueprints', icon: SlidersHorizontal },
  ] },
];

export const workspaceTabs = WORKSPACES.flatMap(group => group.items);
export const workspaceLabels = Object.fromEntries(workspaceTabs.map(item => [item.id, item.label])) as Record<NavTab, string>;

export function workspaceCategory(tab: NavTab): string {
  return WORKSPACES.find(group => group.items.some(item => item.id === tab))?.label ?? 'Other';
}
