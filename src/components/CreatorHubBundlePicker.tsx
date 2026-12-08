import { useId, useState } from 'react';
import { CONTENT_BUNDLE_PLATFORM_LABELS } from '../../shared/content-bundles';
import type { CreatorHub } from '../../shared/creator-hub';
import { buildCreatorSelection, creatorSelectionPosts, MAX_CREATOR_SELECTION, queueCreatorSelection } from '@/lib/creator-selection-handoff';
import { Button } from './ui/button';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle, DialogTrigger } from './ui/dialog';
import { Input } from './ui/input';
import { Label } from './ui/label';

type Props = { hub: CreatorHub; guildId: string; accountId: string; isFixture?: boolean; dirty: boolean; onOpenBundles: () => void };

export function CreatorHubBundlePicker(props: Props) {
  const [open, setOpen] = useState(false);
  const posts = creatorSelectionPosts(props.hub);
  if (!posts.length) return null;
  return <Dialog open={open} onOpenChange={setOpen}>
    <div className="flex flex-wrap items-center gap-2">
      <DialogTrigger asChild><Button type="button" variant="outline" size="sm" disabled={props.dirty}>Build a content bundle</Button></DialogTrigger>
      {props.dirty && <p className="text-xs text-muted-foreground">Save Hub changes before opening Content Bundles.</p>}
    </div>
    <DialogContent className="max-h-[85dvh] overflow-y-auto sm:max-w-xl">
      <DialogHeader>
        <DialogTitle>Build a content bundle</DialogTitle>
        <DialogDescription>Pick up to {MAX_CREATOR_SELECTION} posts and choose which link appears first.</DialogDescription>
      </DialogHeader>
      {open && <CreatorBundleForm {...props} posts={posts} />}
    </DialogContent>
  </Dialog>;
}

function CreatorBundleForm({ hub, guildId, accountId, isFixture, dirty, posts, onOpenBundles }: Props & { posts: ReturnType<typeof creatorSelectionPosts> }) {
  const id = useId();
  const [title, setTitle] = useState(hub.title);
  const [selection, setSelection] = useState<string[]>([]);
  const [primary, setPrimary] = useState('');
  const [error, setError] = useState('');
  const selected = selection.flatMap(url => posts.filter(post => post.link.url === url));
  const ordered = [...selected.filter(post => post.link.url === primary), ...selected.filter(post => post.link.url !== primary)];
  const draft = buildCreatorSelection(posts, ordered.map(post => post.link.url), primary, title);

  function toggle(url: string) {
    const next = selection.includes(url) ? selection.filter(item => item !== url)
      : selection.length < MAX_CREATOR_SELECTION ? [...selection, url] : selection;
    setSelection(next);
    if (!next.includes(primary)) setPrimary(next[0] ?? '');
    setError('');
  }

  return <>
    <div className="space-y-2">
      <Label htmlFor={id + '-title'}>Bundle title</Label>
      <Input id={id + '-title'} value={title} maxLength={100} onChange={e => { setTitle(e.target.value); setError(''); }} />
    </div>
    <fieldset className="min-w-0 space-y-2">
      <legend className="text-sm font-medium">Visible Hub posts</legend>
      <p className="text-xs text-muted-foreground" role="status">{selection.length} of {MAX_CREATOR_SELECTION} selected</p>
      <ul className="divide-y rounded-md border">
        {posts.map(({ link, account, title }) => {
          const checked = selection.includes(link.url);
          return <li key={link.url} className="px-3 py-2">
            <label className="flex items-start gap-3 text-sm">
              <input className="mt-1 size-4 shrink-0 accent-primary" type="checkbox" checked={checked}
                aria-label={'Include ' + title + ' from ' + account}
                disabled={!checked && selection.length >= MAX_CREATOR_SELECTION} onChange={() => toggle(link.url)} />
              <span className="min-w-0 break-words"><span className="block font-medium">{title}</span><span className="block text-xs text-muted-foreground">{account}</span></span>
            </label>
          </li>;
        })}
      </ul>
    </fieldset>
    {ordered.length > 0 && <fieldset className="min-w-0 space-y-2">
      <legend className="text-sm font-medium">Link order</legend>
      <ol className="divide-y rounded-md border">
        {ordered.map(({ link, title }) => <li key={link.url} className="px-3 py-2">
          <label className="flex items-start gap-3 text-sm">
            <input className="mt-1 size-4 shrink-0 accent-primary" type="radio" name={id + '-primary'} checked={link.url === primary}
              aria-label={'Make ' + title + ' the primary link'} onChange={() => setPrimary(link.url)} />
            <span className="min-w-0 break-words">{link.url === primary && <span className="mr-2 font-medium">Primary</span>}
              {link.label} <span className="text-muted-foreground">({CONTENT_BUNDLE_PLATFORM_LABELS[link.platform]})</span></span>
          </label>
        </li>)}
      </ol>
      {ordered.length === 1 && <p className="text-xs text-muted-foreground">Add a second link in Content Bundles before saving.</p>}
    </fieldset>}
    {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
    <DialogFooter className="gap-2">
      {error === 'A Hub bundle is already waiting for review.' &&
        <Button variant="outline" type="button" disabled={dirty} onClick={onOpenBundles}>Open pending bundle</Button>}
      <Button type="button" disabled={!draft || dirty} onClick={() => {
        if (!draft) return;
        const result = queueCreatorSelection({ guildId, accountId, isFixture }, draft);
        if (result === 'queued') onOpenBundles();
        else setError(result === 'pending' ? 'A Hub bundle is already waiting for review.' : 'Could not carry these posts to Content Bundles. Check browser storage and try again.');
      }}>Open Content Bundles</Button>
    </DialogFooter>
  </>;
}
