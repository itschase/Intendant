import type { GuildIssue } from '../../shared/types';
import type { CampaignBrief } from './campaign-briefs';
import { parseContentBundleDraft } from '../../shared/content-bundles';

export type ReviewItem = {
  id: string; kind: 'diagnostic' | 'campaign'; title: string; detail: string;
  destination: 'issues' | 'campaign-briefs'; issueId?: string; date?: string; priority: number;
};

export function reviewItems(guildId: string, issues: readonly GuildIssue[] | undefined, briefs: CampaignBrief[] | null): ReviewItem[] {
  const diagnostics = (issues ?? [])
    .filter(issue => issue.guildId === guildId && issue.status !== 'resolved' && /^[a-z0-9_-]{1,80}$/i.test(issue.id))
    .map((issue): ReviewItem => {
      const reopenedAt = Date.parse(issue.reopenedAt ?? '');
      const occurrence = Number.isSafeInteger(reopenedAt) && reopenedAt > 0 ? ':' + reopenedAt : '';
      return { id: 'issue:' + issue.id + occurrence, kind: 'diagnostic', title: issue.title,
        detail: issue.stale ? 'Last known finding · verification may be stale' : issue.severity === 'error' ? 'Needs attention' : 'Review in Diagnostics',
        destination: 'issues', issueId: issue.id, priority: issue.severity === 'error' ? 0 : 2 };
    })
    .sort((a, b) => a.priority - b.priority).slice(0, 6);
  const campaigns = (briefs ?? []).filter(brief => !brief.archived).map((brief): ReviewItem => ({
    id: 'campaign:' + brief.id, kind: 'campaign', title: brief.bundle.title, destination: 'campaign-briefs', date: brief.launchDate || undefined,
    detail: parseContentBundleDraft(brief.bundle) && brief.checks.length === 3 ? 'Ready to review in Campaign Briefs'
      : 'Planning · ' + brief.checks.length + ' of 3 checklist items complete',
    priority: brief.launchDate ? 1 : 3,
  }));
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
