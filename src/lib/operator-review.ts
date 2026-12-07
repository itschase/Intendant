import type { GuildIssue } from '../../shared/types';
import type { CampaignBrief } from './campaign-briefs';
import { parseContentBundleDraft } from '../../shared/content-bundles';

export const reviewGroups = {
  now: 'Needs attention',
  upcoming: 'Next 7 days',
  verify: 'Verify in Diagnostics',
  planned: 'Other open work',
} as const;
export type ReviewGroup = keyof typeof reviewGroups;

export function localReviewDay(now = new Date()): string {
  return String(now.getFullYear()).padStart(4, '0') + '-' +
    String(now.getMonth() + 1).padStart(2, '0') + '-' + String(now.getDate()).padStart(2, '0');
}

const dayMs = 86_400_000;
function dateDistance(date: string, today: string): number | null {
  if (!/^20[0-9]{2}-[0-9]{2}-[0-9]{2}$/.test(date)) return null;
  const parsed = Date.parse(date + 'T00:00:00Z');
  if (!Number.isFinite(parsed) || new Date(parsed).toISOString().slice(0, 10) !== date) return null;
  const current = Date.parse(today + 'T00:00:00Z');
  return Number.isFinite(current) ? (parsed - current) / dayMs : null;
}

export type ReviewItem = {
  id: string; kind: 'diagnostic' | 'campaign'; title: string; detail: string;
  destination: 'issues' | 'campaign-briefs'; issueId?: string; date?: string; priority: number; group: ReviewGroup; timing?: string;
};

export function reviewItems(guildId: string, issues: readonly GuildIssue[] | undefined, briefs: CampaignBrief[] | null, today = localReviewDay()): ReviewItem[] {
  const diagnostics = (issues ?? [])
    .filter(issue => issue.guildId === guildId && issue.status !== 'resolved' && /^[a-z0-9_-]{1,80}$/i.test(issue.id))
    .map((issue): ReviewItem => {
      const reopenedAt = Date.parse(issue.reopenedAt ?? '');
      const occurrence = Number.isSafeInteger(reopenedAt) && reopenedAt > 0 ? ':' + reopenedAt : '';
      return { id: 'issue:' + issue.id + occurrence, kind: 'diagnostic', title: issue.title,
        detail: issue.stale ? 'Last known finding · verification may be stale' : issue.severity === 'error' ? 'Needs attention' : 'Review in Diagnostics',
        destination: 'issues', issueId: issue.id, group: issue.stale ? 'verify' : issue.severity === 'error' ? 'now' : 'planned', priority: issue.stale ? 3 : issue.severity === 'error' ? 0 : 4 };
    })
    .sort((a, b) => a.priority - b.priority).slice(0, 6);
  const campaigns = (briefs ?? []).filter(brief => !brief.archived).map((brief): ReviewItem => {
    const days = dateDistance(brief.launchDate, today);
    const group = days !== null && days <= 0 ? 'now' : days !== null && days <= 7 ? 'upcoming' : 'planned';
    const timing = days === null ? undefined : days < 0 ? 'Target date passed' : days === 0 ? 'Due today' : undefined;
    return { id: 'campaign:' + brief.id, kind: 'campaign', title: brief.bundle.title, destination: 'campaign-briefs',
      date: days === null ? undefined : brief.launchDate, timing, group,
      detail: parseContentBundleDraft(brief.bundle) && brief.checks.length === 3 ? 'Ready to review in Campaign Briefs'
        : 'Planning · ' + brief.checks.length + ' of 3 checklist items complete',
      priority: group === 'now' ? 1 : group === 'upcoming' ? 2 : 5,
    };
  });
  return [...diagnostics, ...campaigns].sort((a, b) => a.priority - b.priority || (a.date ?? '').localeCompare(b.date ?? '') || a.title.localeCompare(b.title));
}

const validKey = /^(?:issue:[a-z0-9_-]{1,80}(?::[0-9]{1,16})?|campaign:[a-z0-9_-]{1,48})$/i;
export function operatorReviewKey(guildId: string, accountId: string | undefined, fixture: boolean) {
  if (!accountId || !/^\d{17,20}$/.test(accountId) || !/^\d{17,20}$/.test(guildId)) return null;
  return 'intendant:operator-review:v1:' + (fixture ? 'demo:' : 'live:') + accountId + ':' + guildId;
}

export function readParkedReviews(key: string | null): string[] {
  if (!key) return [];
  try {
    const raw = localStorage.getItem(key) ?? '[]';
    if (raw.length > 8_000) return [];
    const value: unknown = JSON.parse(raw);
    return Array.isArray(value) ? [...new Set(value.filter((id): id is string => typeof id === 'string' && validKey.test(id)))].slice(0, 40) : [];
  } catch { return []; }
}

export function writeParkedReview(key: string | null, itemId: string, parked: boolean): string[] | null {
  if (!key || !validKey.test(itemId)) return null;
  try {
    const next = readParkedReviews(key).filter(value => value !== itemId);
    if (parked) next.unshift(itemId);
    localStorage.setItem(key, JSON.stringify(next.slice(0, 40)));
    return next.slice(0, 40);
  } catch { return null; }
}
