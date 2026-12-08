import type { NavTab } from '../../shared/types';

const recentLimit = 5;

export function workspaceRecentKey(shortcutKey: string) {
  return shortcutKey.replace(':workspace-shortcuts:', ':workspace-recent:');
}

export function readRecentWorkspaces(key: string, labels: Record<NavTab, string>): NavTab[] | null {
  try {
    const raw = localStorage.getItem(key);
    if (!raw) return [];
    if (raw.length > 512) return null;
    const saved: unknown = JSON.parse(raw);
    if (!Array.isArray(saved)) return null;
    return [...new Set(saved.filter((item): item is NavTab =>
      typeof item === 'string' && item !== 'overview' && Object.hasOwn(labels, item),
    ))].slice(0, recentLimit);
  } catch { return null; }
}

export function recordRecentWorkspace(key: string, labels: Record<NavTab, string>, tab: NavTab) {
  if (tab === 'overview' || !Object.hasOwn(labels, tab)) return;
  const saved = readRecentWorkspaces(key, labels);
  if (!saved || saved[0] === tab) return;
  try { localStorage.setItem(key, JSON.stringify([tab, ...saved.filter(item => item !== tab)].slice(0, recentLimit))); }
  catch { /* A blocked browser preference must not affect navigation. */ }
}

export function clearRecentWorkspaces(key: string) {
  try { localStorage.removeItem(key); return true; }
  catch { return false; }
}
