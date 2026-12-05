import {
  Activity,
  Bell,
  Inbox,
  LayoutDashboard,
  Palette,
  Plus,
  RefreshCw,
  Search,
  Shield,
  SlidersHorizontal,
  Users,
} from 'lucide-react';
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
  onSelectTab: (tab: NavTab) => void;
  onRefreshServers: () => void;
  onOpenAddToDiscord: () => void;
  onOpenQuickSwitcher?: () => void;
  onInviteGuild: (guild: GuildSummary) => void;
}

const NAV_ITEMS: Array<{
  id: NavTab;
  label: string;
  icon: typeof LayoutDashboard;
}> = [
  { id: 'overview', label: 'Overview', icon: LayoutDashboard },
  { id: 'setup', label: 'Setup', icon: SlidersHorizontal },
  { id: 'roles', label: 'Roles & Permissions', icon: Shield },
  { id: 'issues', label: 'Issues', icon: Bell },
  { id: 'activity', label: 'Activity', icon: Activity },
  { id: 'notifications', label: 'Notifications', icon: Inbox },
  { id: 'members', label: 'Members', icon: Users },
  { id: 'appearance', label: 'Appearance', icon: Palette },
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
  onSelectTab,
  onRefreshServers,
  onOpenAddToDiscord,
  onOpenQuickSwitcher,
  onInviteGuild,
}: AppSidebarProps) {
  const { setOpenMobile } = useSidebar();
  const selectedGuild = guilds.find((g) => g.id === selectedGuildId) ?? null;

  return (
    <Sidebar collapsible="offcanvas">
      <SidebarHeader className="gap-3 border-b border-sidebar-border px-3 py-3">
        <div className="flex items-center justify-between px-1">
          <span className="text-[18px] leading-[1.35] font-semibold text-sidebar-foreground">
            Intendant
          </span>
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

          {guilds.length > 0 ? (
            <Select
              value={selectedGuildId ?? undefined}
              onValueChange={(val) => {
                onSelectGuild(val);
                setOpenMobile(false);
              }}
            >
              <SelectTrigger
                aria-labelledby="sidebar-server-picker-label"
                className="h-9 w-full bg-background text-sm font-medium hover:bg-accent/60 dark:bg-background dark:hover:bg-accent/60"
              >
                <SelectValue placeholder="Select server" />
              </SelectTrigger>
              <SelectContent>
                {guilds.map((guild) => {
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
              No manageable servers found yet.
            </p>
          )}

          {onOpenQuickSwitcher ? (
            <Button
              type="button"
              variant="ghost"
              size="sm"
              className="w-full justify-between px-2 text-[13px] font-normal text-muted-foreground hover:text-foreground"
              onClick={() => {
                onOpenQuickSwitcher();
                setOpenMobile(false);
              }}
            >
              <span className="flex items-center gap-2">
                <Search className="size-3.5" aria-hidden="true" />
                <span>Quick switch</span>
              </span>
              <kbd className="rounded border border-border bg-muted px-1.5 py-0.5 font-mono text-[11px] text-muted-foreground">
                ⌘K
              </kbd>
            </Button>
          ) : null}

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
        <SidebarGroup>
          <SidebarGroupLabel className="text-[13px] font-medium">
            Workspace
          </SidebarGroupLabel>
          <SidebarGroupContent>
            <SidebarMenu>
              {NAV_ITEMS.map((item) => {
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
        </SidebarGroup>
      </SidebarContent>

      {selectedGuild ? (
        <SidebarFooter className="border-t border-sidebar-border px-4 py-3">
          <div className="space-y-1 text-sm text-muted-foreground">
            <p className="truncate font-medium text-sidebar-foreground">
              {selectedGuild.name}
            </p>
            <p className="truncate text-[13px]">
              Server ID <span className="font-mono tabular-nums">{selectedGuild.id}</span>
            </p>
          </div>
        </SidebarFooter>
      ) : null}

      <SidebarRail />
    </Sidebar>
  );
}
