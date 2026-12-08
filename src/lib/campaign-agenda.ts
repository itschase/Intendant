import type { CampaignBrief } from './campaign-briefs';

export const agendaSections = {
  overdue: 'Overdue',
  today: 'Today',
  upcoming: 'Upcoming',
  undated: 'No target date',
} as const;

export type AgendaSection = keyof typeof agendaSections;

export function localCampaignDay(date: Date): string {
  const pad = (value: number) => String(value).padStart(2, '0');
  return [date.getFullYear(), pad(date.getMonth() + 1), pad(date.getDate())].join('-');
}

export function groupCampaignAgenda(briefs: readonly CampaignBrief[], today: string): Record<AgendaSection, CampaignBrief[]> {
  const groups: Record<AgendaSection, CampaignBrief[]> = { overdue: [], today: [], upcoming: [], undated: [] };
  for (const brief of briefs) {
    if (brief.archived) continue;
    const target = brief.launchDate;
    groups[!target ? 'undated' : target < today ? 'overdue' : target === today ? 'today' : 'upcoming'].push(brief);
  }
  groups.overdue.sort((a, b) => b.launchDate.localeCompare(a.launchDate));
  groups.upcoming.sort((a, b) => a.launchDate.localeCompare(b.launchDate));
  return groups;
}

// A target is a calendar date, not a timestamp. Formatting in UTC preserves the
// saved day in every locale, while comparisons use the browser's local day.
const targetFormatter = new Intl.DateTimeFormat(undefined, { dateStyle: 'medium', timeZone: 'UTC' });
export const formatCampaignDate = (day: string) => targetFormatter.format(new Date(day + 'T00:00:00Z'));
