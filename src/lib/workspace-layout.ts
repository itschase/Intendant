import { useSyncExternalStore } from 'react';
import type { NavTab } from '../../shared/types';
import { WORKSPACES, workspaceTabs } from './workspace-categories';
import { workspacePreferencesEvent, workspaceShortcutKey, workspaceShortcutLimit } from './workspace-shortcuts';

const valid = new Set(workspaceTabs.map(item => item.id));
const core = new Set<NavTab>(['overview', 'setup', 'issues', 'notifications']);
export const canHideWorkspace = (tab: NavTab) => valid.has(tab) && !core.has(tab);
export const workspaceLayouts = {
  full: { label: 'All workspaces', tabs: [] },
  publishing: { label: 'Publishing', tabs: ['embeds', 'publishing-calendar', 'announcements', 'social', 'content-bundles', 'campaign-briefs', 'launch-desk', 'brand-kits', 'multi-server-publish', 'channel-directory'] },
  creators: { label: 'Creators', tabs: ['creator-hub', 'creator-sources', 'creator-teams', 'content-bundles', 'campaign-briefs', 'launch-desk', 'brand-kits', 'social', 'publishing-calendar'] },
  community: { label: 'Community management', tabs: ['members', 'roles', 'role-panels', 'fan-subscriptions', 'member-perks', 'moderation', 'stats', 'statistics-channels', 'networks', 'server-operations', 'operator-review', 'activity', 'channel-directory'] },
} satisfies Record<string, { label: string; tabs: NavTab[] }>;
export type LayoutPreset = keyof typeof workspaceLayouts;
type Scope = Parameters<typeof workspaceShortcutKey>[0];
export type WorkspaceLayout = { hidden: NavTab[]; pinned: NavTab[] };
const eventName = workspacePreferencesEvent;
const emptySnapshot = '["",""]';
const distinct = (value: unknown) => Array.isArray(value) ? [...new Set(value.filter((x): x is NavTab => typeof x === 'string' && valid.has(x as NavTab)))] : [];
function parse(raw: string) {
  if (raw.length > 2048) return [];
  try { return distinct(JSON.parse(raw)); } catch { return []; }
}
const hideKey = (key: string) => key.replace(':workspace-shortcuts:', ':workspace-layout:');
function snapshot(key: string | null) {
  if (!key) return emptySnapshot;
  try { return JSON.stringify([localStorage.getItem(key) ?? '', localStorage.getItem(hideKey(key)) ?? '']); }
  catch { return emptySnapshot; }
}

export function signalWorkspacePreferences() { window.dispatchEvent(new Event(eventName)); }

const subscribe = (listener: () => void) => {
  window.addEventListener(eventName, listener);
  window.addEventListener('storage', listener);
  return () => { window.removeEventListener(eventName, listener); window.removeEventListener('storage', listener); };
};
const serverSnapshot = () => emptySnapshot;

export function useWorkspaceLayout(scope: Scope) {
  const key = workspaceShortcutKey(scope);
  const raw = useSyncExternalStore(subscribe, () => snapshot(key), serverSnapshot);
  const [pins, hidden] = JSON.parse(raw) as string[];
  return { key, pinned: parse(pins).slice(0, workspaceShortcutLimit), hidden: parse(hidden).filter(canHideWorkspace) };
}

export function saveWorkspaceLayout(key: string, layout: WorkspaceLayout) {
  // Restore the previous shortcuts if writing the layout fails.
  const prev = localStorage.getItem(key);
  const prevHidden = localStorage.getItem(hideKey(key));
  const pins = [...new Set(layout.pinned.filter(tab => valid.has(tab)))].slice(0, workspaceShortcutLimit);
  const hidden = [...new Set(layout.hidden.filter(canHideWorkspace))].filter(tab => !pins.includes(tab));
  try {
    localStorage.setItem(key, JSON.stringify(pins));
    try { localStorage.setItem(hideKey(key), JSON.stringify(hidden)); }
    catch (error) {
      if (prev === null) localStorage.removeItem(key); else localStorage.setItem(key, prev);
      if (prevHidden === null) localStorage.removeItem(hideKey(key));
      throw error;
    }
    signalWorkspacePreferences();
    return true;
  } catch { return false; }
}

export function hiddenForPreset(preset: LayoutPreset): NavTab[] {
  if (preset === 'full') return [];
  const keep: readonly NavTab[] = workspaceLayouts[preset].tabs;
  return workspaceTabs.map(tab => tab.id).filter(tab => canHideWorkspace(tab) && !keep.includes(tab));
}

export function visibleWorkspaceGroups(layout: WorkspaceLayout, active: NavTab) {
  return WORKSPACES.map(group => ({ ...group, items: group.items.filter(item =>
    !layout.pinned.includes(item.id) && (item.id === active || !layout.hidden.includes(item.id))) }))
    .filter(group => group.items.length > 0);
}
