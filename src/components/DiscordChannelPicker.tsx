import { useId, useRef, useState, type KeyboardEvent } from 'react';
import { IconCheck, IconChevronDown, IconHash, IconServer } from '@tabler/icons-react';
import { cn } from 'cn';
import { Button } from './ui/button';
import { Input } from './ui/input';
import { Label } from './ui/label';
import { Popover, PopoverContent, PopoverTrigger } from './ui/popover';

export type DiscordChannelChoice = { id: string; name: string; detail?: string; categoryName?: string; disabled?: boolean; defaultMemberRestricted?: boolean };

function findDestinationChoices(choices: readonly DiscordChannelChoice[], query: string, isServer: boolean) {
  const trimmed = query.trim();
  if (!trimmed) return choices;
  const id = /^\d{17,20}$/.exec(trimmed)?.[0];
  const channelId = isServer ? undefined
    : (/^<#(\d{17,20})>$/.exec(trimmed)?.[1]
      ?? /^https:\/\/(?:canary\.|ptb\.)?discord\.com\/channels\/\d{17,20}\/(\d{17,20})(?:\/\d{17,20})?\/?$/i.exec(trimmed)?.[1]);
  if (id || channelId) return choices.filter(choice => choice.id === (channelId ?? id));

  const terms = trimmed.normalize('NFKC').toLowerCase().split(/\s+/)
    .map(term => isServer ? term : term.replace(/^#/, '')).filter(Boolean);
  return choices.filter(choice => {
    const text = ([choice.name, choice.categoryName, choice.detail].filter(Boolean).join(' ')).normalize('NFKC').toLowerCase();
    return terms.every(term => text.includes(term));
  });
}

type Props = {
  kind?: 'channel' | 'server';
  id?: string;
  label: string;
  hideLabel?: boolean;
  className?: string;
  choices: readonly DiscordChannelChoice[];
  value: string;
  onChange: (id: string) => void;
  disabled?: boolean;
  placeholder?: string;
  unavailableLabel?: string;
};

export function DiscordChannelPicker({ kind = 'channel', id, label, hideLabel, className, choices, value, onChange, disabled, placeholder, unavailableLabel }: Props) {
  const uid = useId();
  const isServer = kind === 'server';
  const ChoiceIcon = isServer ? IconServer : IconHash;
  const plural = isServer ? 'servers' : 'channels';
  const searchLabel = 'Search ' + plural;
  const trigger = id ?? uid + '-' + kind;
  const listId = uid + '-list';
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState('');
  const [cursor, setCursor] = useState(0);
  const search = useRef<HTMLInputElement>(null);
  const button = useRef<HTMLButtonElement>(null);
  const [container, setContainer] = useState<HTMLElement>();
  function changeOpen(next: boolean) {
    if (next) setContainer(button.current?.closest<HTMLElement>('[role="dialog"], [role="alertdialog"]') ?? undefined);
    else { setQuery(''); setCursor(0); }
    setOpen(next);
  }
  const current = choices.find(choice => choice.id === value);
  const visible = findDestinationChoices(choices, query, isServer);
  const activeIndex = visible.length ? Math.min(cursor, visible.length - 1) : -1;

  function choose(choice: DiscordChannelChoice | undefined) {
    if (!choice || choice.disabled || disabled) return;
    onChange(choice.id);
    changeOpen(false);
  }

  function move(event: KeyboardEvent) {
    const edge = !query && (event.key === 'Home' || event.key === 'End');
    if (!edge && event.key !== 'ArrowDown' && event.key !== 'ArrowUp') return;
    event.preventDefault();
    if (!visible.length) return;
    const index = edge ? (event.key === 'Home' ? 0 : visible.length - 1)
      : (activeIndex + (event.key === 'ArrowDown' ? 1 : -1) + visible.length) % visible.length;
    setCursor(index);
    document.getElementById(listId + '-' + index)?.scrollIntoView?.({ block: 'nearest' });
  }

  return <div className={cn('min-w-0 space-y-1.5', className)}>
    {!hideLabel && <Label htmlFor={trigger}>{label}</Label>}
    <Popover open={open && !disabled} onOpenChange={changeOpen}>
      <PopoverTrigger asChild>
        <Button ref={button} type="button" id={trigger} aria-label={label} role="combobox" aria-expanded={open && !disabled} aria-haspopup="dialog" variant="outline"
          disabled={disabled || !choices.length} className="w-full min-w-0 justify-between font-normal"
          onKeyDown={(event) => { if (['ArrowDown', 'Enter', ' '].includes(event.key)) { event.preventDefault(); changeOpen(true); } }}>
          <span className="flex min-w-0 items-center gap-1.5 truncate">
            {current && <ChoiceIcon size={14} aria-hidden="true" />}
            <span className="truncate">{current ? current.name + (current.categoryName ? ' · ' + current.categoryName : '') + (current.detail ? ' (' + current.detail + ')' : '') : (value ? unavailableLabel : undefined) ?? placeholder ?? ('Choose a ' + kind)}</span>
          </span>
          <IconChevronDown size={14} aria-hidden="true" className="shrink-0 opacity-60" />
        </Button>
      </PopoverTrigger>
      <PopoverContent container={container} aria-label={label} align="start" className="w-(--radix-popover-trigger-width) min-w-48 gap-2 rounded-xl p-2"
        onOpenAutoFocus={(event) => { if (search.current) { event.preventDefault(); search.current.focus(); } }}>
        <Input ref={search} type="search" value={query} placeholder={searchLabel} aria-label={searchLabel}
          aria-controls={listId} aria-activedescendant={activeIndex < 0 ? undefined : listId + '-' + activeIndex}
          role="combobox" aria-expanded="true" aria-autocomplete="list"
          onChange={event => { setQuery(event.target.value); setCursor(0); }}
          onKeyDown={event => { move(event); if (event.key === 'Enter') { event.preventDefault(); choose(visible[activeIndex]); } }} />
        <ul id={listId} role="listbox" aria-label={isServer ? 'Servers' : 'Channels'} className="max-h-56 overflow-y-auto">
          {visible.map((choice, index) => <li key={choice.id} id={listId + '-' + index} role="option" aria-label={(!isServer ? '#' : '') + choice.name + (choice.detail ? ' (' + choice.detail + ')' : '')} aria-description={choice.categoryName} aria-selected={choice.id === value} aria-disabled={choice.disabled || undefined}
            className={cn('flex min-w-0 cursor-pointer items-center gap-2 rounded-md px-2 py-1.5 text-sm', index === activeIndex && 'bg-accent text-accent-foreground', choice.disabled && 'cursor-default opacity-55')}
            onPointerMove={() => setCursor(index)} onMouseDown={event => event.preventDefault()} onClick={() => choose(choice)}
            onKeyDown={event => { move(event); if (event.key === 'Enter') { event.preventDefault(); choose(choice); } }}>
            <ChoiceIcon size={14} aria-hidden="true" className="shrink-0" /><span className="min-w-0 flex-1" title={[choice.name,choice.categoryName,choice.detail].filter(Boolean).join(' · ')}>
              <span className="block truncate">{choice.name}{choice.detail ? ' (' + choice.detail + ')' : ''}</span>
              {choice.categoryName && <span className="block truncate text-xs opacity-75">{choice.categoryName}</span>}
            </span>
            {choice.id === value && <IconCheck size={14} aria-hidden="true" className="ml-auto shrink-0" />}
          </li>)}
        </ul>
        {visible.length === 0 && <p role="status" className="px-2 text-xs text-muted-foreground">No matching {plural}</p>}
      </PopoverContent>
    </Popover>
  </div>;
}
