const minuteMs = 60_000;

function wallClockUtc(year: number, month: number, day: number, hour: number, minute: number): number | null {
  if (year < 100 || month < 1 || month > 12 || day < 1 || day > 31 || hour > 23 || minute > 59) return null;
  const value = Date.UTC(year, month - 1, day, hour, minute);
  return new Date(value).getUTCDate() === day ? value : null;
}

type ScheduleInstant =
  | { ok: true; iso: string }
  | { ok: false; reason: 'invalid' | 'past' };

// The API accepts an ISO date/time with an explicit offset and saves UTC.
export function validateScheduleInstant(value: string, nowMs = Date.now()): ScheduleInstant {
  const match = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})(?::(\d{2})(?:\.\d{1,9})?)?(Z|[+-]\d{2}:\d{2})$/i.exec(value);
  if (!match || wallClockUtc(Number(match[1]), Number(match[2]), Number(match[3]), Number(match[4]), Number(match[5])) === null ||
      Number(match[6] ?? '0') > 59) return { ok: false, reason: 'invalid' };
  const timestamp = Date.parse(value);
  if (!Number.isFinite(timestamp)) return { ok: false, reason: 'invalid' };
  if (timestamp <= nowMs) return { ok: false, reason: 'past' };
  return { ok: true, iso: new Date(timestamp).toISOString() };
}

type LocalCandidate = { iso: string; offset: string };
export type LocalScheduleTime =
  | { kind: 'empty' | 'invalid' | 'nonexistent' }
  | { kind: 'unique' | 'ambiguous'; candidates: LocalCandidate[] };

export function resolveLocalScheduleTime(date: string, time: string, timeZone: string): LocalScheduleTime {
  if (!date || !time) return { kind: 'empty' };
  const dm = /^(\d{4})-(\d{2})-(\d{2})$/.exec(date);
  const tm = /^(\d{2}):(\d{2})$/.exec(time);
  if (!dm || !tm) return { kind: 'invalid' };
  const nominal = wallClockUtc(Number(dm[1]), Number(dm[2]), Number(dm[3]), Number(tm[1]), Number(tm[2]));
  if (nominal === null) return { kind: 'invalid' };

  try {
    const formatter = new Intl.DateTimeFormat('en-GB-u-ca-iso8601-nu-latn', {
      timeZone, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23',
    });
    const localMinute = (epoch: number) => {
      const fields = Object.fromEntries(formatter.formatToParts(epoch).map(part => [part.type, Number(part.value)]));
      return Date.UTC(fields.year, fields.month - 1, fields.day, fields.hour, fields.minute);
    };

    // Sample offsets on both sides of nearby transitions, then round-trip each candidate.
    // Round-tripping rejects skipped times and keeps both sides of a repeated time.
    const offsets = new Set<number>();
    for (let hours = -48; hours <= 48; hours += 6) {
      const probe = nominal + hours * 60 * minuteMs;
      offsets.add(localMinute(probe) - probe);
    }
    const candidates = [...offsets]
      .map(offset => ({ timestamp: nominal - offset, offset }))
      .filter(({ timestamp }) => localMinute(timestamp) === nominal)
      .sort((a, b) => a.timestamp - b.timestamp)
      .map(({ timestamp, offset }) => {
        const minutes = Math.abs(offset / minuteMs);
        return { iso: new Date(timestamp).toISOString(), offset: `UTC${offset < 0 ? '−' : '+'}${String(Math.floor(minutes / 60)).padStart(2, '0')}:${String(minutes % 60).padStart(2, '0')}` };
      });
    if (!candidates.length) return { kind: 'nonexistent' };
    return { kind: candidates.length === 1 ? 'unique' : 'ambiguous', candidates };
  } catch {
    return { kind: 'invalid' };
  }
}
