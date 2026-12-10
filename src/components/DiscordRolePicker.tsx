import { useId, useMemo, useRef, useState, type KeyboardEvent } from 'react';
import { IconAt, IconCheck, IconChevronDown, IconSearch, IconX } from '@tabler/icons-react';
import { cn } from 'cn';
import {
  bulkSelectableRoleIds,
  filterRoleChoices,
  type RoleFilterChoice,
} from '@/lib/picker-filters';
import { Badge } from './ui/badge';
import { Button } from './ui/button';
import { Checkbox } from './ui/checkbox';
import { Input } from './ui/input';
import { Label } from './ui/label';
import { Popover, PopoverContent, PopoverTrigger } from './ui/popover';

export type DiscordRoleChoice = RoleFilterChoice & {
  colorHex?: string | null;
  disabled?: boolean;
};

type SingleRoleProps = {
  id?: string;
  label: string;
  hideLabel?: boolean;
  className?: string;
  roles: readonly DiscordRoleChoice[];
  value: string;
  onChange: (id: string) => void;
  disabled?: boolean;
  placeholder?: string;
  unavailableLabel?: string;
  allowNone?: boolean;
  noneValue?: string;
  noneLabel?: string;
  searchPlaceholder?: string;
};

export function DiscordRolePicker({
  id,
  label,
  hideLabel,
  className,
  roles,
  value,
  onChange,
  disabled,
  placeholder = 'Select a role',
  unavailableLabel,
  allowNone = false,
  noneValue = 'none',
  noneLabel = 'None',
  searchPlaceholder = 'Search roles...',
}: SingleRoleProps) {
  const uid = useId();
  const trigger = id ?? uid + '-role';
  const listId = uid + '-role-list';
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState('');
  const [cursor, setCursor] = useState(0);
  const search = useRef<HTMLInputElement>(null);
  const button = useRef<HTMLButtonElement>(null);
  const [container, setContainer] = useState<HTMLElement>();

  const nameCounts = useMemo(() => {
    const counts = new Map<string, number>();
    for (const r of roles) counts.set(r.name, (counts.get(r.name) ?? 0) + 1);
    return counts;
  }, [roles]);

  const choices = useMemo<DiscordRoleChoice[]>(
    () => (allowNone ? [{ id: noneValue, name: noneLabel }, ...roles] : [...roles]),
    [allowNone, noneLabel, noneValue, roles],
  );

  const visible = useMemo(() => filterRoleChoices(choices, query), [choices, query]);
  const current = choices.find((r) => r.id === value);
  const activeIndex = visible.length ? Math.min(cursor, visible.length - 1) : -1;

  function changeOpen(next: boolean) {
    if (next) {
      setContainer(button.current?.closest<HTMLElement>('[role="dialog"], [role="alertdialog"]') ?? undefined);
    } else {
      setQuery('');
      setCursor(0);
    }
    setOpen(next);
  }

  function choose(choice: DiscordRoleChoice | undefined) {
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

  function formatLabel(choice: DiscordRoleChoice) {
    if (allowNone && choice.id === noneValue) return choice.name;
    const duplicate = (nameCounts.get(choice.name) ?? 0) > 1;
    return `${choice.name}${duplicate ? ` (${choice.id.slice(-6)})` : ''}${choice.detail ? ` · ${choice.detail}` : ''}`;
  }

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
            disabled={disabled || (!choices.length && !value)}
            className="w-full min-w-0 justify-between font-normal"
            onKeyDown={(event) => {
              if (['ArrowDown', 'Enter', ' '].includes(event.key)) {
                event.preventDefault();
                changeOpen(true);
              }
            }}
          >
            <span className="flex min-w-0 items-center gap-1.5 truncate">
              {current && (!allowNone || current.id !== noneValue) ? (
                current.colorHex ? (
                  <span
                    aria-hidden="true"
                    className="size-2.5 shrink-0 rounded-full border border-border"
                    style={{ backgroundColor: current.colorHex }}
                  />
                ) : (
                  <IconAt size={13} aria-hidden="true" className="shrink-0 text-muted-foreground" />
                )
              ) : null}
              <span className="truncate">
                {current
                  ? formatLabel(current)
                  : value
                    ? unavailableLabel ?? `Unavailable (${value})`
                    : choices.length
                      ? placeholder
                      : 'None available'}
              </span>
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
            placeholder={searchPlaceholder}
            aria-label={`Search ${label}`}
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
          <ul id={listId} role="listbox" aria-label={label} className="max-h-56 overflow-y-auto">
            {visible.map((choice, index) => {
              const isNone = allowNone && choice.id === noneValue;
              return (
                <li
                  key={choice.id}
                  id={listId + '-' + index}
                  role="option"
                  aria-selected={choice.id === value}
                  aria-disabled={choice.disabled || undefined}
                  className={cn(
                    'flex min-w-0 cursor-pointer items-center gap-2 rounded-md px-2 py-1.5 text-sm',
                    index === activeIndex && 'bg-accent text-accent-foreground',
                    choice.disabled && 'cursor-default opacity-55',
                  )}
                  onPointerMove={() => setCursor(index)}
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
                  {!isNone ? (
                    choice.colorHex ? (
                      <span
                        aria-hidden="true"
                        className="size-2.5 shrink-0 rounded-full border border-border"
                        style={{ backgroundColor: choice.colorHex }}
                      />
                    ) : (
                      <IconAt size={13} aria-hidden="true" className="shrink-0 text-muted-foreground" />
                    )
                  ) : null}
                  <span className="truncate">{formatLabel(choice)}</span>
                  {choice.id === value && <IconCheck size={14} aria-hidden="true" className="ml-auto shrink-0" />}
                </li>
              );
            })}
          </ul>
          {visible.length === 0 && (
            <p role="status" className="px-2 text-xs text-muted-foreground">
              No matching roles
            </p>
          )}
        </PopoverContent>
      </Popover>
    </div>
  );
}

type MultiRoleProps = {
  label: string;
  description?: string;
  roles: readonly DiscordRoleChoice[];
  selectedIds: readonly string[];
  onChange: (nextIds: string[]) => void;
  maxSelected?: number;
  excludedIds?: ReadonlySet<string>;
  disabled?: boolean;
  compact?: boolean;
};

export function DiscordMultiRolePicker({
  label,
  description,
  roles,
  selectedIds,
  onChange,
  maxSelected,
  excludedIds,
  disabled,
  compact = false,
}: MultiRoleProps) {
  const uid = useId();
  const [query, setQuery] = useState('');
  const eligibleRoles = useMemo(
    () => (excludedIds?.size ? roles.filter((r) => !excludedIds.has(r.id)) : [...roles]),
    [excludedIds, roles],
  );
  const filtered = useMemo(
    () => filterRoleChoices(eligibleRoles, query),
    [eligibleRoles, query],
  );
  const selectedSet = useMemo(() => new Set(selectedIds), [selectedIds]);
  const capReached = maxSelected !== undefined && selectedIds.length >= maxSelected;

  function toggleRole(id: string, checked: boolean) {
    if (disabled) return;
    if (checked) {
      if (maxSelected !== undefined && selectedIds.length >= maxSelected) return;
      if (!selectedSet.has(id)) onChange([...selectedIds, id]);
    } else {
      onChange(selectedIds.filter((item) => item !== id));
    }
  }

  function addVisible() {
    if (disabled) return;
    const limit = maxSelected ?? eligibleRoles.length;
    onChange(
      bulkSelectableRoleIds(
        eligibleRoles,
        selectedIds,
        excludedIds ?? new Set(),
        limit,
        filtered.map((r) => r.id),
      ),
    );
  }

  return (
    <fieldset className="min-w-0 space-y-2 rounded-md border border-border p-3" disabled={disabled}>
      <legend className="px-1 text-sm font-medium">{label}</legend>
      {(description || selectedIds.length > 0 || filtered.length > 0) && (
        <div className="flex flex-wrap items-center justify-between gap-2">
          {description ? (
            <p className="text-xs text-muted-foreground">{description}</p>
          ) : (
            <span />
          )}
          <div className="flex flex-wrap items-center gap-1.5">
            {selectedIds.length > 0 && (
              <Button
                type="button"
                variant="ghost"
                size="sm"
                className="h-6 px-2 text-xs"
                onClick={() => onChange([])}
              >
                Clear ({selectedIds.length})
              </Button>
            )}
            {filtered.length > 0 && (
              <Button
                type="button"
                variant="outline"
                size="sm"
                className="h-6 px-2 text-xs"
                disabled={capReached}
                onClick={addVisible}
              >
                Select visible
              </Button>
            )}
          </div>
        </div>
      )}

      {selectedIds.length > 0 && (
        <div className="flex flex-wrap gap-1.5" aria-label="Selected roles">
          {selectedIds.map((id) => {
            const role = roles.find((r) => r.id === id);
            return (
              <Badge key={id} variant="secondary" className="gap-1 pr-1 font-normal">
                <span className="max-w-36 truncate">@{role?.name ?? id}</span>
                <button
                  type="button"
                  aria-label={`Remove @${role?.name ?? id}`}
                  disabled={disabled}
                  onClick={() => toggleRole(id, false)}
                  className="rounded-xs p-0.5 hover:bg-muted-foreground/20 focus-visible:outline-2 focus-visible:outline-ring"
                >
                  <IconX className="size-3" aria-hidden="true" />
                </button>
              </Badge>
            );
          })}
        </div>
      )}

      <div className="relative">
        <IconSearch
          className="pointer-events-none absolute top-2 left-2.5 size-3.5 text-muted-foreground"
          aria-hidden="true"
        />
        <Input
          id={uid + '-search'}
          type="search"
          aria-label={`Filter ${label}`}
          placeholder="Search roles by name or ID..."
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          className="h-8 pl-8 text-xs"
        />
      </div>

      {filtered.length === 0 ? (
        <p role="status" className="text-xs text-muted-foreground">
          {eligibleRoles.length === 0 ? 'No roles available.' : 'No matching roles.'}
        </p>
      ) : (
        <div
          className={cn(
            'grid gap-1.5 overflow-y-auto pr-1',
            compact ? 'max-h-40 sm:grid-cols-2' : 'max-h-48 sm:grid-cols-2',
          )}
        >
          {filtered.map((role) => {
            const checked = selectedSet.has(role.id);
            const blocked = !checked && capReached;
            return (
              <label
                key={role.id}
                className={cn(
                  'flex min-w-0 cursor-pointer items-center gap-2 rounded-md border border-border px-2.5 py-1.5 text-xs hover:bg-muted/40',
                  checked && 'border-foreground/40 bg-muted/40',
                  blocked && 'cursor-default opacity-50',
                )}
              >
                <Checkbox
                  checked={checked}
                  disabled={disabled || blocked}
                  onCheckedChange={(c) => toggleRole(role.id, c === true)}
                />
                {role.colorHex ? (
                  <span
                    aria-hidden="true"
                    className="size-2 shrink-0 rounded-full border border-border"
                    style={{ backgroundColor: role.colorHex }}
                  />
                ) : null}
                <span className="min-w-0 truncate font-medium">@{role.name}</span>
              </label>
            );
          })}
        </div>
      )}
    </fieldset>
  );
}

export type SearchableChoice = {
  id: string;
  name: string;
  detail?: string;
  disabled?: boolean;
};

export function SearchableOptionPicker({
  id,
  label,
  hideLabel,
  className,
  choices,
  value,
  onChange,
  disabled,
  placeholder = 'Choose…',
  searchPlaceholder = 'Search…',
  emptyText = 'No matching items',
}: {
  id?: string;
  label: string;
  hideLabel?: boolean;
  className?: string;
  choices: readonly SearchableChoice[];
  value: string;
  onChange: (id: string) => void;
  disabled?: boolean;
  placeholder?: string;
  searchPlaceholder?: string;
  emptyText?: string;
}) {
  const uid = useId();
  const trigger = id ?? uid + '-opt';
  const listId = uid + '-opt-list';
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState('');
  const [cursor, setCursor] = useState(0);
  const search = useRef<HTMLInputElement>(null);
  const button = useRef<HTMLButtonElement>(null);
  const [container, setContainer] = useState<HTMLElement>();

  const visible = useMemo(() => filterRoleChoices(choices, query), [choices, query]);
  const current = choices.find((c) => c.id === value);
  const activeIndex = visible.length ? Math.min(cursor, visible.length - 1) : -1;

  function changeOpen(next: boolean) {
    if (next) {
      setContainer(button.current?.closest<HTMLElement>('[role="dialog"], [role="alertdialog"]') ?? undefined);
    } else {
      setQuery('');
      setCursor(0);
    }
    setOpen(next);
  }

  function choose(choice: SearchableChoice | undefined) {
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
            disabled={disabled || !choices.length}
            className="w-full min-w-0 justify-between font-normal"
            onKeyDown={(event) => {
              if (['ArrowDown', 'Enter', ' '].includes(event.key)) {
                event.preventDefault();
                changeOpen(true);
              }
            }}
          >
            <span className="truncate">
              {current ? `${current.name}${current.detail ? ` (${current.detail})` : ''}` : placeholder}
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
            placeholder={searchPlaceholder}
            aria-label={`Search ${label}`}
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
          <ul id={listId} role="listbox" aria-label={label} className="max-h-56 overflow-y-auto">
            {visible.map((choice, index) => (
              <li
                key={choice.id}
                id={listId + '-' + index}
                role="option"
                aria-selected={choice.id === value}
                aria-disabled={choice.disabled || undefined}
                className={cn(
                  'flex min-w-0 cursor-pointer items-center gap-2 rounded-md px-2 py-1.5 text-sm',
                  index === activeIndex && 'bg-accent text-accent-foreground',
                  choice.disabled && 'cursor-default opacity-55',
                )}
                onPointerMove={() => setCursor(index)}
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
                <span className="truncate">
                  {choice.name}
                  {choice.detail ? ` (${choice.detail})` : ''}
                </span>
                {choice.id === value && <IconCheck size={14} aria-hidden="true" className="ml-auto shrink-0" />}
              </li>
            ))}
          </ul>
          {visible.length === 0 && (
            <p role="status" className="px-2 text-xs text-muted-foreground">
              {emptyText}
            </p>
          )}
        </PopoverContent>
      </Popover>
    </div>
  );
}
