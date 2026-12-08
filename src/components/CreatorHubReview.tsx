import { useState } from 'react';
import { Button } from '@/components/ui/button';
import { reviewCreatorHub } from '@/lib/creator-hub-review';
import type { CreatorHub } from '../../shared/creator-hub';

export function CreatorHubReview({ hub, saved, validationError, onEdit }: {
  hub: CreatorHub | null; saved: CreatorHub | null; validationError: string; onEdit: (index: number, url?: string, occurrence?: number) => void;
}) {
  const [needsReview, setNeedsReview] = useState(false);
  const { accounts, removedProfiles } = hub ? reviewCreatorHub(hub, saved) : { accounts: [], removedProfiles: [] };
  const count = accounts.filter(account => account.needsReview).length;
  const list = needsReview ? accounts.filter(account => account.needsReview) : accounts;

  return <details className="rounded-md border px-3 py-2">
    <summary className="cursor-pointer text-sm font-medium">Review outgoing posts{count > 0 && ' · ' + count + ' to check'}</summary>
    <div className="mt-3 space-y-3">
      {validationError ? <p className="text-sm text-destructive">{validationError}</p>
        : !accounts.length && !removedProfiles.length ? <p className="text-sm text-muted-foreground">Add a social profile to review its preview.</p>
          : <>
            <div className="flex flex-wrap items-center justify-between gap-2">
              <p className="text-sm text-muted-foreground">Compared with the saved Hub, not with a live Discord message.</p>
              <Button size="sm" variant="outline" aria-pressed={needsReview} onClick={() => setNeedsReview(!needsReview)}>Needs review</Button>
            </div>
            {needsReview && !list.length && <p className="text-sm text-muted-foreground">No repeated links or fully hidden accounts to review.</p>}
            <ul className="space-y-2">
              {list.map(account => <li key={account.index} className="min-w-0 space-y-2 rounded-md border p-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <h3 className="min-w-0 break-words text-sm font-medium">{account.name}</h3>
                  <Button size="sm" variant="ghost" aria-label={'Edit profile ' + account.name} onClick={() => onEdit(account.index)}>Edit profile</Button>
                </div>
                <p className="text-sm text-muted-foreground">{account.linkOnly ? 'Profile link only'
                  : account.posts.length > 0 ? account.posts.length + (account.posts.length === 1 ? ' post shown' : ' posts shown') : 'No posts shown'}
                  {account.hidden > 0 && ' · ' + account.hidden + ' hidden'}
                  {account.notShown > 0 && ' · ' + account.notShown + ' over the display limit'}
                  {account.removed > 0 && ' · ' + account.removed + ' no longer shown since save'}
                </p>
                {account.posts.length > 0 && <ol className="divide-y">
                  {account.posts.map(({ card, status, moved, pinned, duplicated }, index) =>
                    <li key={index} className="flex flex-wrap items-center gap-2 py-2">
                      <div className="min-w-0 flex-1 basis-44">
                        <a className="break-words text-sm underline" href={card.url} target="_blank" rel="noreferrer">{card.title}</a>
                        <p className="text-xs text-muted-foreground">
                          {[status === 'new' && 'Added', status === 'changed' && 'Edited', moved && 'Moved',
                            pinned && 'Pinned', duplicated && 'Repeated post link'].filter(Boolean).join(' · ') || 'Unchanged'}
                        </p>
                      </div>
                      <Button size="sm" variant="ghost" aria-label={'Edit post ' + card.title} onClick={() => onEdit(account.index, card.url, account.posts.slice(0, index).filter(post => post.card.url === card.url).length)}>Edit</Button>
                    </li>)}
                </ol>}
              </li>)}
            </ul>
            {!needsReview && removedProfiles.length > 0 &&
              <div className="space-y-1 text-sm text-muted-foreground">
                <h3 className="font-medium">Removed since save</h3>
                <ul className="list-disc pl-5">
                  {removedProfiles.map((name, index) => <li key={index}>{name}</li>)}
                </ul>
              </div>}
          </>}
    </div>
  </details>;
}
