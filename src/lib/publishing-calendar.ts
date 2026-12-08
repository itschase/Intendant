import type { EmbedsWorkspaceResponse, ScheduledPublicationRecord } from '../../shared/types';

export type CalendarWindow = 'week' | 'month' | 'all';
export type CalendarView = 'upcoming' | 'attention' | 'history';
export type CalendarRow = {
  id: string; title: string; destination: string; recurrence: ScheduledPublicationRecord['recurrence'];
  status: ScheduledPublicationRecord['status']; at: number | null; group: CalendarView; isThread: boolean;
};
export const viewLabels: Record<CalendarView, string> = { upcoming: 'Upcoming', attention: 'Needs attention', history: 'History' };
export const statusLabels: Record<ScheduledPublicationRecord['status'], string> = {
  scheduled: 'Scheduled', paused: 'Paused', completed: 'Completed', failed: 'Failed', cancelled: 'Cancelled',
};

export function calendarRows(workspace: EmbedsWorkspaceResponse, now: number): CalendarRow[] {
  const templates = new Map(workspace.templates.filter(template => template.guildId === workspace.guild.id)
    .map(template => [template.id, template.name]));
  return workspace.scheduledJobs.filter(job => job.guildId === workspace.guild.id).map(job => {
    const past = job.status === 'completed' || job.status === 'cancelled';
    const source = past ? job.lastRunAt ?? job.updatedAt : job.nextRunAt;
    const timestamp = Date.parse(source);
    const at = Number.isFinite(timestamp) ? timestamp : null;
    const group: CalendarView = past ? 'history' : job.status === 'scheduled' && at !== null && at >= now ? 'upcoming' : 'attention';
    return { id: job.id, title: templates.get(job.templateId) ?? 'Unavailable template', destination: job.channelName || 'Unavailable channel',
      recurrence: job.recurrence, status: job.status, at, group, isThread: !!job.threadId };
  }).sort((a, b) => a.group === 'history' && b.group === 'history'
    ? (b.at ?? 0) - (a.at ?? 0) : (a.at ?? Infinity) - (b.at ?? Infinity) || a.id.localeCompare(b.id));
}

export function filterCalendar(rows: CalendarRow[], view: CalendarView, range: CalendarWindow, search: string, now: number) {
  const words = search.toLowerCase().trim().split(/\s+/).map(word => word.replace(/^#/, '')).filter(Boolean);
  const limit = range === 'all' ? Infinity : now + (range === 'week' ? 7 : 30) * 86_400_000;
  return rows.filter(row => row.group === view && (view !== 'upcoming' || (row.at ?? Infinity) <= limit) &&
    words.every(word => [row.title, row.destination, statusLabels[row.status], row.recurrence].join(' ').toLowerCase().includes(word)));
}
