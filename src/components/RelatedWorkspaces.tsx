import { useRef, useState } from 'react';
import { IconArrowGuide } from '@tabler/icons-react';
import type { NavTab } from '../../shared/types';
import { buildDashboardPath, type RouteQueryState } from '@/lib/routing';
import { relatedWorkspaceActions, relatedWorkspaces } from '@/lib/related-workspaces';
import { Button } from '@/components/ui/button';
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuLabel, DropdownMenuSeparator, DropdownMenuTrigger } from '@/components/ui/dropdown-menu';

type Props = {
  guildId: string; tab: NavTab; labels: Record<NavTab, string>;
  onNavigate: (tab: NavTab, trigger?: HTMLElement, query?: RouteQueryState) => void;
};

export function RelatedWorkspaces({ guildId, tab, labels, onNavigate }: Props) {
  const trigger = useRef<HTMLButtonElement>(null);
  const [open, setOpen] = useState(false);
  const destinations = relatedWorkspaces(tab);
  const actions = relatedWorkspaceActions(tab);
  if (!destinations.length && !actions.length) return null;
  function link(destination: NavTab, label: string, query?: RouteQueryState) {
    return <DropdownMenuItem key={label} asChild>
      <a href={buildDashboardPath({ guildId, tab: destination, query })} onClick={event => {
        if (event.button !== 0 || event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) return;
        event.preventDefault();
        setOpen(false);
        onNavigate(destination, trigger.current ?? undefined, query);
      }}>{label}</a>
    </DropdownMenuItem>;
  }
  return <DropdownMenu modal={false} open={open} onOpenChange={setOpen}>
    <DropdownMenuTrigger asChild>
      <Button ref={trigger} size="icon-sm" variant="ghost" type="button" aria-label="Related workspaces" title="Related workspaces">
        <IconArrowGuide aria-hidden="true" />
      </Button>
    </DropdownMenuTrigger>
    <DropdownMenuContent align="end" className="min-w-44">
      {actions.length > 0 && <>
        <DropdownMenuLabel>Next actions</DropdownMenuLabel>
        {actions.map(action => link(action.tab, action.label, action.query))}
        <DropdownMenuSeparator />
      </>}
      <DropdownMenuLabel>Related workspaces</DropdownMenuLabel>
      {destinations.map(destination => link(destination, labels[destination]))}
    </DropdownMenuContent>
  </DropdownMenu>;
}
