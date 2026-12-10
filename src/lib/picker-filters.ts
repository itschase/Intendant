export interface ChannelFilterChoice {
  id: string;
  name: string;
  categoryName?: string | null;
  detail?: string;
  disabled?: boolean;
}

export interface ChannelGroup<T extends ChannelFilterChoice> {
  category: string | null;
  items: Array<{ choice: T; flatIndex: number }>;
}

export function filterChannelChoices<T extends ChannelFilterChoice>(
  choices: readonly T[],
  query: string,
  isServer: boolean,
): T[] {
  const trimmed = query.trim();
  if (!trimmed) return [...choices];

  const idMatch = /^\d{17,20}$/.exec(trimmed)?.[0];
  const channelId = isServer
    ? undefined
    : (/^<#(\d{17,20})>$/.exec(trimmed)?.[1] ??
      /^https:\/\/(?:canary\.|ptb\.)?discord\.com\/channels\/\d{17,20}\/(\d{17,20})(?:\/\d{17,20})?\/?$/i.exec(
        trimmed,
      )?.[1]);
  if (idMatch || channelId) {
    const target = channelId ?? idMatch;
    return choices.filter((choice) => choice.id === target);
  }

  const terms = trimmed
    .normalize('NFKC')
    .toLowerCase()
    .split(/\s+/)
    .map((term) => (isServer ? term : term.replace(/^#/, '')))
    .filter(Boolean);

  return choices.filter((choice) => {
    const haystack = [choice.name, choice.categoryName ?? '', choice.detail ?? '']
      .join(' ')
      .normalize('NFKC')
      .toLowerCase();
    return terms.every((term) => haystack.includes(term));
  });
}

export function groupChannelChoices<T extends ChannelFilterChoice>(
  choices: readonly T[],
): ChannelGroup<T>[] {
  const hasCategories = choices.some((choice) => Boolean(choice.categoryName?.trim()));
  if (!hasCategories) {
    return [
      {
        category: null,
        items: choices.map((choice, flatIndex) => ({ choice, flatIndex })),
      },
    ];
  }

  const buckets = new Map<string, T[]>();
  for (const choice of choices) {
    const label = choice.categoryName?.trim() || 'Uncategorized';
    const existing = buckets.get(label);
    if (existing) existing.push(choice);
    else buckets.set(label, [choice]);
  }

  const groups: ChannelGroup<T>[] = [];
  let flatIndex = 0;
  for (const [category, groupChoices] of buckets) {
    groups.push({
      category,
      items: groupChoices.map((choice) => ({ choice, flatIndex: flatIndex++ })),
    });
  }
  return groups;
}

export interface ThreadChannelLike {
  id: string;
  parentId?: string | null;
  isThread: boolean;
}

export function filterThreadsForChannel<T extends ThreadChannelLike>(
  channels: readonly T[],
  selectedChannelId: string,
): T[] {
  if (!selectedChannelId) return [];
  return channels.filter(
    (channel) => channel.isThread && channel.parentId === selectedChannelId,
  );
}

export function resolveSelectedThreadForChannel<T extends ThreadChannelLike>(
  channels: readonly T[],
  selectedChannelId: string,
  currentThreadId: string,
): string {
  if (!currentThreadId || currentThreadId === 'none' || !selectedChannelId) return 'none';
  const valid = channels.some(
    (channel) =>
      channel.isThread &&
      channel.parentId === selectedChannelId &&
      channel.id === currentThreadId,
  );
  return valid ? currentThreadId : 'none';
}

export interface RoleFilterChoice {
  id: string;
  name: string;
  detail?: string;
}

export function filterRoleChoices<T extends RoleFilterChoice>(
  roles: readonly T[],
  query: string,
  excludeIds?: ReadonlySet<string>,
): T[] {
  const trimmed = query.trim();
  const base = excludeIds?.size
    ? roles.filter((role) => !excludeIds.has(role.id))
    : [...roles];
  if (!trimmed) return base;

  const exactId = /^\d{17,20}$/.exec(trimmed)?.[0];
  if (exactId) {
    return base.filter((role) => role.id === exactId);
  }

  const terms = trimmed
    .normalize('NFKC')
    .toLowerCase()
    .split(/\s+/)
    .map((term) => term.replace(/^@/, ''))
    .filter(Boolean);
  if (!terms.length) return base;

  return base.filter((role) => {
    const haystack = [role.name, role.detail ?? '', role.id]
      .join(' ')
      .normalize('NFKC')
      .toLowerCase();
    return terms.every((term) => haystack.includes(term));
  });
}

export function bulkSelectableRoleIds(
  roles: readonly RoleFilterChoice[],
  alreadySelectedIds: readonly string[],
  excludedIds: ReadonlySet<string>,
  maxTotal: number,
  nextIdsToAdd: readonly string[],
): string[] {
  const result = alreadySelectedIds.filter((id) => !excludedIds.has(id));
  const present = new Set(result);
  const validRoleIds = new Set(roles.map((r) => r.id));

  for (const id of nextIdsToAdd) {
    if (result.length >= maxTotal) break;
    if (!validRoleIds.has(id) || excludedIds.has(id) || present.has(id)) continue;
    result.push(id);
    present.add(id);
  }
  return result;
}
