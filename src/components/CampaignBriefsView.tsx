import { useEffect, useId, useLayoutEffect, useRef, useState, type MouseEvent } from 'react';
import { CampaignHandoffDialog } from '@/components/CampaignHandoffDialog';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Checkbox } from '@/components/ui/checkbox';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Textarea } from '@/components/ui/textarea';
import {
  CAMPAIGN_CHECKS, CAMPAIGN_FORMATS, MAX_CAMPAIGN_BRIEFS, campaignBriefsKey, deleteArchivedCampaignBrief,
  duplicateCampaignBrief, parseCampaignBrief, queueCampaignBundle, readCampaignBriefs, readCampaignBundle, writeCampaignBrief,
  type CampaignBrief, type CampaignCheck, type CampaignFormat,
} from '@/lib/campaign-briefs';
import { agendaSections, formatCampaignDate, groupCampaignAgenda, localCampaignDay, type AgendaSection } from '@/lib/campaign-agenda';
import { buildCampaignCalendar, campaignDateExportables, moveCampaignMonth } from '@/lib/campaign-calendar';
import { copyHandoffAsDraft } from '@/lib/campaign-handoff';
import { readCreatorBundle } from '@/lib/creator-bundle-handoff';
import { buildDashboardPath } from '@/lib/routing';
import { CONTENT_BUNDLE_PLATFORM_LABELS, parseContentBundleDraft, type ContentBundleLink, type ContentBundlePlatform } from '../../shared/content-bundles';

type Props = {
  guildId: string;
  accountId?: string;
  isFixture?: boolean;
  onDirtyChange?: (guildId: string, dirty: boolean) => void;
};
type BriefAction = { type: 'open'; brief: CampaignBrief | 'new' } | { type: 'duplicate' | 'import'; source: CampaignBrief };
const checks = Object.entries(CAMPAIGN_CHECKS) as [CampaignCheck, string][];
const formats = Object.entries(CAMPAIGN_FORMATS) as [CampaignFormat, string][];
const platforms = Object.entries(CONTENT_BUNDLE_PLATFORM_LABELS) as [ContentBundlePlatform, string][];
const plannedLinks: Record<CampaignFormat, [string, string]> = {
  launch: ['Main release', 'Short preview'],
  series: ['Latest episode', 'Series playlist'],
  event: ['Event details', 'Recap or recording'],
  custom: ['', ''],
};
const monthFormatter = new Intl.DateTimeFormat(undefined, { month: 'long', year: 'numeric', timeZone: 'UTC' });
const emptyLink = (): ContentBundleLink => ({ id: crypto.randomUUID(), platform: 'other', label: '', url: '' });
const newBrief = (): CampaignBrief => {
  const links = [emptyLink(), emptyLink()];
  return {
    id: crypto.randomUUID(), revision: 1, format: 'custom', launchDate: '', notes: '', checks: [], archived: false,
    bundle: { title: '', description: '', links, primaryId: links[0].id },
  };
};

export function CampaignBriefsView(props: Props) {
  return <BriefsWorkspace key={campaignBriefsKey(props) ?? 'unavailable'} {...props} />;
}

function BriefsWorkspace(scope: Props) {
  const [briefs, setBriefs] = useState(() => readCampaignBriefs(scope));
  const [edit, setEdit] = useState(newBrief);
  const [showArchived, setShowArchived] = useState(false);
  const [filter, setFilter] = useState<AgendaSection | 'all'>('all');
  const [today, setToday] = useState(() => localCampaignDay(new Date()));
  const [showMonth, setShowMonth] = useState(false);
  const [month, setMonth] = useState(() => today.slice(0, 7));
  const [saved, setSaved] = useState<CampaignBrief | null>(null);
  const [status, setStatus] = useState('');
  const [error, setError] = useState('');
  const [preview, setPreview] = useState(false);
  const [handoff, setHandoff] = useState<'import' | CampaignBrief | null>(null);
  const [removing, setRemoving] = useState(false);
  const [switchTo, setSwitchTo] = useState<BriefAction | null>(null);
  const moveControlPrefix = useId();
  const pendingOrderFocus = useRef<string | null>(null);
  const [orderAnnouncement, setOrderAnnouncement] = useState('');
  const [formBaseline, setFormBaseline] = useState(() => JSON.stringify(edit));
  const dirty = JSON.stringify(edit) !== formBaseline;
  const bundleUrl = buildDashboardPath({ guildId: scope.guildId, tab: 'content-bundles' });
  const parsed = parseCampaignBrief(edit);
  const canStage = parsed && !!parseContentBundleDraft(parsed.bundle);
  const scopeKey = campaignBriefsKey(scope);
  const { guildId, onDirtyChange } = scope;

  useEffect(() => {
    onDirtyChange?.(guildId, dirty);
  }, [dirty, guildId, onDirtyChange]);

  useEffect(() => () => {
    onDirtyChange?.(guildId, false);
  }, [guildId, onDirtyChange]);

  useEffect(() => {
    if (!dirty) return;
    const warn = (event: BeforeUnloadEvent) => {
      event.preventDefault();
      event.returnValue = true;
    };
    window.addEventListener('beforeunload', warn);
    return () => window.removeEventListener('beforeunload', warn);
  }, [dirty]);

  useEffect(() => {
    const onStorage = (event: StorageEvent) => {
      if (event.key === scopeKey || event.key === null) {
        setBriefs(readCampaignBriefs(scope));
      }
    };
    window.addEventListener('storage', onStorage);
    return () => window.removeEventListener('storage', onStorage);
  }, [scopeKey, scope]);

  useEffect(() => {
    const refreshDay = () => setToday(localCampaignDay(new Date()));
    window.addEventListener('focus', refreshDay);
    document.addEventListener('visibilitychange', refreshDay);
    return () => {
      window.removeEventListener('focus', refreshDay);
      document.removeEventListener('visibilitychange', refreshDay);
    };
  }, []);

  function open(brief: CampaignBrief | 'new') {
    const next = brief === 'new' ? newBrief() : brief;
    setEdit(next);
    setSaved(brief === 'new' ? null : brief);
    setFormBaseline(JSON.stringify(next));
    setOrderAnnouncement('');
    setSwitchTo(null);
    setError('');
    setStatus('');
  }

  function applyAction(action: BriefAction) {
    if (action.type === 'open') { open(action.brief); return; }
    setSwitchTo(null);
    const latest = readCampaignBriefs(scope);
    const source = action.type === 'import' ? action.source : latest?.find(brief => brief.id === action.source.id);
    if (!latest || !source || source.revision !== action.source.revision) {
      setError(action.type === 'import' ? 'Could not access saved briefs in this browser.' : 'Could not copy this brief. Reopen the saved brief and try again.');
      setBriefs(latest);
      return;
    }
    if (latest.length >= MAX_CAMPAIGN_BRIEFS) {
      setError('This server already has 12 briefs. Delete an archived brief to make room.');
      setBriefs(latest);
      return;
    }
    const copy = action.type === 'import' ? copyHandoffAsDraft(source) : duplicateCampaignBrief(source);
    setEdit(copy);
    setSaved(null);
    setFormBaseline('');
    setOrderAnnouncement('');
    setShowArchived(false);
    setError('');
    setStatus(action.type === 'import' ? 'Imported as a new draft. Save it when ready.' : 'Copy created. Save it as a new brief when ready.');
  }

  function openExport() {
    if (!saved || dirty) return;
    const latest = readCampaignBriefs(scope)?.find(brief => brief.id === saved.id);
    if (!latest || latest.revision !== saved.revision) {
      setError('This brief changed in another tab. Reopen it before exporting.');
      setBriefs(readCampaignBriefs(scope));
      return;
    }
    setHandoff(latest);
  }

  function requestAction(action: BriefAction) {
    if (dirty) setSwitchTo(action);
    else applyAction(action);
  }

  function requestOpen(brief: CampaignBrief | 'new') {
    requestAction({ type: 'open', brief });
  }

  function write(brief: CampaignBrief, confirmation: string) {
    setStatus('');
    const result = writeCampaignBrief(scope, brief, saved?.revision ?? null);
    if (result.status !== 'saved') {
      setError(result.status === 'invalid' ? 'Add a title and check that any entered HTTPS links match their platforms.'
        : result.status === 'conflict' ? 'This brief changed in another tab. Reopen it to see the latest saved version.'
        : result.status === 'full' ? 'This server already has 12 briefs on this browser, including archived briefs.'
        : 'Browser storage is unavailable. Your changes are still in this form.');
      if (result.status === 'conflict') setBriefs(readCampaignBriefs(scope));
      return;
    }
    setBriefs(result.briefs);
    open(result.brief);
    setShowArchived(result.brief.archived);
    setFilter('all');
    setStatus(confirmation);
  }

  function stage(event: MouseEvent<HTMLAnchorElement>) {
    if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
    if (!saved || readCampaignBundle(scope) || readCreatorBundle(scope.guildId, !!scope.isFixture)) {
      event.preventDefault();
      setError('A draft is already waiting in Content Bundles. Use or dismiss it there, then try again.');
      return;
    }
    const latest = readCampaignBriefs(scope)?.find(brief => brief.id === saved.id);
    if (latest?.revision !== saved.revision || latest.archived || !queueCampaignBundle(scope, latest.bundle)) {
      event.preventDefault();
      setError('Could not prepare the draft. Reopen the saved brief and try again.');
    }
  }

  useLayoutEffect(() => {
    if (pendingOrderFocus.current) {
      document.getElementById(pendingOrderFocus.current)?.focus();
      pendingOrderFocus.current = null;
    }
  }, [edit.bundle.links]);

  function moveContent(id: string, direction: -1 | 1) {
    if (edit.archived) return;
    const oldIndex = edit.bundle.links.findIndex(link => link.id === id);
    const nextIndex = oldIndex + direction;
    if (oldIndex < 0 || nextIndex < 0 || nextIndex >= edit.bundle.links.length) return;
    const reordered = [...edit.bundle.links];
    const [item] = reordered.splice(oldIndex, 1);
    reordered.splice(nextIndex, 0, item);
    const atLimit = direction < 0 ? nextIndex === 0 : nextIndex === reordered.length - 1;
    const nextControl = (atLimit ? -direction : direction) < 0 ? 'up' : 'down';
    pendingOrderFocus.current = moveControlPrefix + id + '-' + nextControl;
    setOrderAnnouncement((item.label.trim() || 'Content') + ' moved to position ' + (nextIndex + 1) + ' of ' + reordered.length + '.');
    setEdit({ ...edit, bundle: { ...edit.bundle, links: reordered } });
  }

  function patchLink(id: string, next: Partial<ContentBundleLink>) {
    setEdit(current => ({ ...current, bundle: {
      ...current.bundle,
      links: current.bundle.links.map(link => link.id === id ? { ...link, ...next } : link),
    } }));
  }

  function changeFormat(format: CampaignFormat) {
    const names = plannedLinks[format];
    setEdit(current => ({ ...current, format, bundle: {
      ...current.bundle, links: current.bundle.links.map((link, index) => ({ ...link, label: link.label || names[index] || '' })),
    } }));
  }

  const agendaHeading = useId();
  const sections = Object.keys(agendaSections) as AgendaSection[];
  const agenda = groupCampaignAgenda(briefs ?? [], today);
  const archived = briefs?.filter(brief => brief.archived) ?? [];
  const monthEntries = showMonth && !showArchived ? campaignDateExportables(briefs ?? []).filter(brief => brief.launchDate.startsWith(month + '-')) : [];
  const entriesByDay = new Map<string, CampaignBrief[]>();
  for (const brief of monthEntries) entriesByDay.set(brief.launchDate, [...(entriesByDay.get(brief.launchDate) ?? []), brief]);
  const monthLabel = monthFormatter.format(new Date(month + '-01T00:00:00Z'));
  const visibleSections = sections.filter(key => (filter === 'all' || filter === key) && agenda[key].length);
  const renderBrief = (brief: CampaignBrief) => <li key={brief.id}>
    <Button type="button" variant={brief.id === edit.id ? 'secondary' : 'ghost'} aria-pressed={brief.id === edit.id}
      className="h-auto min-h-10 w-full flex-col items-start gap-1 whitespace-normal text-left" onClick={() => requestOpen(brief)}>
      <span className="break-all">{brief.bundle.title}</span>
      <span className="text-xs text-muted-foreground">{CAMPAIGN_FORMATS[brief.format]}
        {brief.launchDate && <> · <time dateTime={brief.launchDate}>{formatCampaignDate(brief.launchDate)}</time></>}
      </span>
    </Button>
  </li>;

  return <section className="space-y-5" aria-labelledby="campaign-briefs-title">
    <header className="flex flex-wrap items-start justify-between gap-3">
      <div className="space-y-1">
        <h1 id="campaign-briefs-title" className="text-2xl font-semibold tracking-tight">Campaign Briefs</h1>
        <p className="text-sm text-muted-foreground">Plan releases, then review each Discord delivery in Content Bundles. Briefs stay in this browser.</p>
      </div>
      <div className="flex flex-wrap gap-2">
        <Button type="button" variant="outline" onClick={() => setHandoff('import')} disabled={!briefs || briefs.length >= MAX_CAMPAIGN_BRIEFS}>Import brief</Button>
        <Button type="button" variant="outline" onClick={() => requestOpen('new')} disabled={!briefs || briefs.length >= MAX_CAMPAIGN_BRIEFS}>New brief</Button>
      </div>
    </header>
    {!briefs ? <p role="alert" className="rounded-lg border bg-card p-4 text-sm">
      {scope.accountId ? 'Could not read campaign briefs from this browser.' : 'Sign in to save briefs for this server.'}
    </p> : null}
    {error ? <p role="alert" className="text-sm text-destructive">{error} {error.startsWith('A draft') && <a href={bundleUrl} className="underline">Open Content Bundles</a>}</p> : null}
    {status ? <p role="status" className="text-sm text-muted-foreground">{status}</p> : null}
    {briefs && <div className="grid items-start gap-4 lg:grid-cols-[minmax(12rem,1fr)_minmax(24rem,2fr)]">
      <Card>
        <CardHeader>
          <CardTitle>Saved briefs</CardTitle>
          <div role="group" aria-label="Brief status" className="flex flex-wrap gap-2">
            <Button size="sm" variant={!showArchived ? 'secondary' : 'ghost'} aria-pressed={!showArchived} onClick={() => setShowArchived(false)}>Active</Button>
            <Button size="sm" variant={showArchived ? 'secondary' : 'ghost'} aria-pressed={showArchived} onClick={() => setShowArchived(true)}>Archived</Button>
          </div>
        </CardHeader>
        <CardContent className="space-y-3">
          {!showArchived && <div role="group" aria-label="Brief view" className="flex flex-wrap gap-1">
            <Button type="button" size="sm" variant={showMonth ? 'ghost' : 'secondary'} aria-pressed={!showMonth}
              onClick={() => setShowMonth(false)}>Agenda</Button>
            <Button type="button" size="sm" variant={showMonth ? 'secondary' : 'ghost'} aria-pressed={showMonth}
              onClick={() => setShowMonth(true)}>Month</Button>
          </div>}
          {!showArchived && !showMonth && <div role="group" aria-label="Target date filter" className="flex flex-wrap gap-1">
            <Button type="button" size="sm" variant={filter === 'all' ? 'secondary' : 'ghost'} aria-pressed={filter === 'all'}
              onClick={() => setFilter('all')}>All dates</Button>
            {sections.map(key => <Button key={key} type="button" size="sm" variant={filter === key ? 'secondary' : 'ghost'}
              aria-pressed={filter === key} onClick={() => setFilter(key)}>{agendaSections[key]}</Button>)}
          </div>}
          {showArchived ? (
            archived.length ? <ul className="space-y-1">{archived.map(renderBrief)}</ul> : <p className="text-sm text-muted-foreground">No archived briefs.</p>
          ) : showMonth ? (
            <section aria-labelledby={agendaHeading + '-month'} className="space-y-3">
              <h2 id={agendaHeading + '-month'} className="text-sm font-medium" aria-live="polite">{monthLabel}</h2>
              <div role="group" aria-label="Browse months" className="flex flex-wrap gap-1">
                <Button type="button" size="sm" variant="outline" aria-label="Previous month"
                  disabled={month <= '2000-01'} onClick={() => setMonth(moveCampaignMonth(month, -1))}>Previous</Button>
                <Button type="button" size="sm" variant="outline"
                  disabled={month === today.slice(0, 7)} onClick={() => setMonth(today.slice(0, 7))}>This month</Button>
                <Button type="button" size="sm" variant="outline" aria-label="Next month"
                  disabled={month >= '2099-12'} onClick={() => setMonth(moveCampaignMonth(month, 1))}>Next</Button>
              </div>
              {entriesByDay.size > 0 ? [...entriesByDay.entries()].map(([day, entries]) =>
                <div key={day} className="space-y-1 border-t pt-2">
                  <h3 className="px-2 text-xs font-medium text-muted-foreground"><time dateTime={day}>{formatCampaignDate(day)}</time></h3>
                  <ul className="space-y-1">{entries.map(renderBrief)}</ul>
                </div>) : <p className="text-sm text-muted-foreground">No active briefs have a target date this month.</p>}
              {monthEntries.length > 0 && <Button type="button" variant="outline" size="sm" asChild>
                <a download={'intendant-campaigns-' + month + '.ics'}
                  href={'data:text/calendar;charset=utf-8,' + encodeURIComponent(buildCampaignCalendar(monthEntries, new Date()))}>
                  Download month (.ics)
                </a>
              </Button>}
            </section>
          ) : (
            visibleSections.length ? visibleSections.map(key => <section key={key} aria-labelledby={agendaHeading + key} className="space-y-1">
              <h2 id={agendaHeading + key} className="flex justify-between gap-2 px-2 text-xs font-medium text-muted-foreground">
                {agendaSections[key]} <span className="tabular-nums">{agenda[key].length}</span>
              </h2>
              <ul className="space-y-1">{agenda[key].map(renderBrief)}</ul>
            </section>) : <p role="status" className="text-sm text-muted-foreground">{filter === 'all' ? 'No active briefs.' : 'No briefs in this date group.'}</p>
          )}
          {briefs.length >= MAX_CAMPAIGN_BRIEFS && <p className="text-xs text-muted-foreground">12 briefs saved. Delete an archived brief to make room.</p>}
        </CardContent>
      </Card>
      <Card>
        <CardHeader><CardTitle>{saved?.archived ? 'Archived brief' : saved ? 'Edit brief' : 'New campaign brief'}</CardTitle></CardHeader>
        <CardContent className="space-y-4">
          <form className="space-y-4" onSubmit={event => { event.preventDefault(); if (!edit.archived) write(edit, 'Brief saved in this browser.'); }}>
            <fieldset disabled={edit.archived} className="space-y-4">
              <div className="grid gap-3 sm:grid-cols-2">
                <div className="space-y-1.5"><Label htmlFor="campaign-format">Starting layout</Label>
                  <Select value={edit.format} onValueChange={changeFormat} disabled={edit.archived}>
                    <SelectTrigger id="campaign-format"><SelectValue /></SelectTrigger>
                    <SelectContent>{formats.map(([value, label]) => <SelectItem key={value} value={value}>{label}</SelectItem>)}</SelectContent>
                  </Select></div>
                <div className="space-y-1.5"><Label htmlFor="campaign-date">Target date (optional)</Label>
                  <Input id="campaign-date" type="date" min="2000-01-01" max="2099-12-31" value={edit.launchDate}
                    onChange={event => setEdit({ ...edit, launchDate: event.target.value })} /></div>
              </div>
              <div className="space-y-1.5"><Label htmlFor="campaign-title">Campaign title</Label>
                <Input id="campaign-title" value={edit.bundle.title} maxLength={100} required
                  onChange={event => setEdit({ ...edit, bundle: { ...edit.bundle, title: event.target.value } })} /></div>
              <div className="space-y-1.5"><Label htmlFor="campaign-description">Message copy</Label>
                <Textarea id="campaign-description" value={edit.bundle.description} maxLength={700}
                  onChange={event => setEdit({ ...edit, bundle: { ...edit.bundle, description: event.target.value } })} /></div>
              <p className="text-xs text-muted-foreground text-pretty">Arrange links with Move up or Move down. Moving a link doesn’t change which one is primary.</p>
              <span aria-live="polite" aria-atomic="true" className="sr-only">{orderAnnouncement}</span>
              {edit.bundle.links.map((link, index) => <fieldset key={link.id} className="min-w-0 space-y-2 rounded-lg border p-3">
                <legend className="px-1 text-sm font-medium">Content {index + 1}{edit.bundle.primaryId === link.id ? ' (primary)' : ''}</legend>
                <div className="grid gap-3 sm:grid-cols-2">
                  <div className="space-y-1.5"><Label htmlFor={link.id + '-platform'}>Platform</Label>
                    <Select value={link.platform} onValueChange={(platform: ContentBundlePlatform) => patchLink(link.id, { platform })} disabled={edit.archived}>
                      <SelectTrigger id={link.id + '-platform'}><SelectValue /></SelectTrigger>
                      <SelectContent>{platforms.map(([value, label]) => <SelectItem key={value} value={value}>{label}</SelectItem>)}</SelectContent>
                    </Select></div>
                  <div className="space-y-1.5"><Label htmlFor={link.id + '-label'}>Link label</Label>
                    <Input id={link.id + '-label'} maxLength={42} value={link.label} onChange={event => patchLink(link.id, { label: event.target.value })} /></div>
                </div>
                <div className="space-y-1.5"><Label htmlFor={link.id + '-url'}>Content URL</Label>
                  <Input id={link.id + '-url'} type="url" maxLength={500} placeholder="https://" value={link.url} onChange={event => patchLink(link.id, { url: event.target.value })} /></div>
                <div className="flex flex-wrap gap-2">
                  <Button id={moveControlPrefix + link.id + '-up'} aria-label={'Move up: content ' + (index + 1)} type="button" size="sm" variant="outline"
                    disabled={edit.archived || index === 0} onClick={() => moveContent(link.id, -1)}>Move up</Button>
                  <Button id={moveControlPrefix + link.id + '-down'} aria-label={'Move down: content ' + (index + 1)} type="button" size="sm" variant="outline"
                    disabled={edit.archived || index === edit.bundle.links.length - 1} onClick={() => moveContent(link.id, 1)}>Move down</Button>
                  {edit.bundle.primaryId !== link.id && <Button type="button" size="sm" variant="outline"
                    onClick={() => setEdit({ ...edit, bundle: { ...edit.bundle, primaryId: link.id } })}>Make primary</Button>}
                  {edit.bundle.links.length > 2 && <Button type="button" size="sm" variant="ghost" onClick={() => {
                    const links = edit.bundle.links.filter(item => item.id !== link.id);
                    setEdit({ ...edit, bundle: { ...edit.bundle, links, primaryId: edit.bundle.primaryId === link.id ? links[0].id : edit.bundle.primaryId } });
                  }}>Remove link</Button>}
                </div>
              </fieldset>)}
              {edit.bundle.links.length < 6 && <Button type="button" variant="outline" onClick={() =>
                setEdit({ ...edit, bundle: { ...edit.bundle, links: [...edit.bundle.links, emptyLink()] } })}>Add content link</Button>}
              <div className="space-y-1.5"><Label htmlFor="campaign-notes">Private planning notes</Label>
                <Textarea id="campaign-notes" value={edit.notes} maxLength={600} onChange={event => setEdit({ ...edit, notes: event.target.value })} /></div>
              <fieldset className="space-y-2">
                <legend className="mb-2 text-sm font-medium">Review checklist</legend>
                {checks.map(([key, label]) => <div key={key} className="flex items-center gap-2">
                  <Checkbox id={'campaign-check-' + key} disabled={edit.archived} checked={edit.checks.includes(key)}
                    onCheckedChange={checked => setEdit({ ...edit, checks: checked === true ? [...edit.checks, key] : edit.checks.filter(item => item !== key) })} />
                  <Label htmlFor={'campaign-check-' + key}>{label}</Label>
                </div>)}
              </fieldset>
            </fieldset>
            <div className="flex flex-wrap items-center gap-2">
              {!edit.archived && <Button type="submit" disabled={!dirty}>Save brief</Button>}
              <Button type="button" variant="outline" disabled={!parsed} onClick={() => setPreview(true)}>Review draft</Button>
              {saved && !dirty && <Button type="button" variant="ghost" onClick={() => write({ ...saved, archived: !saved.archived },
                saved.archived ? 'Brief restored.' : 'Brief archived. Saved bundles and sent messages are unchanged.')}>{saved.archived ? 'Restore brief' : 'Archive brief'}</Button>}
              {saved && <Button type="button" variant="outline" disabled={briefs.length >= MAX_CAMPAIGN_BRIEFS}
                onClick={() => requestAction({ type: 'duplicate', source: saved })}>Duplicate brief</Button>}
              {saved && !dirty && <Button type="button" variant="outline" onClick={openExport}>Export brief</Button>}
              {saved?.archived && <Button type="button" variant="ghost" onClick={() => setRemoving(true)}>Delete archived brief</Button>}
            </div>
          </form>
        </CardContent>
      </Card>
    </div>}
    {handoff === 'import' ? <CampaignHandoffDialog mode="import" onClose={() => setHandoff(null)} onImport={source => {
      setHandoff(null);
      requestAction({ type: 'import', source });
    }} /> : handoff ? <CampaignHandoffDialog mode="export" brief={handoff} onClose={() => setHandoff(null)} /> : null}
    <Dialog open={preview} onOpenChange={setPreview}>
      <DialogContent className="max-h-[calc(100dvh-2rem)] overflow-y-auto">
        <DialogHeader className="pr-8"><DialogTitle>Review campaign draft</DialogTitle>
          <DialogDescription>Only the title, message copy and content links go to Content Bundles.</DialogDescription>
        </DialogHeader>
        {parsed && <div className="min-w-0 space-y-2">
          <p className="break-words font-semibold">{parsed.bundle.title}</p>
          {parsed.bundle.description && <p className="whitespace-pre-wrap break-words text-sm">{parsed.bundle.description}</p>}
          <ol className="space-y-1 text-sm">
            {parsed.bundle.links.map(link => <li key={link.id} className="break-words">{link.url ? <a href={link.url} target="_blank" rel="noreferrer" className="underline">{link.label || 'Unlabeled link'}</a> : (link.label || 'Unfilled content slot')}
                {' · ' + CONTENT_BUNDLE_PLATFORM_LABELS[link.platform] + (link.id === parsed.bundle.primaryId ? ' (primary)' : '')}</li>)}
          </ol>
          {!canStage && <p className="text-sm text-muted-foreground">Add a label and URL to each slot. Content Bundles needs two to six distinct links.</p>}
          {error ? <p role="alert" className="text-sm text-destructive">{error} {error.startsWith('A draft') && <a href={bundleUrl} className="underline">Open Content Bundles</a>}</p> : null}
        </div>}
        <DialogFooter>
          <Button type="button" variant="outline" onClick={() => setPreview(false)}>Back to brief</Button>
          {saved && !dirty && !saved.archived && canStage && <Button asChild><a href={bundleUrl} onClick={stage}>Prepare Content Bundle</a></Button>}
        </DialogFooter>
      </DialogContent>
    </Dialog>
    <Dialog open={removing} onOpenChange={setRemoving}>
      <DialogContent>
        <DialogHeader><DialogTitle>Delete this archived brief?</DialogTitle>
          <DialogDescription>This only deletes the brief from this browser. Bundles and Discord messages stay unchanged.</DialogDescription></DialogHeader>
        <DialogFooter>
          <Button type="button" variant="outline" onClick={() => setRemoving(false)}>Cancel</Button>
          <Button type="button" variant="destructive" onClick={() => {
            if (!saved?.archived) return;
            const next = deleteArchivedCampaignBrief(scope, saved.id, saved.revision);
            setRemoving(false);
            if (!next) { setError('Could not delete this brief. Reopen the saved brief and try again.'); return; }
            setBriefs(next);
            open('new');
            setStatus('Archived brief deleted.');
          }}>Delete brief</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
    <Dialog open={!!switchTo} onOpenChange={open => { if (!open) setSwitchTo(null); }}>
      <DialogContent>
        <DialogHeader><DialogTitle>Discard unsaved brief edits?</DialogTitle><DialogDescription>Your last saved brief stays unchanged.</DialogDescription></DialogHeader>
        <DialogFooter>
          <Button type="button" variant="outline" onClick={() => setSwitchTo(null)}>Keep editing</Button>
          <Button type="button" variant="destructive" onClick={() => { if (switchTo) applyAction(switchTo); }}>Discard edits</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  </section>;
}
