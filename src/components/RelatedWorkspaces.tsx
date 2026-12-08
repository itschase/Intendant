import { useRef, useState } from 'react';
import { IconArrowGuide } from '@tabler/icons-react';
import type { NavTab } from '../../shared/types';
import { buildDashboardPath } from '@/lib/routing';
import { relatedWorkspaces } from '@/lib/related-workspaces';
import { Button } from '@/components/ui/button';
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuLabel, DropdownMenuTrigger } from '@/components/ui/dropdown-menu';

type Props = {
  guildId: string; tab: NavTab; labels: Record<NavTab, string>;
  onNavigate: (tab: NavTab, trigger?: HTMLElement) => void;
};

export function RelatedWorkspaces({ guildId, tab, labels, onNavigate }: Props) {
  const trigger = useRef<HTMLButtonElement>(null);
  const [open, setOpen] = useState(false);
  const destinations = relatedWorkspaces(tab);
  if (!destinations.length) return null;
  return <DropdownMenu modal={false} open={open} onOpenChange={setOpen}>
    <DropdownMenuTrigger asChild>
      <Button ref={trigger} size="icon-sm" variant="ghost" type="button" aria-label="Related workspaces" title="Related workspaces">
        <IconArrowGuide aria-hidden="true" />
      </Button>
    </DropdownMenuTrigger>
    <DropdownMenuContent align="end" className="min-w-44">
      <DropdownMenuLabel>Related workspaces</DropdownMenuLabel>
      {destinations.map(destination => <DropdownMenuItem key={destination} asChild>
        <a href={buildDashboardPath({ guildId, tab: destination })} onClick={event => {
          if (event.button !== 0 || event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) return;
          event.preventDefault();
          setOpen(false);
          onNavigate(destination, trigger.current ?? undefined);
        }}>{labels[destination]}</a>
      </DropdownMenuItem>)}
    </DropdownMenuContent>
  </DropdownMenu>;
}
