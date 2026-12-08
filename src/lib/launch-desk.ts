import { workspaceTasks } from './workspace-tasks';
import type { NavTab } from '../../shared/types';
import type { RouteQueryState } from './routing';

export const launchWorkspaces = {
  'campaign-briefs': { label: 'Campaign Briefs', action: 'Review the plan and message copy.' },
  'publishing-calendar': { label: 'Publishing Calendar', action: 'Review when messages are due and check for conflicts.' },
  'creator-sources': { label: 'Creator Sources', action: 'Check profiles, feeds, and alert destinations.' },
  'channel-directory': { label: 'Channel Directory', action: 'Check which channels can receive this message.' },
  'creator-hub': { label: 'Creator Hub', action: 'Review the profile and post cards.' },
  'content-bundles': { label: 'Content Bundles', action: 'Open the bundle, review its links and choose a channel.' },
  embeds: { label: 'Embed Studio', action: 'Preview the message and confirm its sender and channel.' },
  social: { label: 'Social Alerts', action: 'Check the source and its delivery history.' },
  'multi-server-publish': { label: 'Multi-server Publish', action: 'Review the selected servers and channels.' },
  issues: { label: 'Diagnostics', action: 'Check the delivery result before repeating a send.' },
} as const satisfies Partial<Record<NavTab, { label: string; action: string }>>;

export type LaunchWorkspace = keyof typeof launchWorkspaces;
export type LaunchState = 'todo' | 'prepared' | 'checked';
type LaunchView = { id: string; label: string; query: RouteQueryState };
const viewOptions: Partial<Record<LaunchWorkspace, readonly LaunchView[]>> = {
  embeds: [
    { id: 'compose', label: 'Compose', query: workspaceTasks.compose.query },
    { id: 'templates', label: 'Templates', query: workspaceTasks.templates.query },
    { id: 'scheduled', label: 'Scheduled', query: workspaceTasks.scheduled.query },
    { id: 'sent', label: 'Sent receipts', query: workspaceTasks.sent.query },
    { id: 'managed', label: 'Managed messages', query: workspaceTasks.managed.query },
  ],
  'publishing-calendar': [{ id: 'conflicts', label: 'Schedule conflicts', query: workspaceTasks.scheduleConflicts.query }],
  issues: [{ id: 'open', label: 'Open diagnostics', query: workspaceTasks.openDiagnostics.query }],
  'creator-sources': [
    { id: 'attention', label: 'Needs attention', query: workspaceTasks.sourceProblems.query },
    { id: 'overlaps', label: 'Overlapping alerts', query: workspaceTasks.alertOverlap.query },
  ],
};
export function launchViews(workspace: LaunchWorkspace) { return viewOptions[workspace] ?? []; }
export function launchView(workspace: LaunchWorkspace, id: unknown) { return launchViews(workspace).find(view => view.id === id); }
export type LaunchStep = { id: string; title: string; workspace: LaunchWorkspace; state: LaunchState; receipt: string; view?: string };
export type LaunchPlan = { id: string; title: string; date: string; archived: boolean; steps: LaunchStep[] };
export type LaunchScope = { guildId: string; accountId?: string; isFixture?: boolean };

export const MAX_LAUNCHES = 12;
export const MAX_STEPS = 12;
export const LAUNCH_STATES = { todo: 'To do', prepared: 'Prepared', checked: 'Checked by me' } as const;
const idPattern = /^[\w-]{1,80}$/;
const snowflake = /^\d{17,20}$/;
const isRecord = (value: unknown): value is Record<string, unknown> =>
  !!value && typeof value === 'object' && !Array.isArray(value);

export function launchKey(scope: LaunchScope): string | null {
  if (!scope.accountId || !snowflake.test(scope.accountId) || !snowflake.test(scope.guildId)) return null;
  return 'intendant:launch-desk:v1:' + (scope.isFixture ? 'sample:' : 'live:') + scope.accountId + ':' + scope.guildId;
}

export function launchDateIsValid(date: string): boolean {
  if (!date) return true;
  if (!/^20\d{2}-\d{2}-\d{2}$/.test(date)) return false;
  const d = new Date(date + 'T00:00:00Z');
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === date;
}

export function launchReceipt(value: string, guildId: string): string | null {
  const parsed = /^https:\/\/(?:www\.)?discord\.com\/channels\/(\d{17,20})\/(\d{17,20})\/(\d{17,20})\/?$/.exec(value.trim());
  return parsed?.[1] === guildId ? 'https://discord.com/channels/' + parsed.slice(1).join('/') : null;
}

export function parseLaunchPlan(value: unknown, guildId: string): LaunchPlan | null {
  if (!isRecord(value) || typeof value.id !== 'string' || !idPattern.test(value.id) ||
      typeof value.title !== 'string' || !value.title.trim() || value.title.length > 100 ||
      typeof value.date !== 'string' || !launchDateIsValid(value.date) || typeof value.archived !== 'boolean' ||
      !Array.isArray(value.steps) || value.steps.length > MAX_STEPS) return null;
  const steps: LaunchStep[] = [];
  for (const step of value.steps) {
    if (!isRecord(step) || typeof step.id !== 'string' || !idPattern.test(step.id) || steps.some(existing => existing.id === step.id) ||
        typeof step.title !== 'string' || !step.title.trim() || step.title.length > 100 ||
        typeof step.workspace !== 'string' || !Object.hasOwn(launchWorkspaces, step.workspace) ||
        typeof step.state !== 'string' || !Object.hasOwn(LAUNCH_STATES, step.state) ||
        typeof step.receipt !== 'string' || step.receipt.length > 120) return null;
    const receipt = step.receipt ? launchReceipt(step.receipt, guildId) : '';
    if (receipt === null) return null;
    const workspace = step.workspace as LaunchWorkspace;
    const view = launchView(workspace, step.view)?.id;
    if (step.view !== undefined && !view) return null;
    steps.push({ id: step.id, title: step.title.trim(), workspace, state: step.state as LaunchState, receipt, ...(view && { view }) });
  }
  return { id: value.id, title: value.title.trim(), date: value.date, archived: value.archived, steps };
}

export function readLaunchPlans(scope: LaunchScope): LaunchPlan[] {
  const key = launchKey(scope);
  if (!key) return [];
  try {
    const raw = localStorage.getItem(key);
    if (!raw || raw.length > 70_000) return [];
    const value: unknown = JSON.parse(raw);
    if (!Array.isArray(value)) return [];
    return value.slice(0, MAX_LAUNCHES).reduce<LaunchPlan[]>((rows, row) => {
      const plan = parseLaunchPlan(row, scope.guildId);
      if (plan && !rows.some(existing => existing.id === plan.id)) rows.push(plan);
      return rows;
    }, []);
  } catch { return []; }
}

export function saveLaunchPlans(scope: LaunchScope, plans: LaunchPlan[]): boolean {
  const key = launchKey(scope);
  if (!key || plans.length > MAX_LAUNCHES || new Set(plans.map(plan => plan.id)).size !== plans.length) return false;
  const clean = plans.map(plan => parseLaunchPlan(plan, scope.guildId));
  if (clean.some(plan => !plan)) return false;
  try { localStorage.setItem(key, JSON.stringify(clean)); return true; } catch { return false; }
}

export function blankLaunch(): LaunchPlan {
  return { id: crypto.randomUUID(), title: '', date: '', archived: false, steps: [] };
}

export function newLaunchStep(workspace: LaunchWorkspace): LaunchStep {
  return { id: crypto.randomUUID(), title: launchWorkspaces[workspace].label, workspace, state: 'todo', receipt: '' };
}

export function duplicateLaunch(source: LaunchPlan): LaunchPlan {
  const suffix = ' (copy)';
  let title = '';
  for (const character of source.title) {
    if (title.length + character.length + suffix.length > 100) break;
    title += character;
  }
  return { ...blankLaunch(), title: title.trimEnd() + suffix, steps: source.steps.map(step => ({
    ...newLaunchStep(step.workspace), title: step.title, ...(step.view && { view: step.view }),
  })) };
}

export function summarizeLaunch(plan: LaunchPlan): { checked: number; next?: LaunchStep } {
  return { checked: plan.steps.filter(step => step.state === 'checked').length,
    next: plan.steps.find(step => step.state !== 'checked') };
}

export function formatLaunchHandoff(plan: LaunchPlan): string {
  const oneLine = (value: string) => value.replace(/\b(?:https?:\/\/|www\.)\S+/gi, '[link omitted]')
    .replace(/\b\d{17,20}\b/g, '[ID omitted]').replace(/\p{Cc}|\p{Cf}/gu, ' ').replace(/\s+/g, ' ').trim();
  return [
    'Intendant launch handoff',
    oneLine(plan.title),
    ...(plan.date ? ['Target date: ' + plan.date] : []),
    'Personal progress only. Not proof of Discord delivery.',
    '',
    ...plan.steps.map((step, index) => (index + 1) + '. [' + LAUNCH_STATES[step.state] + '] ' +
      oneLine(step.title) + ' (' + launchWorkspaces[step.workspace].label + ')'),
    '',
  ].join('\n');
}
