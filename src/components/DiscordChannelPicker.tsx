import { useId, useMemo, useRef, useState, type KeyboardEvent } from 'react';
import { IconCheck, IconChevronDown, IconHash, IconServer } from '@tabler/icons-react';
import { cn } from 'cn';
import {
  filterChannelChoices,
  groupChannelChoices,
  type ChannelFilterChoice,
} from '@/lib/picker-filters';
import { Button } from './ui/button';
import { Input } from './ui/input';
import { Label } from './ui/label';
import { Popover, PopoverContent, PopoverTrigger } from './ui/popover';

export type DiscordChannelChoice = ChannelFilterChoice & {
  defaultMemberRestricted?: boolean;
};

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
  emptyOption?: { value: string; label: string };
};

export function DiscordChannelPicker({
  kind = 'channel',
  id,
  label,
  hideLabel,
  className,
  choices,
  value,
  onChange,
  disabled,
  placeholder,
  unavailableLabel,
  emptyOption,
}: Props) {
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
    if (next) {
      setContainer(button.current?.closest<HTMLElement>('[role="dialog"], [role="alertdialog"]') ?? undefined);
    } else {
      setQuery('');
      setCursor(0);
    }
    setOpen(next);
  }

  const allChoices = useMemo<DiscordChannelChoice[]>(
    () => (emptyOption ? [{ id: emptyOption.value, name: emptyOption.label }, ...choices] : [...choices]),
    [choices, emptyOption],
  );
  const current = allChoices.find((choice) => choice.id === value);
  const isSpecialEmpty = emptyOption && value === emptyOption.value;
  const visible = useMemo(
    () => filterChannelChoices(allChoices, query, isServer),
    [allChoices, query, isServer],
  );
  const groups = useMemo(() => groupChannelChoices(visible), [visible]);
  const activeIndex = visible.length ? Math.min(cursor, visible.length - 1) : -1;

  function choose(choice: DiscordChannelChoice | undefined) {
    if (!choice || choice.disabled || disabled) return;
    onChange(choice.id);
    changeOpen(false);
  }

  function move(event: KeyboardEvent) {
    if (event.key !== 'ArrowDown' && event.key !== 'ArrowUp') return;
    event.preventDefault();
    if (!visible.length) return;
    const index = (activeIndex + (event.key === 'ArrowDown' ? 1 : -1) + visible.length) % visible.length;
    setCursor(index);
    document.getElementById(listId + '-' + index)?.scrollIntoView?.({ block: 'nearest' });
  }

  const triggerText = current
    ? current.name +
      (current.categoryName && current.id !== emptyOption?.value ? ` · ${current.categoryName}` : '') +
      (current.detail ? ' (' + current.detail + ')' : '')
    : (value ? unavailableLabel : undefined) ?? placeholder ?? ('Choose a ' + kind);

  return (
    <div className={cn('min-w-0 space-y-1.5', className)}>
      {!hideLabel && <Label htmlFor={trigger}>{label}</Label>}
      <Popover open={open && !disabled} onOpenChange={changeOpen}>
        <PopoverTrigger asChild>
          <Button
            ref={button}
            type="button"
            id={trigger}
            aria-label={label}
            role="combobox"
            aria-expanded={open && !disabled}
            aria-haspopup="dialog"
            variant="outline"
            disabled={disabled || !allChoices.length}
            className="w-full min-w-0 justify-between font-normal"
            onKeyDown={(event) => {
              if (['ArrowDown', 'Enter', ' '].includes(event.key)) {
                event.preventDefault();
                changeOpen(true);
              }
            }}
          >
            <span className="flex min-w-0 items-center gap-1.5 truncate">
              {current && !isSpecialEmpty && <ChoiceIcon size={14} aria-hidden="true" />}
              <span className="truncate">{triggerText}</span>
            </span>
            <IconChevronDown size={14} aria-hidden="true" className="shrink-0 opacity-60" />
          </Button>
        </PopoverTrigger>
        <PopoverContent
          container={container}
          aria-label={label}
          align="start"
          className="w-(--radix-popover-trigger-width) min-w-52 gap-2 rounded-xl p-2"
          onOpenAutoFocus={(event) => {
            if (search.current) {
              event.preventDefault();
              search.current.focus();
            }
          }}
        >
          <Input
            ref={search}
            type="search"
            value={query}
            placeholder={isServer ? 'Search servers...' : 'Search by name, category, or ID...'}
            aria-label={searchLabel}
            aria-controls={listId}
            aria-activedescendant={activeIndex < 0 ? undefined : listId + '-' + activeIndex}
            role="combobox"
            aria-expanded="true"
            aria-autocomplete="list"
            onChange={(event) => {
              setQuery(event.target.value);
              setCursor(0);
            }}
            onKeyDown={(event) => {
              move(event);
              if (event.key === 'Enter') {
                event.preventDefault();
                choose(visible[activeIndex]);
              }
            }}
          />
          <ul id={listId} role="listbox" aria-label={isServer ? 'Servers' : 'Channels'} className="max-h-60 overflow-y-auto">
            {groups.map((group) => (
              <div key={group.category ?? '__flat__'} role={group.category ? 'group' : undefined} aria-label={group.category ?? undefined}>
                {group.category ? (
                  <li
                    role="presentation"
                    className="px-2 pt-2 pb-1 text-xs font-medium text-muted-foreground"
                  >
                    {group.category}
                  </li>
                ) : null}
                {group.items.map(({ choice, flatIndex }) => {
                  const isEmptyRow = emptyOption && choice.id === emptyOption.value;
                  return (
                    <li
                      key={choice.id}
                      id={listId + '-' + flatIndex}
                      role="option"
                      aria-selected={choice.id === value}
                      aria-disabled={choice.disabled || undefined}
                      className={cn(
                        'flex min-w-0 cursor-pointer items-center gap-2 rounded-md px-2 py-1.5 text-sm',
                        flatIndex === activeIndex && 'bg-accent text-accent-foreground',
                        choice.disabled && 'cursor-default opacity-55',
                      )}
                      onPointerMove={() => setCursor(flatIndex)}
                      onMouseDown={(event) => event.preventDefault()}
                      onClick={() => choose(choice)}
                      onKeyDown={(event) => {
                        move(event);
                        if (event.key === 'Enter') {
                          event.preventDefault();
                          choose(choice);
                        }
                      }}
                    >
                      {!isEmptyRow && <ChoiceIcon size={14} aria-hidden="true" className="shrink-0" />}
                      <span className="truncate">
                        {!isServer && !isEmptyRow && '#'}
                        {choice.name}
                        {choice.detail ? ' (' + choice.detail + ')' : ''}
                      </span>
                      {choice.id === value && <IconCheck size={14} aria-hidden="true" className="ml-auto shrink-0" />}
                    </li>
                  );
                })}
              </div>
            ))}
          </ul>
          {visible.length === 0 && (
            <p role="status" className="px-2 text-xs text-muted-foreground">
              No matching {plural}
            </p>
          )}
        </PopoverContent>
      </Popover>
    </div>
  );
}
