import {
  IconActivity as Activity,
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
  IconPlus as Plus,
  IconRefresh as RefreshCw,
  IconShield as Shield,
  IconAdjustmentsHorizontal as SlidersHorizontal,
  IconUsers as Users,
} from '@tabler/icons-react';
import type { MouseEvent } from 'react';
import type { GuildSummary, NavTab } from '../../shared/types';
import { GuildAvatar } from '@/components/GuildAvatar';
import { Button } from '@/components/ui/button';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import {
  Sidebar,
  SidebarContent,
  SidebarFooter,
  SidebarGroup,
  SidebarGroupContent,
  SidebarGroupLabel,
  SidebarHeader,
  SidebarMenu,
  SidebarMenuBadge,
  SidebarMenuButton,
  SidebarMenuItem,
  SidebarRail,
  useSidebar,
} from '@/components/ui/sidebar';

export type { NavTab };

interface AppSidebarProps {
  guilds: GuildSummary[];
  selectedGuildId: string | null;
  activeTab: NavTab;
  isFixture: boolean;
  isRefreshingServers: boolean;
  issueCount?: number;
  unreadNotificationCount?: number;
  onSelectGuild: (guildId: string) => void;
  onHomeLink: (event: MouseEvent<HTMLAnchorElement>) => void;
  onSelectTab: (tab: NavTab) => void;
  onRefreshServers: () => void;
  onOpenAddToDiscord: () => void;
  onInviteGuild: (guild: GuildSummary) => void;
}

const WORKSPACES: Array<{ label: string; items: Array<{ id: NavTab; label: string; icon: typeof LayoutDashboard }> }> = [
  { label: 'Server', items: [{ id: 'overview', label: 'Overview', icon: LayoutDashboard }] },
  { label: 'Messages', items: [
    { id: 'embeds', label: 'Embed Studio', icon: MessageCode },
    { id: 'announcements', label: 'Announcements', icon: Speakerphone },
    { id: 'social', label: 'Social Alerts', icon: Broadcast },
  ] },
  { label: 'Creators', items: [
    { id: 'creator-sources', label: 'Creator Sources', icon: Broadcast },
    { id: 'creator-teams', label: 'Creator Teams', icon: Users },
    { id: 'creator-hub', label: 'Creator Hub', icon: Broadcast },
    { id: 'content-bundles', label: 'Content Bundles', icon: MessageCode },
    { id: 'campaign-briefs', label: 'Campaign Briefs', icon: ClipboardList },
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
    { id: 'operator-review', label: 'Review Queue', icon: ClipboardList },
    { id: 'issues', label: 'Diagnostics', icon: Bell },
    { id: 'activity', label: 'Activity', icon: Activity },
    { id: 'notifications', label: 'Notifications', icon: Inbox },
    { id: 'setup', label: 'Setup', icon: SlidersHorizontal },
    { id: 'appearance', label: 'Appearance', icon: Palette },
    { id: 'brand-kits', label: 'Brand Kits', icon: Palette },
    { id: 'blueprints', label: 'Blueprints', icon: SlidersHorizontal },
  ] },
];

function shortInstallHint(status: GuildSummary['installationStatus']): string | null {
  switch (status) {
    case 'not_installed':
      return 'Not installed';
    case 'unavailable':
      return "Couldn't verify";
    case 'unknown':
      return 'Not checked';
    case 'installed':
    default:
      return null;
  }
}

export function AppSidebar({
  guilds,
  selectedGuildId,
  activeTab,
  isFixture,
  isRefreshingServers,
  issueCount = 0,
  unreadNotificationCount = 0,
  onSelectGuild,
  onHomeLink,
  onSelectTab,
  onRefreshServers,
  onOpenAddToDiscord,
  onInviteGuild,
}: AppSidebarProps) {
  const { setOpenMobile } = useSidebar();
  const selectedGuild = guilds.find((g) => g.id === selectedGuildId) ?? null;
  const workspaceGuilds = guilds.filter((guild) => guild.installationStatus === 'installed' || guild.id === selectedGuildId);

  return (
    <Sidebar collapsible="offcanvas">
      <SidebarHeader className="select-none gap-3 border-b border-sidebar-border px-3 py-3">
        <div className="flex items-center justify-between px-1">
          <a href="/app" aria-label="Intendant home"
            className="select-none text-lg font-semibold text-sidebar-foreground outline-none focus-visible:ring-3 focus-visible:ring-ring/30"
            onClick={(event) => {
              onHomeLink(event);
              if (event.defaultPrevented) setOpenMobile(false);
            }}>Intendant</a>
          {isFixture ? (
            <span className="text-[13px] font-medium text-muted-foreground">
              Demo
            </span>
          ) : null}
        </div>

        <div className="space-y-2">
          <div className="flex items-center justify-between gap-2 px-1">
            <span
              id="sidebar-server-picker-label"
              className="text-sm font-medium text-muted-foreground"
            >
              Server
            </span>
            {!isFixture ? (
              <Button
                type="button"
                variant="ghost"
                size="sm"
                onClick={onRefreshServers}
                disabled={isRefreshingServers}
                className="h-7 px-2 text-[13px] font-medium text-muted-foreground hover:text-foreground"
              >
                <RefreshCw
                  className={`size-3.5 ${isRefreshingServers ? 'animate-spin' : ''}`}
                  aria-hidden="true"
                />
                <span>{isRefreshingServers ? 'Refreshing' : 'Refresh servers'}</span>
              </Button>
            ) : null}
          </div>

          {workspaceGuilds.length > 0 ? (
            <Select
              value={selectedGuildId ?? ''}
              onValueChange={(val) => {
                onSelectGuild(val);
                setOpenMobile(false);
              }}
            >
              <SelectTrigger
                aria-labelledby="sidebar-server-picker-label"
                className="h-9 w-full"
              >
                <SelectValue placeholder="Select server" />
              </SelectTrigger>
              <SelectContent>
                {workspaceGuilds.map((guild) => {
                  const hint = shortInstallHint(guild.installationStatus);
                  return (
                    <SelectItem
                      key={guild.id}
                      value={guild.id}
                      className="text-sm font-medium"
                    >
                      <span className="flex min-w-0 items-center justify-between gap-2">
                        <span className="flex min-w-0 items-center gap-2">
                          <GuildAvatar name={guild.name} guildId={guild.id} iconHash={guild.iconHash} size="sm" />
                          <span className="truncate">{guild.name}</span>
                        </span>
                        {hint ? (
                          <span className="shrink-0 text-[12px] font-normal text-muted-foreground">
                            {hint}
                          </span>
                        ) : null}
                      </span>
                    </SelectItem>
                  );
                })}
              </SelectContent>
            </Select>
          ) : (
            <p className="px-1 text-[13px] font-normal text-muted-foreground">
              No installed servers to switch to.
            </p>
          )}

          {selectedGuild && selectedGuild.installationStatus === 'not_installed' ? (
            <Button
              type="button"
              size="sm"
              className="w-full justify-start"
              onClick={() => {
                onInviteGuild(selectedGuild);
                setOpenMobile(false);
              }}
            >
              <Plus className="size-3.5" aria-hidden="true" />
              <span>Invite bot</span>
            </Button>
          ) : null}

          <Button
            type="button"
            variant="outline"
            size="sm"
            className="w-full justify-start"
            onClick={() => {
              onOpenAddToDiscord();
              setOpenMobile(false);
            }}
          >
            <Plus className="size-3.5" aria-hidden="true" />
            <span>Add to Discord</span>
          </Button>
        </div>
      </SidebarHeader>

      <SidebarContent>
        {selectedGuildId ? WORKSPACES.map((group) => <SidebarGroup key={group.label} className="select-none py-1">
          <SidebarGroupLabel className="text-[13px] font-medium">
            {group.label}
          </SidebarGroupLabel>
          <SidebarGroupContent>
            <SidebarMenu>
              {group.items.map((item) => {
                const Icon = item.icon;
                const active = activeTab === item.id;
                const badgeCount =
                  item.id === 'issues'
                    ? issueCount
                    : item.id === 'notifications'
                      ? unreadNotificationCount
                      : 0;
                return (
                  <SidebarMenuItem key={item.id}>
                    <SidebarMenuButton
                      isActive={active}
                      aria-current={active ? 'page' : undefined}
                      className="h-9 text-sm font-medium"
                      onClick={() => {
                        onSelectTab(item.id);
                        setOpenMobile(false);
                      }}
                    >
                      <Icon aria-hidden="true" />
                      <span>{item.label}</span>
                    </SidebarMenuButton>
                    {badgeCount > 0 ? (
                      <SidebarMenuBadge className="tabular-nums">
                        {badgeCount}
                      </SidebarMenuBadge>
                    ) : null}
                  </SidebarMenuItem>
                );
              })}
            </SidebarMenu>
          </SidebarGroupContent>
        </SidebarGroup>) : null}
      </SidebarContent>

      {selectedGuild ? (
        <SidebarFooter className="border-t border-sidebar-border px-4 py-3">
          <div className="space-y-1 text-sm text-muted-foreground">
            <p className="truncate font-medium text-sidebar-foreground">
              {selectedGuild.name}
            </p>
            <p className="truncate text-[13px]">
              Server ID <span className="select-text font-mono tabular-nums">{selectedGuild.id}</span>
            </p>
          </div>
        </SidebarFooter>
      ) : null}

      <SidebarRail />
    </Sidebar>
  );
}
