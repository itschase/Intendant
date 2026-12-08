import type { EmbedsWorkspaceResponse } from '../../shared/types';

const day = 86_400_000;
const maximumSchedules = 250;
const snowflake = /^\d{17,20}$/;
export type ConflictDays = 7 | 14 | 30;
export type ConflictMinutes = 5 | 15 | 30;
type Occurrence = { id: string; title: string; at: number; isRepeat: boolean };
export type ScheduleConflict = { destination: string; isThread: boolean; key: string; firstAt: number; occurrences: Occurrence[] };

export function findPublishingConflicts(workspace: EmbedsWorkspaceResponse, now: number, days: ConflictDays, minutes: ConflictMinutes) {
  const cutoff = now + days * day;
  const interval = minutes * 60_000;
  const titles = new Map(workspace.templates.filter(row => row.guildId === workspace.guild.id).map(row => [row.id, row.name]));
  const seen = new Set<string>();
  const candidates = workspace.scheduledJobs.flatMap(job => {
    if (job.guildId !== workspace.guild.id || job.status !== 'scheduled' || seen.has(job.id) ||
      !snowflake.test(job.channelId) || (job.threadId !== null && !snowflake.test(job.threadId))) return [];
    const at = Date.parse(job.nextRunAt);
    if (!Number.isFinite(at) || at < now || at > cutoff) return [];
    seen.add(job.id);
    return [{ job, at }];
  }).sort((a, b) => a.at - b.at || a.job.id.localeCompare(b.job.id));
  const queues = new Map<string, { destination: string; isThread: boolean; occurrences: Occurrence[] }>();
  for (const { job, at } of candidates.slice(0, maximumSchedules)) {
    const key = job.threadId ? 'thread:' + job.channelId + ':' + job.threadId : 'channel:' + job.channelId;
    let queue = queues.get(key);
    if (!queue) {
      queue = { destination: job.channelName || 'Unavailable channel', isThread: !!job.threadId, occurrences: [] };
      queues.set(key, queue);
    }
    const step = job.recurrence === 'daily' ? day : job.recurrence === 'weekly' ? 7 * day : Infinity;
    for (let next = at; next <= cutoff; next += step) {
      queue.occurrences.push({ id: job.id, title: titles.get(job.templateId) ?? 'Unavailable template', at: next, isRepeat: next !== at });
    }
  }

  const groups: ScheduleConflict[] = [];
  for (const [destinationKey, queue] of queues) {
    const { occurrences, destination, isThread } = queue;
    occurrences.sort((a, b) => a.at - b.at || a.id.localeCompare(b.id));
    let start = 0;
    for (let i = 1; i <= occurrences.length; i++) {
      if (i < occurrences.length && occurrences[i].at - occurrences[i - 1].at <= interval) continue;
      if (i - start > 1) {
        const cluster = occurrences.slice(start, i);
        if (new Set(cluster.map(row => row.id)).size > 1) groups.push({
          destination, isThread, firstAt: cluster[0].at, key: destinationKey + ':' + cluster[0].at, occurrences: cluster,
        });
      }
      start = i;
    }
  }
  return { groups: groups.sort((a, b) => a.firstAt - b.firstAt || a.key.localeCompare(b.key)),
    checked: Math.min(candidates.length, maximumSchedules), omitted: Math.max(0, candidates.length - maximumSchedules) };
}
