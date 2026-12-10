import { IconChevronDown, IconPlus as Plus, IconRefresh as RefreshCw } from '@tabler/icons-react';
import { useId, useState, type MouseEvent } from 'react';
import { workspaceTabs } from '@/lib/workspace-categories';
import { useWorkspaceLayout, visibleWorkspaceGroups } from '@/lib/workspace-layout';
import { WorkspaceOrganizer } from '@/components/WorkspaceOrganizer';
import { isRecoveryTab } from '../../shared/server-permission-lock';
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
  recoveryOnly?: boolean;
  accountId?: string;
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
  recoveryOnly = false,
  accountId,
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
  const { isMobile, setOpenMobile } = useSidebar();
  const [collapsed, setCollapsed] = useState<string[]>([]);
  const groupId = useId();
  const layout = useWorkspaceLayout({ accountId, guildId: selectedGuildId, fixture: isFixture });
  const groups = recoveryOnly ? [{ label: 'Server', items: workspaceTabs.filter(item => isRecoveryTab(item.id)) }] : visibleWorkspaceGroups(layout, activeTab);
  const pinned = recoveryOnly ? [] : layout.pinned.flatMap(tab => workspaceTabs.filter(item => item.id === tab));

  function renderWorkspace(item: typeof workspaceTabs[number]) {
    const Icon = item.icon;
    const active = activeTab === item.id;
    const badgeCount = item.id === 'issues' ? issueCount : item.id === 'notifications' ? unreadNotificationCount : 0;
    return <SidebarMenuItem key={item.id}>
      <SidebarMenuButton isActive={active} aria-current={active ? 'page' : undefined}
        className="h-9 text-sm font-medium" onClick={() => { onSelectTab(item.id); setOpenMobile(false); }}>
        <Icon aria-hidden="true" /><span>{item.label}</span>
      </SidebarMenuButton>
      {badgeCount > 0 && <SidebarMenuBadge className="tabular-nums">{badgeCount}</SidebarMenuBadge>}
    </SidebarMenuItem>;
  }
  const selectedGuild = guilds.find((g) => g.id === selectedGuildId) ?? null;
  const workspaceGuilds = guilds.filter((guild) => guild.installationStatus === 'installed' || guild.id === selectedGuildId);

  return (
    <Sidebar collapsible="offcanvas">
      <SidebarHeader className="select-none gap-3 border-b border-sidebar-border px-3 py-3">
        <div className={isMobile ? "flex items-center justify-between pl-1 pr-11" : "flex items-center justify-between px-1"}>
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
        {selectedGuildId && pinned.length > 0 && <SidebarGroup className="select-none py-1">
          <SidebarGroupLabel className="text-[13px] font-medium">Pinned</SidebarGroupLabel>
          <SidebarMenu aria-label="Pinned workspaces">{pinned.map(renderWorkspace)}</SidebarMenu>
        </SidebarGroup>}
        {selectedGuildId ? groups.map((group, index) => {
          const isCurrent = group.items.some(item => item.id === activeTab);
          const isCollapsed = collapsed.includes(group.label) && !isCurrent;
          const hiddenAlerts = isCollapsed && group.items.reduce((sum, item) => sum +
            (item.id === 'issues' ? issueCount : item.id === 'notifications' ? unreadNotificationCount : 0), 0);
          const id = groupId + '-workspace-group-' + index;
          return <SidebarGroup key={group.label} className="select-none py-1">
          {group.items.length > 1 ? (
            <SidebarGroupLabel asChild className="justify-between text-[13px] font-medium hover:bg-sidebar-accent">
              <button type="button" aria-controls={id}
                aria-expanded={!isCollapsed}
                onClick={() => !isCurrent && setCollapsed(groups => groups.includes(group.label)
                  ? groups.filter(label => label !== group.label) : [...groups, group.label])}
                aria-disabled={isCurrent || undefined}
              >
                {group.label}
                {!!hiddenAlerts && <span className="ml-auto tabular-nums" aria-label={hiddenAlerts + ' alerts'}>{hiddenAlerts}</span>}
                <IconChevronDown className={isCollapsed ? '-rotate-90' : undefined} aria-hidden="true" />
              </button>
            </SidebarGroupLabel>
          ) : <SidebarGroupLabel className="text-[13px] font-medium">{group.label}</SidebarGroupLabel>}
          <SidebarGroupContent id={id} hidden={isCollapsed}>
            <SidebarMenu>
              {group.items.map(renderWorkspace)}
            </SidebarMenu>
          </SidebarGroupContent>
          </SidebarGroup>;
        }) : null}
      </SidebarContent>

      {selectedGuild ? (
        <SidebarFooter className="border-t border-sidebar-border px-4 py-3">
          {!recoveryOnly && layout.key && <WorkspaceOrganizer key={layout.key} storageKey={layout.key} preferences={layout} />}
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
