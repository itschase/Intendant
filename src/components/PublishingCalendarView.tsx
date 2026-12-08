import { useId, useMemo, useState } from 'react';
import type { EmbedsWorkspaceResponse } from '../../shared/types';
import { calendarRows, filterCalendar, statusLabels, viewLabels, type CalendarRow, type CalendarView, type CalendarWindow } from '@/lib/publishing-calendar';
import { PublishingConflictReview } from '@/components/PublishingConflictReview';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Tabs, TabsList, TabsTrigger, TabsContent } from '@/components/ui/tabs';
import { Skeleton } from '@/components/ui/skeleton';

type Props = {
  workspace: EmbedsWorkspaceResponse | null; loading: boolean; error: string | null;
  viewMode?: 'list' | 'conflicts'; onViewMode?: (mode: 'list' | 'conflicts') => void;
  onLoad: () => void; onOpenStudio: (schedule?: string) => void;
};

const dateFormat = (utc: boolean) => new Intl.DateTimeFormat(undefined, {
  dateStyle: 'medium', timeStyle: 'short', ...(utc ? { timeZone: 'UTC' } : {}),
});
const repeat = { once: 'Once', daily: 'Daily', weekly: 'Weekly' } as const;
const views = Object.keys(viewLabels) as CalendarView[];

export function PublishingCalendarView({ workspace, loading, error, onLoad, onOpenStudio, viewMode, onViewMode }: Props) {
  const id = useId();
  const [view, setView] = useState<CalendarView>('upcoming');
  const [range, setRange] = useState<CalendarWindow>('month');
  const [localMode, setLocalMode] = useState<'list' | 'conflicts'>('list');
  const conflictMode = (viewMode ?? localMode) === 'conflicts';
  const changeMode = onViewMode ?? setLocalMode;
  const [utc, setUtc] = useState(false);
  const [search, setSearch] = useState('');
  // The first load and every explicit refresh capture a stable snapshot clock.
  const [firstOpened] = useState(Date.now);
  const [requestedAt, setRequestedAt] = useState(firstOpened);
  const rows = useMemo(() => workspace ? calendarRows(workspace, requestedAt) : [], [workspace, requestedAt]);
  const filtered = filterCalendar(rows, view, range, search, requestedAt);
  const dates = useMemo(() => dateFormat(utc), [utc]);
  const days = useMemo(() => new Intl.DateTimeFormat(undefined, {
    year: 'numeric', month: 'short', day: 'numeric', weekday: 'short', ...(utc ? { timeZone: 'UTC' } : {}),
  }), [utc]);
  const agenda = new Map<string, CalendarRow[]>();
  for (const row of filtered) {
    const day = row.at === null ? 'Date unavailable' : days.format(row.at);
    const sameDay = agenda.get(day);
    if (sameDay) sameDay.push(row);
    else agenda.set(day, [row]);
  }

  return <section className="space-y-5" aria-labelledby={id + '-title'}>
    <header className="flex flex-wrap items-start justify-between gap-3">
      <div className="min-w-0">
        <h1 id={id + '-title'} className="text-2xl font-semibold text-balance">Publishing Calendar</h1>
        <p className="mt-1 text-sm text-muted-foreground">Review saved schedules. Edit them in Embed Studio.</p>
      </div>
      <div className="flex flex-wrap gap-2">
        <Button type="button" variant="outline" onClick={() => onOpenStudio()}>Open Studio schedules</Button>
        <Button type="button" disabled={loading} onClick={() => { setRequestedAt(Date.now()); onLoad(); }}>
          {loading ? 'Checking schedules' : workspace ? 'Refresh schedules' : 'Load schedules'}
        </Button>
      </div>
    </header>

    {loading ? <div className="space-y-2" aria-label="Loading schedules" role="status">
      <Skeleton className="h-10 w-40" /><Skeleton className="h-16" /><Skeleton className="h-16" />
    </div> : error ? <p role="alert" className="text-sm text-destructive">{error}</p> : workspace ? <>
      <p className="text-sm" role="status">
        {workspace.scheduleDelivery === 'active' ? 'Studio schedule delivery is enabled.'
          : workspace.scheduleDelivery === 'inactive' ? 'Studio schedule delivery is off. Saved jobs will not run while it is off.'
          : 'Studio schedule delivery could not be verified.'}
      </p>
      <div className="flex flex-wrap gap-2" role="group" aria-label="Calendar view">
        <Button type="button" size="sm" aria-pressed={!conflictMode} variant={!conflictMode ? 'secondary' : 'outline'} onClick={() => changeMode('list')}>Schedule list</Button>
        <Button type="button" size="sm" aria-pressed={conflictMode} variant={conflictMode ? 'secondary' : 'outline'} onClick={() => changeMode('conflicts')}>Review conflicts</Button>
        {conflictMode && <Button type="button" size="sm" variant="ghost" aria-pressed={utc} onClick={() => setUtc(value => !value)}>Show UTC</Button>}
      </div>
      {conflictMode ? <PublishingConflictReview workspace={workspace} now={requestedAt} utc={utc} dateFormat={dates} onReview={onOpenStudio} />
        : <Tabs value={view} onValueChange={value => { if (views.some(option => option === value)) setView(value as CalendarView); }}>
        <TabsList aria-label="Schedule status" className="max-w-full">
          {views.map(key => <TabsTrigger key={key} value={key} className="px-2 text-xs sm:px-3 sm:text-sm">
            {viewLabels[key]} <span className="hidden tabular-nums sm:inline">({rows.filter(row => row.group === key).length})</span>
          </TabsTrigger>)}
        </TabsList>
        <div className="mt-3 grid gap-3 sm:grid-cols-[minmax(12rem,1fr)_11rem_11rem]">
          <div className="space-y-1"><Label htmlFor={id + '-search'}>Search schedules</Label>
            <Input id={id + '-search'} type="search" value={search} onChange={event => setSearch(event.target.value)} maxLength={80} placeholder="Template or channel" />
          </div>
          <div className="space-y-1"><Label htmlFor={id + '-zone'}>Display time</Label>
            <Select value={utc ? 'utc' : 'local'} onValueChange={value => setUtc(value === 'utc')}>
              <SelectTrigger id={id + '-zone'} className="w-full"><SelectValue /></SelectTrigger>
              <SelectContent><SelectItem value="local">Local time</SelectItem><SelectItem value="utc">UTC</SelectItem></SelectContent>
            </Select>
          </div>
          {view === 'upcoming' && <div className="space-y-1"><Label htmlFor={id + '-range'}>Date range</Label>
            <Select value={range} onValueChange={value => { if (value === 'week' || value === 'month' || value === 'all') setRange(value); }}>
              <SelectTrigger id={id + '-range'} className="w-full"><SelectValue /></SelectTrigger>
              <SelectContent><SelectItem value="week">Next 7 days</SelectItem><SelectItem value="month">Next 30 days</SelectItem><SelectItem value="all">All saved dates</SelectItem></SelectContent>
            </Select>
          </div>}
        </div>
        {views.map(key => <TabsContent value={key} key={key}>
          {view === key && (filtered.length ? <div className="space-y-4" aria-label={viewLabels[key] + ' schedules'}>
            {[...agenda].map(([date, entries]) => <section key={date} className="space-y-1.5">
              <h2 className="text-sm font-medium">{date}</h2>
              <ul className="divide-y rounded-md border">
            {entries.map(row => <li key={row.id} className="grid min-w-0 gap-2 p-3 sm:grid-cols-[minmax(0,1fr)_auto]">
              <div className="min-w-0">
                <p className="break-words font-medium">{row.title}</p>
                <p className="break-words text-sm text-muted-foreground">#{row.destination} · {repeat[row.recurrence]}{row.isThread ? ' · Thread' : ''}</p>
              </div>
              <div className="flex flex-wrap items-center gap-2 text-sm">
                <Button type="button" size="sm" variant="ghost" aria-label={'Review schedule: ' + row.title} onClick={() => onOpenStudio(row.id)}>Review schedule</Button>
                <Badge variant={row.status === 'failed' ? 'destructive' : 'secondary'}>{statusLabels[row.status]}</Badge>
                {row.status === 'scheduled' && row.group === 'attention' && <span className="text-muted-foreground">{row.at === null ? 'No valid date' : 'Past due'}</span>}
                {row.at !== null && <time dateTime={new Date(row.at).toISOString()} className="tabular-nums">{dates.format(new Date(row.at))}{utc ? ' UTC' : ''}</time>}
              </div>
            </li>)}
          </ul></section>)}</div> : <p role="status" className="rounded-md border p-4 text-sm text-muted-foreground">No matching schedules.</p>)}
        </TabsContent>)}
      </Tabs>}
    </> : <p className="rounded-md border p-4 text-sm text-muted-foreground">Load this server’s schedules to see what’s due, paused, or already finished.</p>}
  </section>;
}
