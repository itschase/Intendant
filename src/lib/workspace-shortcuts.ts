import type { NavTab } from '../../shared/types';

export const workspaceShortcutLimit = 5;
export const workspacePreferencesEvent = 'intendant:workspace-preferences';

type Scope = { accountId?: string; guildId: string | null; fixture?: boolean };

export function workspaceShortcutKey({ accountId, guildId, fixture }: Scope) {
  if (!accountId || !/^\d{17,20}$/.test(accountId) || !guildId || !/^\d{17,20}$/.test(guildId)) return null;
  return 'intendant:workspace-shortcuts:v1:' + (fixture ? 'fixture' : 'live') + ':' + accountId + ':' + guildId;
}

export function readWorkspaceShortcuts(key: string, labels: Record<NavTab, string>): NavTab[] | null {
  try {
    const raw = localStorage.getItem(key);
    if (!raw) return [];
    if (raw.length > 512) return null;
    const saved: unknown = JSON.parse(raw);
    if (!Array.isArray(saved)) return null;
    return [...new Set(saved.filter((value): value is NavTab => typeof value === 'string' && Object.hasOwn(labels, value)))]
      .slice(0, workspaceShortcutLimit);
  } catch {
    return null;
  }
}

export function changeWorkspaceShortcut(key: string, labels: Record<NavTab, string>, tab: NavTab): NavTab[] | 'full' | null {
  const saved = readWorkspaceShortcuts(key, labels);
  if (!saved || !Object.hasOwn(labels, tab)) return null;
  const removing = saved.includes(tab);
  if (!removing && saved.length >= workspaceShortcutLimit) return 'full';
  const next = removing ? saved.filter(item => item !== tab) : [tab, ...saved];
  try {
    if (next.length) localStorage.setItem(key, JSON.stringify(next));
    else localStorage.removeItem(key);
    window.dispatchEvent(new Event(workspacePreferencesEvent));
    return next;
  } catch {
    return null;
  }
}
