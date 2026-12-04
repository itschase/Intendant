import { Activity, LayoutDashboard, Shield, SlidersHorizontal } from 'lucide-react';
import type { GuildSummary } from '../../shared/types';
import { GuildAvatar } from '@/components/GuildAvatar';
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
  SidebarMenuButton,
  SidebarMenuItem,
  SidebarRail,
  useSidebar,
} from '@/components/ui/sidebar';

export type NavTab = 'overview' | 'setup' | 'roles' | 'activity';

interface AppSidebarProps {
  guilds: GuildSummary[];
  selectedGuildId: string | null;
  activeTab: NavTab;
  isFixture: boolean;
  onSelectGuild: (guildId: string) => void;
  onSelectTab: (tab: NavTab) => void;
}

const NAV_ITEMS: Array<{
  id: NavTab;
  label: string;
  icon: typeof LayoutDashboard;
}> = [
  { id: 'overview', label: 'Overview', icon: LayoutDashboard },
  { id: 'setup', label: 'Setup', icon: SlidersHorizontal },
  { id: 'roles', label: 'Roles & Permissions', icon: Shield },
  { id: 'activity', label: 'Activity', icon: Activity },
];

export function AppSidebar({
  guilds,
  selectedGuildId,
  activeTab,
  isFixture,
  onSelectGuild,
  onSelectTab,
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

        {guilds.length > 0 ? (
          <div className="space-y-1.5">
            <span
              id="sidebar-server-picker-label"
              className="block px-1 text-sm font-medium text-muted-foreground"
            >
              Server
            </span>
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
                {guilds.map((guild) => (
                  <SelectItem key={guild.id} value={guild.id} className="text-sm font-medium">
                    <span className="flex min-w-0 items-center gap-2">
                      <GuildAvatar name={guild.name} size="sm" />
                      <span className="truncate">{guild.name}</span>
                    </span>
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
        ) : null}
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
