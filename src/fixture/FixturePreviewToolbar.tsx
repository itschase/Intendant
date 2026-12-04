import {
  FIXTURE_PERSONAS,
  type FixturePersonaId,
  type FixtureReviewState,
} from './fixture-data';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';

export function FixturePreviewBanner() {
  return (
    <div
      role="region"
      aria-label="Fixture preview notice"
      className="border-b border-[var(--status-warning-border)] bg-[var(--status-warning-bg)] px-4 py-2 text-xs text-[var(--status-warning-fg)]"
    >
      <div className="mx-auto flex max-w-6xl flex-wrap items-center justify-between gap-2">
        <span className="font-semibold">
          FIXTURE PREVIEW — not connected to Discord or Cloudflare
        </span>
        <span>
          Synthetic data only (Alder &amp; Birch). No live OAuth, D1 writes, or security checks run here.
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
    { id: 'loading', label: 'Loading' },
    { id: 'empty', label: 'Empty' },
    { id: 'denied', label: 'Access Denied' },
    { id: 'unavailable', label: 'Unavailable' },
  ];

  return (
    <div className="border-b border-border bg-muted/40">
      <div className="mx-auto flex max-w-6xl flex-col gap-3 px-4 py-2.5 sm:flex-row sm:items-center sm:justify-between sm:px-6">
        <div className="flex flex-wrap items-center gap-2">
          <span className="text-xs font-medium text-muted-foreground">
            Preview persona:
          </span>
          <Select
            value={personaId}
            onValueChange={(val) => onChangePersona(val as FixturePersonaId)}
          >
            <SelectTrigger
              aria-label="Fixture preview persona"
              className="h-8 w-[240px] bg-card text-xs"
            >
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {Object.entries(FIXTURE_PERSONAS).map(([id, item]) => (
                <SelectItem key={id} value={id} className="text-xs">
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
          <span className="mr-1 text-xs font-medium text-muted-foreground">
            State:
          </span>
          {states.map((st) => {
            const active = reviewState === st.id;
            return (
              <button
                key={st.id}
                type="button"
                aria-pressed={active}
                onClick={() => onChangeState(st.id)}
                className={`rounded-md border px-2 py-1 text-xs font-medium whitespace-nowrap transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring ${
                  active
                    ? 'border-primary bg-primary text-primary-foreground'
                    : 'border-border bg-card text-muted-foreground hover:bg-muted hover:text-foreground'
                }`}
              >
                {st.label}
              </button>
            );
          })}
        </div>
      </div>
    </div>
  );
}
