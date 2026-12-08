import { useId, useState } from 'react';
import { IconArrowUpRight, IconSearch, IconX } from '@tabler/icons-react';
import { managedMessages } from '@/lib/managed-messages';
import type { NavTab } from '../../shared/types';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';

const groups = [
  { title: 'Creator publishing', routes: ['creator-hub', 'social', 'content-bundles'] },
  { title: 'Server and member messages', routes: ['announcements', 'role-panels', 'fan-subscriptions'] },
] satisfies Array<{ title: string; routes: NavTab[] }>;

export function ManagedMessages({ onOpen }: { onOpen: (tab: NavTab, trigger: HTMLElement) => void }) {
  const searchId = useId();
  const [query, setQuery] = useState('');
  const words = query.toLowerCase().trim().split(/\s+/).filter(Boolean);
  const matches = managedMessages.filter(item => words.every(word => (
    [item.name, item.detail, item.searchTerms].join(' ').toLowerCase().includes(word)
  )));
  return <section aria-labelledby="studio-managed-title" className="space-y-5">
    <div className="flex flex-wrap items-end justify-between gap-4">
      <div className="space-y-1">
        <h2 id="studio-managed-title" className="text-lg font-semibold">Managed messages</h2>
        <p className="text-sm text-muted-foreground">Edit each message in the feature that keeps it up to date.</p>
      </div>
      <div className="relative w-full sm:max-w-xs">
        <label className="sr-only" htmlFor={searchId}>Find a managed message</label>
        <IconSearch aria-hidden className="pointer-events-none absolute start-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
        <Input id={searchId} value={query} placeholder="Find a managed message" className="ps-9 pe-10"
          onChange={event => setQuery(event.target.value)} />
        {query && <Button type="button" size="icon-sm" variant="ghost" aria-label="Clear managed message search"
          className="absolute end-1 top-1/2 -translate-y-1/2" onClick={() => {
            setQuery('');
            document.getElementById(searchId)?.focus();
          }}><IconX aria-hidden /></Button>}
      </div>
    </div>
    {matches.length === 0 ? (
      <p role="status" className="rounded-md border px-4 py-5 text-sm text-muted-foreground">No managed messages match this search.</p>
    ) : (
      <div className="grid items-start gap-4 xl:grid-cols-2">
        {groups.map(group => {
          const items = group.routes.flatMap(route => matches.filter(item => item.route === route));
          if (!items.length) return null;
          return <div key={group.title} className="rounded-lg border bg-card">
            <h3 className="border-b px-4 py-3 text-sm font-medium text-muted-foreground">{group.title}</h3>
            <ul className="divide-y">
              {items.map(item => <li key={item.route}>
                <button type="button" aria-label={'Open ' + item.name}
                  className="group flex min-h-16 w-full items-center justify-between gap-3 px-4 py-3 text-start hover:bg-muted/60 focus-visible:z-10 focus-visible:outline-2 focus-visible:outline-offset-[-2px] focus-visible:outline-ring"
                  onClick={event => onOpen(item.route, event.currentTarget)}>
                  <span className="min-w-0 space-y-0.5">
                    <span className="block text-sm font-semibold text-foreground">{item.name}</span>
                    <span className="block text-sm text-muted-foreground">{item.detail}</span>
                  </span>
                  <IconArrowUpRight aria-hidden className="size-4 shrink-0 text-muted-foreground group-hover:text-foreground" />
                </button>
              </li>)}
            </ul>
          </div>;
        })}
      </div>
    )}
  </section>;
}
