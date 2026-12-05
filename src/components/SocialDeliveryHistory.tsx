import { useEffect, useEffectEvent, useRef, useState } from 'react';
import { IconChevronLeft, IconChevronRight, IconPencil, IconRefresh, IconTrash } from '@tabler/icons-react';
import type { SocialAlertDeliveryRecord, SocialDeliveryPage, SocialDeliveryRemoveResult, SocialProviderId } from '../../shared/types';
import { SocialDeliveryEditor, type LoadSocialDeliveryMessage, type SaveSocialDeliveryMessage } from '@/components/SocialDeliveryEditor';
import { StatusBadge, type StatusTone } from '@/components/StatusBadge';
import { AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle } from '@/components/ui/alert-dialog';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Checkbox } from '@/components/ui/checkbox';
import { Skeleton } from '@/components/ui/skeleton';
import { formatLocalTime } from '@/lib/audit-format';

const PAGE_SIZE = 5;
const MAX_SELECTED = 25;
type LoadPage = (page: number, provider?: SocialProviderId, includeRemoved?: boolean) => Promise<SocialDeliveryPage>;

function statusTone(row: SocialAlertDeliveryRecord): StatusTone {
  if (row.messageRemoved) return 'unknown';
  if (row.status === 'sent' || row.status === 'edited') return 'success';
  if (row.status === 'failed' || row.status === 'blocked_permissions') return 'danger';
  return 'warning';
}

function canRemove(row: SocialAlertDeliveryRecord) {
  return !row.messageRemoved && Boolean(row.discordMessageId) && (row.status === 'sent' || row.status === 'edited');
}

export function SocialDeliveryHistory({ guildName, latest, provider, onLoadPage, onRemove, onRemoveOne, onLoadMessage, onSaveMessage, onRefreshMessage }: {
  guildName: string;
  latest: SocialAlertDeliveryRecord[];
  provider?: SocialProviderId;
  onLoadPage?: LoadPage;
  onRemove?: (ids: string[]) => Promise<SocialDeliveryRemoveResult>;
  onRemoveOne?: (id: string) => Promise<void>;
  onLoadMessage?: LoadSocialDeliveryMessage;
  onSaveMessage?: SaveSocialDeliveryMessage;
  onRefreshMessage?: (id: string) => Promise<void>;
}) {
  const [nav, setNav] = useState<{ provider?: SocialProviderId; page: number }>({ provider, page: 1 });
  const page = nav.provider === provider ? nav.page : 1;
  const [includeRemoved, setIncludeRemoved] = useState(false);
  const [reload, setReload] = useState(0);
  const query = [provider ?? 'all', page, includeRemoved, reload].join(':');
  const [result, setResult] = useState<{ query: string; snapshot: typeof latest; page?: SocialDeliveryPage; error?: string }>();
  const [selection, setSelection] = useState<Map<string, string>>(new Map());
  const [confirm, setConfirm] = useState<Map<string, string> | null>(null);
  const [removing, setRemoving] = useState(false);
  const [refreshing, setRefreshing] = useState<string | null>(null);
  const [notice, setNotice] = useState('');
  const [failure, setFailure] = useState('');
  const [dialogError, setDialogError] = useState('');
  const [editing, setEditing] = useState<SocialAlertDeliveryRecord | null>(null);
  const editingTrigger = useRef<HTMLButtonElement>(null);
  const historyHeading = useRef<HTMLHeadingElement>(null);

  const requestPage = useEffectEvent((pageNumber: number, filter?: SocialProviderId, removed?: boolean) =>
    onLoadPage?.(pageNumber, filter, removed));
  const usesServerPages = Boolean(onLoadPage);
  useEffect(() => {
    if (!usesServerPages) return;
    let live = true;
    void requestPage(page, provider, includeRemoved)?.then((data) => {
      if (live) setResult({ query, snapshot: latest, page: data });
    }).catch((error: unknown) => {
      if (live) setResult({ query, snapshot: latest, error: error instanceof Error ? error.message : 'Could not load delivery history.' });
    });
    return () => { live = false; };
  }, [usesServerPages, page, provider, includeRemoved, query, latest]);

  const localRows = usesServerPages ? [] : latest.filter((row) => (!provider || row.provider === provider) && (includeRemoved || !row.messageRemoved));
  const current = result?.query === query && result.snapshot === latest ? result : undefined;
  const localPage = Math.min(page, Math.max(1, Math.ceil(localRows.length / PAGE_SIZE)));
  const data = usesServerPages ? current?.page : {
    deliveries: localRows.slice((localPage - 1) * PAGE_SIZE, localPage * PAGE_SIZE), page: localPage, total: localRows.length, pageSize: PAGE_SIZE,
  };
  const busy = usesServerPages && !current;
  const rows = data?.deliveries ?? [];
  const pages = Math.max(1, Math.ceil((data?.total ?? 0) / PAGE_SIZE));
  const activePage = data?.page ?? page;
  const eligible = rows.filter(canRemove);
  const hasBulk = Boolean(onRemove);
  const allPageSelected = eligible.length > 0 && eligible.every((row) => selection.has(row.id));
  const somePageSelected = eligible.some((row) => selection.has(row.id));

  const setSelected = (items: SocialAlertDeliveryRecord[], checked: boolean) => {
    setSelection((old) => {
      const next = new Map(old);
      for (const item of items) {
        if (!checked) next.delete(item.id);
        else if (next.size < MAX_SELECTED) next.set(item.id, item.eventTitle);
      }
      return next;
    });
  };

  async function refreshMessage(id: string) {
    if (!onRefreshMessage || refreshing || removing || editing) return;
    setRefreshing(id);
    setNotice('');
    setFailure('');
    try {
      await onRefreshMessage(id);
      setNotice('Discord message refreshed in place.');
      setReload((n) => n + 1);
    } catch (error) {
      setFailure(error instanceof Error ? error.message : 'Could not refresh the Discord message.');
    } finally {
      setRefreshing(null);
    }
  }

  async function removeConfirmed() {
    if (!confirm || removing || (!onRemove && !onRemoveOne)) return;
    const ids = [...confirm.keys()];
    setRemoving(true);
    setDialogError('');
    setFailure('');
    setNotice('');
    try {
      const outcome = onRemove ? await onRemove(ids) : await onRemoveOne!(ids[0]).then(() => ({ removedIds: ids, failed: [] }));
      const count = outcome.removedIds.length;
      setSelection((old) => new Map([...old].filter(([id]) => !outcome.removedIds.includes(id))));
      setNotice(count ? count === 1 ? 'Discord message removed.' : count + ' Discord messages removed.' : '');
      if (outcome.failed.length) {
        const details = outcome.failed.slice(0, 3).map(({ id, message }) => (confirm.get(id) ?? 'Message') + ': ' + message);
        const remaining = outcome.failed.length - details.length;
        setFailure(outcome.failed.length + ' could not be removed. ' + details.join(' · ') + (remaining > 0 ? ' +' + remaining + ' more.' : ''));
      }
      if (activePage !== page) setNav({ provider, page: activePage });
      setReload((n) => n + 1);
      setConfirm(null);
    } catch (error) {
      setDialogError(error instanceof Error ? error.message : 'Could not remove the selected messages.');
    } finally {
      setRemoving(false);
    }
  }

  return (
    <Card>
      <CardHeader>
        <CardTitle className="text-lg"><h2 ref={historyHeading} tabIndex={-1}>Alert delivery history</h2></CardTitle>
        <CardDescription>Review Discord posts and tests for {guildName}.</CardDescription>
      </CardHeader>
      <CardContent className="space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-2">
          <label className="inline-flex items-center gap-2 text-sm select-none">
            <Checkbox checked={includeRemoved} disabled={removing || Boolean(refreshing)} onCheckedChange={(checked) => {
              setIncludeRemoved(checked === true);
              setNav({ provider, page: 1 });
            }} />
            Include removed messages
          </label>
          {hasBulk && selection.size > 0 ? (
            <div className="flex flex-wrap items-center gap-2">
              <span className="whitespace-nowrap text-xs tabular-nums text-muted-foreground" role="status">{selection.size} selected</span>
              <Button size="sm" variant="ghost" disabled={removing || Boolean(refreshing)} onClick={() => setSelection(new Map())}>Clear selection</Button>
              <Button size="sm" variant="destructive" disabled={removing || Boolean(refreshing)}
                onClick={() => { setDialogError(''); setConfirm(new Map(selection)); }}>Remove selected</Button>
            </div>
          ) : null}
        </div>
        {selection.size >= MAX_SELECTED ? <p className="text-xs text-muted-foreground">Remove up to {MAX_SELECTED} messages at a time.</p> : null}
        {notice ? <p className="text-sm" role="status">{notice}</p> : null}
        {failure ? <p className="break-words text-sm text-destructive" role="alert">{failure}</p> : null}
        {busy ? <div className="space-y-2 rounded-md border border-border p-3" role="status">
          <span className="sr-only">Loading delivery history</span>
          {Array.from({ length: PAGE_SIZE }, (_, i) => <Skeleton className="h-10 w-full" key={i} />)}
        </div> : current?.error ? (
          <div className="space-y-2 rounded-md border border-border p-3">
            <p className="text-sm text-destructive" role="alert">{current.error}</p>
            <Button size="sm" variant="outline" onClick={() => setReload((n) => n + 1)}>Retry history</Button>
          </div>
        ) : rows.length === 0 ? (
          <p className="rounded-md border border-border p-3 text-sm text-muted-foreground">No deliveries to show for this filter.</p>
        ) : (
          <div className="overflow-hidden rounded-md border border-border">
            {hasBulk && eligible.length > 0 ? (
              <label className="flex items-center gap-2 border-b border-border bg-muted/25 px-3 py-2 text-xs text-muted-foreground select-none">
                <Checkbox checked={allPageSelected ? true : somePageSelected ? 'indeterminate' : false}
                  disabled={removing || (!somePageSelected && selection.size >= MAX_SELECTED)}
                  onCheckedChange={(checked) => setSelected(eligible, checked === true)} />
                Select removable messages on this page
              </label>
            ) : null}
            <ul className="divide-y divide-border">
              {rows.map((row) => (
                <li key={row.id} className="flex min-w-0 items-start gap-2 px-3 py-2.5 sm:items-center sm:gap-3">
                  {hasBulk ? <div className="flex w-4 shrink-0 justify-center pt-1 sm:pt-0">
                    {canRemove(row) ? <Checkbox aria-label={'Select ' + row.eventTitle}
                      checked={selection.has(row.id)} disabled={removing || (selection.size >= MAX_SELECTED && !selection.has(row.id))}
                      onCheckedChange={(checked) => setSelected([row], checked === true)} /> : null}
                  </div> : null}
                  <div className="min-w-0 flex-1">
                    <p className="break-words text-sm font-medium">{row.eventTitle}</p>
                    <p className="break-words text-xs text-muted-foreground">{row.ruleName} · {row.provider}{row.isTest ? ' · Test' : ''}</p>
                    <time className="text-xs tabular-nums text-muted-foreground sm:hidden" dateTime={row.createdAt}>{formatLocalTime(row.createdAt)}</time>
                    {row.errorMessage ? <p className="break-words text-xs text-muted-foreground">{row.errorMessage}</p> : null}
                  </div>
                  <div className="flex shrink-0 flex-col items-end gap-1">
                    <StatusBadge className="px-1.5 text-xs" tone={statusTone(row)} label={row.messageRemoved ? 'Removed' : row.status.replaceAll('_', ' ')} />
                    <time className="hidden text-xs tabular-nums text-muted-foreground sm:block" dateTime={row.createdAt}>{formatLocalTime(row.createdAt)}</time>
                  </div>
                  {canRemove(row) && (row.canEdit && (onLoadMessage && onSaveMessage || onRefreshMessage) || hasBulk || onRemoveOne) ? (
                    <div className="flex shrink-0 gap-0.5">
                      {onLoadMessage && onSaveMessage && row.canEdit ? (
                        <Button type="button" size="icon-sm" variant="ghost" disabled={removing || Boolean(refreshing)}
                          aria-label={'Edit Discord message: ' + row.eventTitle} title="Edit sent message"
                          onClick={(event) => { editingTrigger.current = event.currentTarget; setEditing(row); }}>
                          <IconPencil aria-hidden="true" />
                        </Button>
                      ) : null}
                      {onRefreshMessage && row.canEdit ? (
                        <Button type="button" size="icon-sm" variant="ghost" disabled={removing || Boolean(refreshing)}
                          aria-label={'Refresh Discord message: ' + row.eventTitle} title="Refresh sent message"
                          aria-busy={refreshing === row.id} onClick={() => { void refreshMessage(row.id); }}>
                          <IconRefresh aria-hidden="true" className={refreshing === row.id ? 'animate-spin' : undefined} />
                        </Button>
                      ) : null}
                      {hasBulk || onRemoveOne ? (
                        <Button type="button" size="icon-sm" variant="ghost" disabled={removing}
                          aria-label={'Remove Discord message: ' + row.eventTitle} title="Remove sent message"
                          onClick={() => { setDialogError(''); setConfirm(new Map([[row.id, row.eventTitle]])); }}>
                          <IconTrash aria-hidden="true" />
                        </Button>
                      ) : null}
                    </div>
                  ) : null}
                </li>
              ))}
            </ul>
          </div>
        )}
        {data && data.total > 0 ? (
          <nav aria-label="Alert delivery history pagination" className="flex flex-wrap items-center justify-between gap-2">
            <p className="text-xs tabular-nums text-muted-foreground" aria-live="polite">Page {activePage} of {pages} · {data.total} {data.total === 1 ? 'delivery' : 'deliveries'}</p>
            <div className="flex items-center gap-2">
              <Button size="sm" variant="outline" disabled={activePage <= 1 || removing} onClick={() => setNav({ provider, page: activePage - 1 })}>
                <IconChevronLeft aria-hidden="true" /> Previous
              </Button>
              <Button size="sm" variant="outline" disabled={activePage >= pages || removing} onClick={() => setNav({ provider, page: activePage + 1 })}>
                Next <IconChevronRight aria-hidden="true" />
              </Button>
            </div>
          </nav>
        ) : null}
      </CardContent>
      {editing && onLoadMessage && onSaveMessage ? (
        <SocialDeliveryEditor key={editing.id} deliveryId={editing.id} eventTitle={editing.eventTitle}
          onLoad={onLoadMessage} onSave={onSaveMessage} onClose={() => setEditing(null)}
          onSaved={() => {
            setEditing(null);
            setNotice('Discord message updated in place.');
            setFailure('');
            if (activePage !== page) setNav({ provider, page: activePage });
            setReload((n) => n + 1);
          }}
          onRestoreFocus={() => {
            const trigger = editingTrigger.current;
            if (trigger?.isConnected) trigger.focus();
            else historyHeading.current?.focus();
          }}
        />
      ) : null}
      <AlertDialog open={Boolean(confirm)} onOpenChange={(open) => { if (!open && !removing) setConfirm(null); }}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>{confirm?.size === 1 ? 'Remove this Discord message?' : 'Remove ' + confirm?.size + ' Discord messages?'}</AlertDialogTitle>
            <AlertDialogDescription>
              {confirm?.size === 1 ? '“' + [...confirm.values()][0] + '” will be removed from Discord.' : 'All selected messages across pages will be removed from Discord.'}
              {' '}If already gone, it’s marked removed. The delivery record is kept for reference.
            </AlertDialogDescription>
          </AlertDialogHeader>
          {dialogError ? <p role="alert" className="text-sm text-destructive">{dialogError}</p> : null}
          <AlertDialogFooter>
            <AlertDialogCancel disabled={removing}>Cancel</AlertDialogCancel>
            <AlertDialogAction variant="destructive" disabled={removing} onClick={(event) => {
              event.preventDefault();
              void removeConfirmed();
            }}>{removing ? 'Removing…' : confirm?.size === 1 ? 'Remove message' : 'Remove messages'}</AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </Card>
  );
}

