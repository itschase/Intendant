import { statsDayMs, type CommunityStatsResponse } from '../../shared/community-stats';

export function dailyCommunityStats(stats: CommunityStatsResponse) {
  const dayStart = (date: number) => Math.floor(date / statsDayMs) * statsDayMs;
  const start = dayStart(stats.from);
  const dates = Array.from({ length: Math.max(0, Math.ceil((stats.until - start) / statsDayMs)) },
    (_, index) => start + index * statsDayMs);
  function summarize(source: Array<{ bucket_start: number; value: number; coverage: number }>) {
    const totals = new Map<number, { value: number; coverage: number }>();
    for (const { bucket_start, value, coverage } of source) {
      const day = dayStart(bucket_start);
      const current = totals.get(day) ?? { value: 0, coverage: 0 };
      totals.set(day, { value: current.value + value, coverage: current.coverage + coverage });
    }
    return dates.map(date => ({ date, value: totals.get(date)?.value ?? null, coverage: totals.get(date)?.coverage ?? 0 }));
  }
  return {
    dates,
    joins: summarize(stats.buckets.filter(b => b.joins > 0).map(b => ({ ...b, value: b.joins, coverage: 0 }))),
    leaves: summarize(stats.buckets.filter(b => b.leaves > 0).map(b => ({ ...b, value: b.leaves, coverage: 0 }))),
    messages: summarize(stats.activity.messages.map(b => ({ ...b, value: b.total, coverage: b.covered_minutes }))),
    voice: summarize(stats.activity.voice.map(b => ({ ...b, value: b.total / 60_000, coverage: b.covered_minutes }))),
  };
}

/** Export only aggregates already loaded for the owner. Blank cells mean unobserved, not zero. */
export function communityStatsCsv(stats: CommunityStatsResponse) {
  const { dates, joins, leaves, messages, voice } = dailyCommunityStats(stats);
  return [
    'date_utc,observed_joins,observed_leaves,messages,message_minutes_observed,voice_minutes,voice_minutes_observed',
    ...dates.map((date, i) => [
      new Date(date).toISOString().slice(0, 10), joins[i].value ?? '', leaves[i].value ?? '',
      messages[i].value ?? '', messages[i].value === null ? '' : messages[i].coverage,
      voice[i].value === null ? '' : Number(voice[i].value.toFixed(4)), voice[i].value === null ? '' : voice[i].coverage,
    ].join(',')),
  ].join('\r\n') + '\r\n';
}
