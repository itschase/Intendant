import { useEffect, useId, useRef, useState, type KeyboardEvent } from 'react';
import { WORKSPACES, workspaceCategory } from '@/lib/workspace-categories';
import { IconSearch } from '@tabler/icons-react';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogDescription, DialogTitle, DialogTrigger } from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { changeWorkspaceShortcut, readWorkspaceShortcuts, workspaceShortcutKey } from '@/lib/workspace-shortcuts';
import { clearRecentWorkspaces, readRecentWorkspaces, recordRecentWorkspace, workspaceRecentKey } from '@/lib/workspace-recent';
import type { GuildSummary, NavTab } from '../../shared/types';

import type { RouteQueryState } from '@/lib/routing';

export type StudioFinderSection = NonNullable<RouteQueryState['studio']>;
const studioActions: ReadonlyArray<{ id: StudioFinderSection; label: string; keywords: string }> = [
  { id: 'compose', label: 'Compose a message', keywords: 'write draft send new embed' },
  { id: 'templates', label: 'Saved templates', keywords: 'template library saved drafts revisions' },
  { id: 'scheduled', label: 'Scheduled messages', keywords: 'queued schedule send later' },
  { id: 'sent', label: 'Sent receipts', keywords: 'sent history delivery receipt published attempts' },
];

type Option =
  | { kind: 'tab'; id: NavTab; label: string; section: string; keywords: string }
  | { kind: 'guild'; id: string; label: string; section: string; keywords: string }
  | { kind: 'studio'; id: StudioFinderSection; label: string; section: string; keywords: string };

const keywords: Partial<Record<NavTab, string>> = {
  'server-operations': 'bulk mass role batch sort hierarchy rename hoist compare fleet server administration',
  'channel-directory': 'discord channel list bot access posting attachments webhook destinations',
  'launch-desk': 'plan release rollout checklist handoff delivery receipts',
  'publishing-calendar': 'schedule date timezone upcoming paused completed delayed studio',
  setup: 'install bot onboarding configure add server',
  announcements: 'welcome goodbye leave join boost bans greeting',
  embeds: 'compose message draft template publish scheduled receipt',
  issues: 'errors recovery permissions readiness failures health diagnostics delivery desk',
  social: 'twitch youtube livestream notifications creator channels',
  'creator-hub': 'creator profile cover banner refresh fetch recent video uploads',
  'operator-review': 'review queue tasks pickup priorities catch up operator later parked',
  'campaign-briefs': 'plan launch campaign editorial brief release promotion content calendar',
  'creator-sources': 'source library organizer profiles channels integrations connections twitch youtube',
  'fan-subscriptions': 'fans creator opt-ins subscription notification roles',
  'creator-teams': 'contributors staff approve review creative',
  'content-bundles': 'links crosspost release',
  networks: 'network console link another server peer owners connection approval',
  'multi-server-publish': 'broadcast across servers rollout draft plan fanout',
  roles: 'moderation role security hierarchy discord',
  'role-panels': 'self service assign picks roles opt in',
  'member-perks': 'rewards redeem eligibility claims',
  stats: 'metrics analytics counts',
  'brand-kits': 'style presets color assets',
  blueprints: 'clone export import configuration',
};

function matchRank(option: Option, query: string): number {
  const label = option.label.toLowerCase();
  const words = query.split(/\s+/).filter(Boolean);
  const searchable = (label + ' ' + option.keywords + ' ' + option.section).toLowerCase();
  if (!words.every(word => searchable.includes(word))) return -1;
  return label === query ? 3 : label.startsWith(query) ? 2 : label.includes(query) ? 1 : 0;
}

type Props = {
  labels: Record<NavTab, string>;
  guilds: readonly GuildSummary[];
  guildId: string | null;
  accountId?: string;
  fixture?: boolean;
  activeTab: NavTab;
  onSelectTab: (tab: NavTab, trigger?: HTMLElement) => void;
  onSelectStudioSection?: (section: StudioFinderSection, trigger?: HTMLElement) => void;
  onSelectGuild: (id: string, trigger?: HTMLElement) => void;
};

export function WorkspaceFinder(props: Props) {
  const storageKey = workspaceShortcutKey(props);
  return <ScopedWorkspaceFinder key={storageKey ?? 'unscoped'} {...props} storageKey={storageKey} />;
}

function ScopedWorkspaceFinder({ labels, guilds, guildId, activeTab, onSelectTab, onSelectStudioSection, onSelectGuild, storageKey }: Props & { storageKey: string | null }) {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState('');
  const [category, setCategory] = useState('');
  const [shortcuts, setShortcuts] = useState<NavTab[]>([]);
  const [recent, setRecent] = useState<NavTab[]>([]);
  const recentKey = storageKey ? workspaceRecentKey(storageKey) : null;
  const [shortcutMessage, setShortcutMessage] = useState('');
  const [selected, setSelected] = useState(0);
  const id = useId();
  const trigger = useRef<HTMLButtonElement>(null);
  const input = useRef<HTMLInputElement>(null);
  const results = useRef<HTMLUListElement>(null);
  const normalized = query.trim().toLowerCase();
  const options: Option[] = [
    ...(normalized && guildId && onSelectStudioSection && Object.hasOwn(labels, 'embeds')
      ? studioActions.map(action => ({ ...action, kind: 'studio' as const, section: labels.embeds })) : []),
    ...(guildId ? (Object.entries(labels) as [NavTab, string][]).map(([id, label]) => ({
      kind: 'tab' as const, id, label, section: workspaceCategory(id), keywords: keywords[id] ?? '',
    })) : []),
    ...guilds.filter(guild => guild.id !== guildId).map(guild => ({
      kind: 'guild' as const, id: guild.id, label: guild.name, section: 'Server', keywords: 'switch discord server',
    })),
  ];
  const optionCategory = (option: Option) => option.kind === 'studio' ? workspaceCategory('embeds') : option.kind === 'guild' ? 'Servers' : option.section;
  const availableCategories = new Set(options.map(optionCategory));
  const categories = [...WORKSPACES.map(group => group.label), 'Servers', 'Other'].filter(label => availableCategories.has(label));
  const matching = options.filter(option => !category || optionCategory(option) === category).map(option => ({ option, rank: matchRank(option, normalized) }))
    .filter(row => row.rank >= 0).sort((left, right) => right.rank - left.rank).map(row => row.option);
  const pinned = shortcuts.flatMap(tab => matching.filter(option => option.kind === 'tab' && option.id === tab));
  const recentlyOpened = recent.flatMap(tab => matching.filter(option =>
    option.kind === 'tab' && option.id === tab && tab !== activeTab && !shortcuts.includes(tab),
  ));
  const matches = normalized ? matching : [
    ...pinned, ...recentlyOpened, ...matching.filter(option => !pinned.includes(option) && !recentlyOpened.includes(option)),
  ];
  const currentPinned = shortcuts.includes(activeTab);
  const focused = Math.min(selected, matches.length - 1);

  function openChange(value: boolean) {
    setOpen(value);
    setQuery('');
    setCategory('');
    setSelected(0);
    setShortcutMessage('');
    if (value && storageKey) setShortcuts(readWorkspaceShortcuts(storageKey, labels) ?? []);
    if (value && recentKey) setRecent(readRecentWorkspaces(recentKey, labels) ?? []);
  }

  // Record committed navigation, not a click that an unsaved-draft guard might cancel.
  useEffect(() => {
    if (recentKey) recordRecentWorkspace(recentKey, labels, activeTab);
  }, [activeTab, labels, recentKey]);

  function clearRecent() {
    if (!recentKey) return;
    if (!clearRecentWorkspaces(recentKey)) {
      setShortcutMessage('Could not clear recent workspaces in this browser.');
      return;
    }
    setRecent([]);
    setSelected(0);
    setShortcutMessage('Recent workspaces cleared.');
  }

  function toggleShortcut() {
    if (!storageKey) return;
    const next = changeWorkspaceShortcut(storageKey, labels, activeTab);
    if (next === 'full') setShortcutMessage('Five shortcuts saved. Open a pinned workspace and remove it to make room.');
    else if (!next) setShortcutMessage('Could not save shortcuts in this browser.');
    else {
      setShortcuts(next);
      setSelected(0);
      setShortcutMessage(next.includes(activeTab) ? 'Workspace pinned.' : 'Workspace unpinned.');
    }
  }

  useEffect(() => {
    if (open && focused >= 0) results.current?.children[focused]?.scrollIntoView?.({ block: 'nearest' });
  }, [focused, open]);

  function pick(option: Option) {
    openChange(false);
    if (option.kind === 'guild') onSelectGuild(option.id, trigger.current ?? undefined);
    else if (option.kind === 'studio') onSelectStudioSection?.(option.id, trigger.current ?? undefined);
    else if (option.id !== activeTab) onSelectTab(option.id, trigger.current ?? undefined);
  }

  function navigate(event: KeyboardEvent<HTMLInputElement>) {
    if (event.nativeEvent.isComposing || focused < 0) return;
    if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
      event.preventDefault();
      setSelected((focused + (event.key === 'ArrowDown' ? 1 : matches.length - 1)) % matches.length);
    } else if (event.key === 'Enter') {
      event.preventDefault();
      pick(matches[focused]);
    }
  }

  return <Dialog open={open} onOpenChange={openChange}>
    <DialogTrigger asChild>
      <Button ref={trigger} type="button" variant="ghost" size="icon" aria-label="Find workspace or server">
        <IconSearch className="size-4" aria-hidden="true" />
      </Button>
    </DialogTrigger>
    <DialogContent className="max-h-[85dvh] gap-3 overflow-y-auto sm:max-w-lg" onOpenAutoFocus={event => { event.preventDefault(); input.current?.focus(); }}>
      <DialogTitle>Find a workspace or server</DialogTitle>
      <DialogDescription>Search by name or task.</DialogDescription>
      <Input ref={input} value={query} onChange={event => { setQuery(event.target.value); setSelected(0); }}
        onKeyDown={navigate} placeholder="Try welcome, message templates, or a server name" role="combobox"
        aria-label="Search workspaces and servers" aria-expanded="true" aria-controls={id} aria-autocomplete="list"
        aria-activedescendant={focused >= 0 ? id + '-' + focused : undefined} />
      {guildId && categories.length > 1 && <div role="group" aria-label="Browse by category" className="flex flex-wrap gap-1">
        {['', ...categories].map(label => <Button key={label} type="button" size="sm"
          variant={label === category ? 'secondary' : 'ghost'} aria-pressed={label === category} aria-controls={id}
          onClick={() => { setCategory(label); setSelected(0); }}>
          {label || 'All'}
        </Button>)}
      </div>}
      {storageKey && Object.hasOwn(labels, activeTab) && <div className="flex flex-wrap items-center gap-2">
        <Button type="button" variant="outline" size="sm" onClick={toggleShortcut}>
          {currentPinned ? 'Unpin this workspace' : 'Pin this workspace'}
        </Button>
        {recent.length > 0 && <Button type="button" variant="ghost" size="sm" onClick={clearRecent}>Clear recent</Button>}
        {shortcutMessage && <span role="status" className="text-xs text-muted-foreground">{shortcutMessage}</span>}
      </div>}
      <ul id={id} ref={results} role="listbox" aria-label="Matching workspaces and servers" className="max-h-[min(40dvh,20rem)] overflow-y-auto">
        {matches.map((option, index) => <li role="option" id={id + '-' + index} key={option.kind + ':' + option.id}
          aria-selected={index === focused} onMouseDown={event => event.preventDefault()} onClick={() => pick(option)}
          className={'flex cursor-pointer items-center gap-2 rounded-md px-3 py-2 ' + (index === focused ? 'bg-accent text-accent-foreground' : '')}>
          <span className="min-w-0 flex-1 truncate">{option.label}</span>
          <span className="shrink-0 text-xs text-muted-foreground">{option.kind === 'tab' && shortcuts.includes(option.id) ? 'Pinned' : option.kind === 'tab' && option.id === activeTab ? 'Current' : !normalized && recentlyOpened.includes(option) ? 'Recent' : option.section}</span>
        </li>)}
      </ul>
      {!matches.length && <p role="status" className="text-muted-foreground">No matching workspaces or servers.</p>}
    </DialogContent>
  </Dialog>;
}
