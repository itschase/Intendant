import { Button } from '@/components/ui/button';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import {
  FIXTURE_PERSONAS,
  type FixturePersonaId,
  type FixtureReviewState,
} from './fixture-data';

export function FixturePreviewBanner() {
  return (
    <div
      role="region"
      aria-label="Fixture preview notice"
      className="border-b border-[var(--status-warning-border)] bg-[var(--status-warning-bg)] px-4 py-1.5 text-[13px] text-[var(--status-warning-fg)]"
    >
      <div className="mx-auto flex max-w-6xl flex-wrap items-center justify-between gap-2">
        <span className="font-semibold">
          Fixture preview — not connected to Discord or Cloudflare
        </span>
        <span>
          Synthetic data only (Alder &amp; Birch). No live OAuth or production writes run here.
        </span>
      </div>
    </div>
  );
}

interface FixturePreviewToolbarProps {
  personaId: FixturePersonaId;
  reviewState: FixtureReviewState;
  onChangePersona: (next: FixturePersonaId) => void;
  onChangeState: (next: FixtureReviewState) => void;
}

export function FixturePreviewToolbar({
  personaId,
  reviewState,
  onChangePersona,
  onChangeState,
}: FixturePreviewToolbarProps) {
  const states: Array<{ id: FixtureReviewState; label: string }> = [
    { id: 'normal', label: 'Normal' },
    { id: 'not_installed', label: 'Bot missing' },
    { id: 'large_roles', label: 'Large roles' },
    { id: 'loading', label: 'Loading' },
    { id: 'empty', label: 'Empty' },
    { id: 'denied', label: 'Access denied' },
    { id: 'unavailable', label: 'Unavailable' },
  ];

  return (
    <div className="border-b border-border bg-muted/30">
      <div className="mx-auto flex max-w-5xl flex-col gap-2.5 px-4 py-2.5 sm:flex-row sm:items-center sm:justify-between sm:px-6">
        <div className="flex flex-wrap items-center gap-2">
          <span className="text-[13px] font-medium text-muted-foreground">
            Persona:
          </span>
          <Select
            value={personaId}
            onValueChange={(val) => onChangePersona(val as FixturePersonaId)}
          >
            <SelectTrigger
              aria-label="Fixture preview persona"
              className="h-8 w-[260px] bg-background text-sm font-medium"
            >
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {Object.entries(FIXTURE_PERSONAS).map(([id, item]) => (
                <SelectItem key={id} value={id} className="text-sm font-medium">
                  {item.label}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>

        <div
          role="group"
          aria-label="Inspect fixture UI state"
          className="flex flex-wrap items-center gap-1.5"
        >
          <span className="mr-1 text-[13px] font-medium text-muted-foreground">
            State:
          </span>
          {states.map((st) => {
            const active = reviewState === st.id;
            return (
              <Button
                key={st.id}
                type="button"
                variant={active ? 'default' : 'outline'}
                size="sm"
                aria-pressed={active}
                onClick={() => onChangeState(st.id)}
                className="text-sm font-medium"
              >
                {st.label}
              </Button>
            );
          })}
        </div>
      </div>
    </div>
  );
}
