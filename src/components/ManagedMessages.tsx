import { managedMessages } from '@/lib/managed-messages';
import type { NavTab } from '../../shared/types';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';

export function ManagedMessages({ onOpen }: { onOpen: (tab: NavTab, trigger: HTMLElement) => void }) {
  return <section aria-labelledby="studio-managed-title" className="space-y-4">
    <div className="space-y-1">
      <h2 id="studio-managed-title" className="text-lg font-semibold">Managed messages</h2>
      <p className="text-sm text-muted-foreground">Open the feature that owns the message to edit its layout, settings, or delivery.</p>
    </div>
    <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
      {managedMessages.map(item => <Card key={item.route}>
        <CardHeader className="pb-2"><CardTitle className="text-base">{item.name}</CardTitle></CardHeader>
        <CardContent className="flex flex-wrap items-center justify-between gap-2">
          <p className="text-sm text-muted-foreground">{item.detail}</p>
          <Button type="button" size="sm" variant="outline" onClick={event => onOpen(item.route, event.currentTarget)}>Open {item.name}</Button>
        </CardContent>
      </Card>)}
    </div>
  </section>;
}
