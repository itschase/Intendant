import { useState } from 'react';
import { Button } from '@/components/ui/button';
import { editorialChanges, planCreatorEditorialChange, type EditorialChange } from '@/lib/creator-hub-batch';
import { creatorEditorialCards, type CreatorCard, type CreatorSection } from '../../shared/creator-hub';

export function CreatorHubBatchEditor({ section, busy, onChange }: {
  section: CreatorSection; busy: boolean; onChange: (change: (current: CreatorSection) => CreatorSection) => void;
}) {
  const cards = creatorEditorialCards(section);
  const [selection, setSelection] = useState<string[]>([]);
  const [proposal, setProposal] = useState<{ before: CreatorSection; selection: Set<string>; action: EditorialChange }>();
  const [undo, setUndo] = useState<{ before: CreatorSection; after: CreatorSection }>();
  const selected = new Set(selection.filter(url => cards.some(card => card.url === url)));
  const plan = proposal?.before === section ? planCreatorEditorialChange(section, proposal.selection, proposal.action) : null;
  const canUndo = undo?.after === section;
  if (!cards.length) return null;
  return <details className="rounded-md border px-3 py-2">
    <summary className="cursor-pointer text-sm font-medium">Edit multiple posts</summary>
    <div className="mt-3 space-y-3">
      <fieldset className="space-y-1" disabled={busy}>
        <legend className="text-sm font-medium">Select posts from this profile</legend>
        {cards.map(card => <label key={card.url} className="flex items-center gap-2 text-sm">
          <input type="checkbox" checked={selected.has(card.url)} onChange={event => {
            const checked = event.currentTarget.checked;
            setSelection(checked ? [...selected, card.url] : [...selected].filter(url => url !== card.url));
            setProposal(undefined);
          }} />
          <span className="break-words">{card.title}</span>
        </label>)}
      </fieldset>
      <div className="flex flex-wrap gap-2">
        {editorialChanges.map(({ action, label }) => <Button key={action} size="sm" variant="outline" disabled={busy || !selected.size}
          onClick={() => setProposal({ before: section, selection: selected, action })}>{label}</Button>)}
      </div>
      {proposal && !plan && <p className="text-sm text-muted-foreground">
        {proposal.before === section ? 'These posts already match that choice.' : 'The profile changed. Preview the selection again.'}
      </p>}
      {plan?.error && <p className="text-sm text-destructive">{plan.error}</p>}
      {plan?.next && <div className="space-y-2 rounded-md border p-3">
        <p className="text-sm font-medium">{plan.changed} {plan.changed === 1 ? 'post will change' : 'posts will change'} in the draft</p>
        <div className="grid gap-3 sm:grid-cols-2">
          <VisiblePosts label="Before" cards={plan.before} />
          <VisiblePosts label="After" cards={plan.after} />
        </div>
        <div className="flex flex-wrap gap-2">
          <Button size="sm" disabled={busy} onClick={() => {
            const next = plan.next;
            onChange(current => current === section ? next : current);
            setUndo({ before: section, after: next });
            setProposal(undefined);
            setSelection([]);
          }}>Apply to draft</Button>
          <Button size="sm" variant="ghost" onClick={() => setProposal(undefined)}>Cancel preview</Button>
        </div>
      </div>}
      {canUndo && <Button size="sm" variant="ghost" disabled={busy} onClick={() => {
        onChange(current => current === undo.after ? undo.before : current);
        setUndo(undefined);
        setProposal(undefined);
      }}>Undo batch</Button>}
    </div>
  </details>;
}

function VisiblePosts({ label, cards }: { label: string; cards: CreatorCard[] }) {
  return <div className="min-w-0 text-sm">
    <h4 className="font-medium">{label}</h4>
    {cards.length ? <ol className="list-decimal space-y-1 pl-5">{cards.map(card => <li key={card.url} className="break-words">
      <span>{card.title}</span>
      {card.description && <p className="text-muted-foreground">{card.description}</p>}
      {card.imageUrl && <p title={card.imageUrl} className="truncate text-xs text-muted-foreground">{card.imageUrl}</p>}
    </li>)}</ol>
      : <p className="text-muted-foreground">No posts shown</p>}
  </div>;
}
