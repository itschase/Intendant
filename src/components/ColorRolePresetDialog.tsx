import { useMemo, useRef, useState } from 'react';
import {
  COLOR_ROLE_PRESETS,
  detectPresetRoleConflicts,
  normalizeHexInput,
  type ColorRoleInventoryRole,
} from '../../shared/color-roles';
import { reactionEmojiKey } from '../../shared/reaction-role-events';
import { Alert, AlertDescription } from '@/components/ui/alert';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Checkbox } from '@/components/ui/checkbox';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';

type EditablePresetRow = {
  id: string;
  checked: boolean;
  name: string;
  hex: string;
  emoji: string;
};

type Props = {
  existingRoles: readonly ColorRoleInventoryRole[];
  placementAnchors?: ReadonlyArray<{ id: string; name: string; position: number }>;
  disabled?: boolean;
  busy?: boolean;
  remainingSlots?: number;
  onConfirmCreate: (roles: Array<{ name: string; colorHex: string; emoji?: string }>, placementAfterRoleId?: string) => Promise<{
    created: Array<{ id: string; name: string; position: number; colorHex: string | null; emoji?: string }>;
    error?: string;
  }>;
};

function rowsForPreset(presetId: typeof COLOR_ROLE_PRESETS[number]['id']): EditablePresetRow[] {
  const preset = COLOR_ROLE_PRESETS.find((p) => p.id === presetId) ?? COLOR_ROLE_PRESETS[0];
  return preset.swatches.map((s) => ({
    id: s.id,
    checked: true,
    name: s.name,
    hex: s.hex,
    emoji: s.emoji,
  }));
}

export function ColorRolePresetDialog({ existingRoles, placementAnchors, disabled, busy, remainingSlots = 25, onConfirmCreate }: Props) {
  const [open, setOpen] = useState(false);
  const [presetId, setPresetId] = useState<typeof COLOR_ROLE_PRESETS[number]['id']>('essentials');
  const [rows, setRows] = useState<EditablePresetRow[]>(() => rowsForPreset('essentials'));
  const [confirmStep, setConfirmStep] = useState(false);
  const [placementAfterRoleId, setPlacementAfterRoleId] = useState('');
  const anchor = placementAnchors?.find(role => role.id === placementAfterRoleId);
  const [submitting, setSubmitting] = useState(false);
  const inFlight = useRef(false);
  const [error, setError] = useState('');

  const selectPreset = (id: typeof COLOR_ROLE_PRESETS[number]['id']) => {
    setPresetId(id);
    setRows(rowsForPreset(id));
    setConfirmStep(false);
    setError('');
  };

  const checkedRows = useMemo(() => rows.filter((r) => r.checked), [rows]);

  const conflicts = useMemo(
    () =>
      detectPresetRoleConflicts(
        rows.map((r) => ({ id: r.id, name: r.name, hex: r.hex, emoji: r.emoji })),
        existingRoles,
      ),
    [rows, existingRoles],
  );

  const conflictMap = useMemo(
    () => new Map(conflicts.map((c) => [c.swatchId, c.existingRole])),
    [conflicts],
  );

  const validationIssue = useMemo(() => {
    if (!checkedRows.length) return 'Select at least one color role to create.';
    if (checkedRows.length > 25) return 'Create up to 25 roles per confirmation.';
    if (checkedRows.length > remainingSlots) return `This set has ${remainingSlots} slot${remainingSlots === 1 ? '' : 's'} left. Uncheck excess rows first.`;
    const seenNames = new Set<string>();
    for (const row of checkedRows) {
      const cleanName = row.name.trim();
      if (!cleanName || cleanName.length > 100) return 'Every selected row needs a role name (1–100 characters).';
      const lower = cleanName.toLowerCase();
      if (seenNames.has(lower)) return `Duplicate role name "${cleanName}" in your list.`;
      seenNames.add(lower);
      if (conflictMap.get(row.id)) {
        return `Role "${cleanName}" already exists in Discord. Uncheck or rename it so Intendant never overwrites an existing role.`;
      }
      const normalizedHex = normalizeHexInput(row.hex);
      if (!normalizedHex || normalizedHex === '#000000') {
        return `Choose a valid non-zero hex color for "${cleanName}" (use #010101 instead of #000000).`;
      }
    }
    return null;
  }, [checkedRows, conflictMap, remainingSlots]);

  const handleCreate = async () => {
    if (validationIssue || inFlight.current || busy || (placementAfterRoleId && !anchor)) return;
    inFlight.current = true;
    setSubmitting(true);
    setError('');
    try {
      const payload = checkedRows.map((r) => ({
        name: r.name.trim(),
        colorHex: normalizeHexInput(r.hex)!,
        emoji: reactionEmojiKey(r.emoji) ? r.emoji.trim() : undefined,
      }));
      const result = await onConfirmCreate(payload, anchor?.id);
      if (result.error) {
        setError(result.error);
        // Remove already created rows cleanly so re-trying won't duplicate them
        const createdNames = new Set(result.created.map((c) => c.name.trim().toLowerCase()));
        setRows((prev) => prev.filter((r) => !createdNames.has(r.name.trim().toLowerCase())));
        setConfirmStep(false);
        return;
      }
      setOpen(false);
      setConfirmStep(false);
      setPlacementAfterRoleId('');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Role creation failed.');
    } finally {
      inFlight.current = false;
      setSubmitting(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={(next) => {
      if (!next && inFlight.current) return;
      setOpen(next);
      if (!next) { setConfirmStep(false); setError(''); setPlacementAfterRoleId(''); }
    }}>
      <DialogTrigger asChild>
        <Button type="button" variant="outline" size="sm" disabled={disabled || busy}>
          Create preset color roles
        </Button>
      </DialogTrigger>
      <DialogContent className="flex max-h-[min(88dvh,50rem)] max-w-[calc(100vw-2rem)] flex-col overflow-hidden sm:max-w-2xl">
        <DialogHeader>
          <DialogTitle>Create color roles</DialogTitle>
          <DialogDescription>
            New roles are created with no extra permissions, auto-hoist off, and mentionable off. Nothing is created until you confirm.
          </DialogDescription>
        </DialogHeader>

        <div className="min-h-0 flex-1 overflow-y-auto pr-1">
          {!confirmStep ? (
            <div className="space-y-4">
              <div className="flex flex-wrap gap-1.5">
                {COLOR_ROLE_PRESETS.map((preset) => (
                  <Button
                    key={preset.id}
                    type="button"
                    size="sm"
                    variant={presetId === preset.id ? 'default' : 'outline'}
                    onClick={() => selectPreset(preset.id)}
                  >
                    {preset.name}
                  </Button>
                ))}
              </div>
              <p className="text-xs text-muted-foreground">
                {COLOR_ROLE_PRESETS.find((p) => p.id === presetId)?.description}
              </p>

              {placementAnchors && placementAnchors.length > 0 && (
                <div className="space-y-1 rounded-md border p-3">
                  <Label htmlFor="cr-create-placement">New roles go under</Label>
                  <select id="cr-create-placement" value={placementAfterRoleId} onChange={event => setPlacementAfterRoleId(event.target.value)}
                    className="h-9 w-full rounded-md border border-input bg-background px-2 text-sm focus-visible:ring-2 focus-visible:ring-ring">
                    <option value="">Discord default</option>
                    {placementAnchors.map(role => <option key={role.id} value={role.id}>{role.name} (position {role.position})</option>)}
                  </select>
                  <p className="text-xs text-muted-foreground">Only newly created roles move. Existing roles keep their relative order.</p>
                </div>
              )}

              <div className="space-y-2">
                {rows.map((row, idx) => {
                  const conflict = conflictMap.get(row.id);
                  const hexValid = normalizeHexInput(row.hex) && normalizeHexInput(row.hex) !== '#000000';
                  return (
                    <div
                      key={row.id}
                      className="flex flex-wrap items-center gap-2 rounded-md border p-2 sm:grid sm:grid-cols-[auto_auto_minmax(0,1fr)_8rem_4.5rem_auto]"
                    >
                      <Checkbox
                        checked={row.checked}
                        aria-label={`Include ${row.name || `color ${idx + 1}`}`}
                        onCheckedChange={(val) =>
                          setRows((prev) => prev.map((r, i) => (i === idx ? { ...r, checked: val === true } : r)))
                        }
                      />
                      <input
                        type="color"
                        aria-label={`Color picker for ${row.name || `row ${idx + 1}`}`}
                        value={hexValid ? normalizeHexInput(row.hex)! : '#e11d48'}
                        onChange={(e) =>
                          setRows((prev) => prev.map((r, i) => (i === idx ? { ...r, hex: e.target.value } : r)))
                        }
                        className="h-8 w-8 shrink-0 cursor-pointer rounded border bg-transparent p-0.5"
                      />
                      <div className="min-w-[10rem] flex-1 space-y-1 sm:min-w-0">
                        <Input
                          value={row.name}
                          maxLength={100}
                          aria-label={`Role name ${idx + 1}`}
                          onChange={(e) =>
                            setRows((prev) => prev.map((r, i) => (i === idx ? { ...r, name: e.target.value } : r)))
                          }
                        />
                        {conflict && (
                          <p className="text-xs text-amber-600 dark:text-amber-400">
                            Conflicts with existing @{conflict.name} ({conflict.colorHex ?? 'no color'})
                          </p>
                        )}
                      </div>
                      <Input
                        value={row.hex}
                        maxLength={7}
                        aria-label={`Hex for ${row.name || idx + 1}`}
                        className="w-28 font-mono text-xs sm:w-full"
                        onChange={(e) =>
                          setRows((prev) => prev.map((r, i) => (i === idx ? { ...r, hex: e.target.value } : r)))
                        }
                      />
                      <Input
                        value={row.emoji}
                        maxLength={20}
                        aria-label={`Emoji for ${row.name || idx + 1}`}
                        placeholder="🎨"
                        className="w-16 sm:w-full"
                        onChange={(e) =>
                          setRows((prev) => prev.map((r, i) => (i === idx ? { ...r, emoji: e.target.value } : r)))
                        }
                      />
                      <Button
                        type="button"
                        size="sm"
                        variant="ghost"
                        disabled={rows.length <= 1}
                        onClick={() => setRows((prev) => prev.filter((_, i) => i !== idx))}
                      >
                        Remove
                      </Button>
                    </div>
                  );
                })}
              </div>

              <div className="flex flex-wrap items-center justify-between gap-2">
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  disabled={rows.length >= 25}
                  onClick={() =>
                    setRows((prev) => [
                      ...prev,
                      { id: `custom-${crypto.randomUUID().slice(0, 8)}`, checked: true, name: '', hex: '#38bdf8', emoji: '🎨' },
                    ])
                  }
                >
                  Add custom color row
                </Button>
                <span className="text-xs text-muted-foreground">{checkedRows.length} selected</span>
              </div>

              {validationIssue && (
                <Alert variant="destructive">
                  <AlertDescription>{validationIssue}</AlertDescription>
                </Alert>
              )}
              {error && (
                <Alert variant="destructive">
                  <AlertDescription>{error}</AlertDescription>
                </Alert>
              )}
            </div>
          ) : (
            <div className="space-y-3">
              <p className="text-sm font-medium">Confirm {checkedRows.length} new Discord {checkedRows.length === 1 ? 'role' : 'roles'}:</p>
              <p className="text-sm text-muted-foreground">
                {anchor ? <>Immediately below <strong>{anchor.name}</strong>, in the order shown. Existing roles keep their relative order.</>
                  : placementAfterRoleId ? 'That position is no longer available. Go back and choose again.'
                  : 'Leave the new roles where Discord creates them.'}
              </p>
              <ul className="space-y-1.5 rounded-md border p-2 text-sm">
                {checkedRows.map((row) => (
                  <li key={row.id} className="flex flex-wrap items-center justify-between gap-2 rounded px-2 py-1">
                    <div className="flex min-w-0 items-center gap-2">
                      <span className="size-4 shrink-0 rounded border" style={{ backgroundColor: normalizeHexInput(row.hex) ?? '#38bdf8' }} />
                      <span className="truncate font-medium">{row.name.trim()}</span>
                      {row.emoji && <span>{row.emoji}</span>}
                    </div>
                    <div className="flex shrink-0 items-center gap-2 text-xs text-muted-foreground">
                      <code className="font-mono">{normalizeHexInput(row.hex)?.toUpperCase()}</code>
                      <Badge variant="outline">No extra perms · Unhoisted</Badge>
                    </div>
                  </li>
                ))}
              </ul>
              {error && (
                <Alert variant="destructive">
                  <AlertDescription>{error}</AlertDescription>
                </Alert>
              )}
            </div>
          )}
        </div>

        <DialogFooter className="gap-2 pt-2">
          {!confirmStep ? (
            <>
              <Button type="button" variant="outline" onClick={() => { setOpen(false); setPlacementAfterRoleId(''); }}>
                Cancel
              </Button>
              <Button
                type="button"
                disabled={Boolean(validationIssue) || Boolean(placementAfterRoleId && !anchor)}
                onClick={() => {
                  setError('');
                  setConfirmStep(true);
                }}
              >
                Preview {checkedRows.length} {checkedRows.length === 1 ? 'role' : 'roles'}
              </Button>
            </>
          ) : (
            <>
              <Button type="button" variant="outline" disabled={submitting} onClick={() => setConfirmStep(false)}>
                Back to edit
              </Button>
              <Button type="button" disabled={submitting || Boolean(placementAfterRoleId && !anchor)} onClick={() => void handleCreate()}>
                {submitting ? 'Creating roles…' : `Create ${checkedRows.length} roles in Discord`}
              </Button>
            </>
          )}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
