import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { toast } from 'sonner';
import {
  colorRoleMaxTotalOptions,
  colorRolePageCapacity,
  colorRoleSnowflake,
  DEFAULT_COLOR_PALETTE_STYLE,
  describeRoleColorHonesty,
  detectRoleColorDrift,
  paginateColorRoleOptions,
  parseColorRoleSettings,
  validateColorRoleDraft,
  type ColorBackplateTone,
  type ColorPaletteColumns,
  type ColorPaletteDensity,
  type ColorPalettePageSize,
  type ColorRoleGroup,
  type ColorRoleGroupSettings,
  type ColorRoleInventory,
  type ColorRoleInventoryRole,
  type ColorRoleOption,
  type ColorTransportMode,
} from '../../shared/color-roles';
import { hasNeutralAutoRolePermissions } from '../../shared/auto-role-permissions';
import { reactionEmojiKey } from '../../shared/reaction-role-events';
import type { AutoRoleOption } from './AutoRolesCard';
import { ColorRolePresetDialog } from './ColorRolePresetDialog';
import { ColorRolesPreview } from './ColorRolesPreview';
import { DiscordChannelPicker } from './DiscordChannelPicker';
import { buildDashboardPath } from '@/lib/routing';
import { Alert, AlertDescription } from '@/components/ui/alert';
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
  AlertDialogTrigger,
} from '@/components/ui/alert-dialog';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Checkbox } from '@/components/ui/checkbox';
import { Dialog, DialogContent, DialogTitle, DialogTrigger } from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { RadioGroup, RadioGroupItem } from '@/components/ui/radio-group';
import { Label } from '@/components/ui/label';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Skeleton } from '@/components/ui/skeleton';
import { Switch } from '@/components/ui/switch';
import { Textarea } from '@/components/ui/textarea';

type Props = {
  guildId: string;
  roles?: Array<
    AutoRoleOption & {
      position?: number;
      colorHex?: string | null;
      roleColorStyle?: 'none' | 'solid' | 'gradient' | 'holographic';
      manageabilityExplanation?: string;
    }
  >;
  channels?: Array<{ id: string; name: string; type: number }>;
  csrfToken: string | null;
  fixture: boolean;
};

type ApiState = {
  groups: ColorRoleGroup[];
  inventory: ColorRoleInventory | null;
};

const objectRecord = (value: unknown): value is Record<string, unknown> =>
  value !== null && typeof value === 'object' && !Array.isArray(value);

function readGroup(value: unknown): ColorRoleGroup {
  const settings = parseColorRoleSettings(value);
  if (!objectRecord(value) || !settings ||
    typeof value.id !== 'string' || typeof value.revision !== 'string' || typeof value.enabled !== 'boolean' ||
    typeof value.styleHash !== 'string' || !Array.isArray(value.pages) || !value.pages.every(page =>
      objectRecord(page) && Number.isInteger(page.pageIndex) &&
      (page.messageId === null || typeof page.messageId === 'string' && colorRoleSnowflake(page.messageId)) &&
      typeof page.attachmentName === 'string' && typeof page.contentHash === 'string')) {
    throw new Error('Saved color sets could not be read.');
  }
  return { ...settings, id: value.id, revision: value.revision, enabled: value.enabled, styleHash: value.styleHash, pages: value.pages };
}

function readInventoryRole(role: unknown): role is ColorRoleInventoryRole {
  return objectRecord(role) && typeof role.id === 'string' && colorRoleSnowflake(role.id) &&
    typeof role.name === 'string' && typeof role.position === 'number' && Number.isFinite(role.position) &&
    (role.colorHex === null || typeof role.colorHex === 'string' && /^#[0-9a-f]{6}$/i.test(role.colorHex)) &&
    (role.roleColorStyle === 'none' || role.roleColorStyle === 'solid' || role.roleColorStyle === 'gradient' || role.roleColorStyle === 'holographic') &&
    typeof role.assignable === 'boolean' && (role.blockedReason === null || typeof role.blockedReason === 'string');
}

function readApiState(value: unknown): ApiState {
  if (!objectRecord(value) || !Array.isArray(value.groups)) throw new Error('Color roles could not be read.');
  const groups = value.groups.map(readGroup);
  const inventory = value.inventory;
  if (inventory === null) return { groups, inventory };
  if (!objectRecord(inventory) || !Array.isArray(inventory.channels) || !Array.isArray(inventory.roles) ||
    typeof inventory.canReadAuditLog !== 'boolean' || typeof inventory.reactionGatewayReady !== 'boolean' ||
    typeof inventory.reactionGatewayNote !== 'string' || !inventory.roles.every(readInventoryRole) ||
    (inventory.placementAnchors !== undefined && (!Array.isArray(inventory.placementAnchors) ||
      !inventory.placementAnchors.every(role => objectRecord(role) && typeof role.id === 'string' && colorRoleSnowflake(role.id) && typeof role.name === 'string' &&
        typeof role.position === 'number' && Number.isSafeInteger(role.position)))) ||
    !inventory.channels.every(channel => objectRecord(channel) && typeof channel.id === 'string' &&
      colorRoleSnowflake(channel.id) && typeof channel.name === 'string' && (channel.type === 0 || channel.type === 5))) {
    throw new Error('Discord channels and roles could not be verified.');
  }
  return { groups, inventory: inventory as unknown as ColorRoleInventory };
}

function readFixtureCreated(key: string): ColorRoleInventoryRole[] {
  try {
    const value: unknown = JSON.parse(localStorage.getItem(key) ?? '[]');
    return Array.isArray(value) ? value.filter(readInventoryRole) : [];
  } catch {
    return [];
  }
}

const blankSettings = (): ColorRoleGroupSettings => ({
  title: 'Display Name Color Roles',
  description: 'Pick a color for your display name. Selecting a new color replaces the previous one.',
  channelId: '',
  privatePaging: true,
  transportMode: 'buttons',
  singleChoice: true,
  allowDeselect: true,
  paletteStyle: { ...DEFAULT_COLOR_PALETTE_STYLE, colorsPerPage: '10', swatchAppearance: 'filled', artworkShape: 'channel', balanceRows: true },
  options: [],
});

const FIXTURE_CHANNELS = [
  { id: '910000000000000001', name: 'choose-roles', type: 0 },
  { id: '910000000000000002', name: 'color-roles', type: 0 },
];

const FIXTURE_ROLES: ColorRoleInventoryRole[] = [
  { id: '920000000000000010', name: 'Moderator', position: 12, colorHex: '#ef4444', roleColorStyle: 'solid', assignable: false, blockedReason: 'Above Intendant’s highest role' },
  { id: '920000000000000011', name: 'Ruby', position: 6, colorHex: '#e11d48', roleColorStyle: 'solid', assignable: true, blockedReason: null },
  { id: '920000000000000012', name: 'Amber', position: 5, colorHex: '#f59e0b', roleColorStyle: 'solid', assignable: true, blockedReason: null },
  { id: '920000000000000013', name: 'Emerald', position: 4, colorHex: '#10b981', roleColorStyle: 'solid', assignable: true, blockedReason: null },
  { id: '920000000000000014', name: 'Sky', position: 3, colorHex: '#0ea5e9', roleColorStyle: 'solid', assignable: true, blockedReason: null },
  { id: '920000000000000015', name: 'Aurora', position: 2, colorHex: '#a855f7', roleColorStyle: 'gradient', assignable: true, blockedReason: null },
  { id: '920000000000000016', name: 'Default Grey', position: 1, colorHex: null, roleColorStyle: 'none', assignable: true, blockedReason: null },
];

const newKey = () => crypto.randomUUID().replaceAll('-', '');

export function ColorRolesView({ guildId, roles, channels, csrfToken, fixture }: Props) {
  const endpoint = `/api/guilds/${encodeURIComponent(guildId)}/community/color-roles`;
  const storageKey = `intendant:fixture:color-roles:${guildId}`;
  const fixtureRolesKey = `intendant:fixture:color-roles:created:${guildId}`;

  const [state, setState] = useState<ApiState>();
  const [selected, setSelected] = useState<ColorRoleGroup | null>(null);
  const [draft, setDraft] = useState<ColorRoleGroupSettings>(() => blankSettings());
  const maximumOptions = draft.paletteStyle.artworkShape === 'single' ? 25 : colorRoleMaxTotalOptions(draft.transportMode);
  const [roleSearch, setRoleSearch] = useState('');
  const [roleSort, setRoleSort] = useState('discord');
  const [roleFilter, setRoleFilter] = useState('all');
  const [refreshCount, setRefreshCount] = useState(0);
  const [busy, setBusy] = useState(false);
  const [error, setInlineError] = useState('');
  const [notice, setInlineNotice] = useState('');
  const [mobilePreviewOpen, setMobilePreviewOpen] = useState(false);
  const setError = useCallback((message: string) => {
    setInlineError(message);
    if (message) toast.error(message, { position: 'top-center' });
  }, []);
  const setNotice = useCallback((message: string, warning = false) => {
    setInlineNotice(message);
    if (message) {
      if (warning) toast.warning(message, { position: 'top-center' });
      else toast.success(message, { position: 'top-center' });
    }
  }, []);
  const [reviewCopyStatus, setReviewCopyStatus] = useState('');
  const operation = useRef(false);
  const [dragIndex, setDragIndex] = useState<number | null>(null);
  const [customOrder, setCustomOrder] = useState<readonly string[] | null>(null);

  const buildFixtureInventory = useCallback((): ColorRoleInventory => {
    const createdCustom = readFixtureCreated(fixtureRolesKey);
    const baseline = roles?.find((role) => role.isEveryone)?.rawPermissions ?? '0';
    const baseRoles: ColorRoleInventoryRole[] = roles?.length
      ? roles
          .filter((r) => !r.isEveryone)
          .map((r) => {
            const neutral = !r.hasAdministrator && hasNeutralAutoRolePermissions(r.rawPermissions, baseline) && r.channelOverwrites.length === 0;
            const assignable = r.manageability === 'manageable' && neutral;
            return {
              id: r.id,
              name: r.name,
              position: r.position ?? 0,
              colorHex: r.colorHex ?? null,
              roleColorStyle: r.roleColorStyle ?? (r.colorHex ? 'solid' : 'none'),
              assignable,
              blockedReason: assignable ? null : !neutral ? 'This role changes member permissions.' :
                r.manageabilityExplanation ?? 'Cannot be assigned by Intendant',
            };
          })
      : FIXTURE_ROLES;
    const mergedRoles = [...createdCustom, ...baseRoles];
    const reactionReady = localStorage.getItem(`intendant:fixture:color-roles:gateway:${guildId}`) === '1';
    return {
      channels: channels?.length ? channels.filter((c) => [0, 5].includes(c.type)) : FIXTURE_CHANNELS,
      roles: mergedRoles,
      canReadAuditLog: true,
      reactionGatewayReady: reactionReady,
      reactionGatewayNote: reactionReady
        ? 'External Gateway reaction intake is active for this server.'
        : 'Emoji reactions require the External Gateway reaction intake flag and active server pairing. Buttons and Dropdown work without the Gateway.',
    };
  }, [channels, fixtureRolesKey, guildId, roles]);

  const getFixtureInventory = fixture ? buildFixtureInventory : null;

  useEffect(() => {
    const controller = new AbortController();
    async function load() {
      if (getFixtureInventory) {
        const stored: unknown = JSON.parse(localStorage.getItem(storageKey) ?? '[]');
        return readApiState({ groups: stored, inventory: getFixtureInventory() });
      }
      const response = await fetch(endpoint, { signal: controller.signal, credentials: 'same-origin' });
      if (!response.ok) {
        const detail = (await response.json().catch(() => null)) as { error?: string } | null;
        throw new Error(detail?.error ?? 'Could not load color roles.');
      }
      return readApiState(await response.json());
    }
    void load().then(
      (data) => {
        if (controller.signal.aborted) return;
        setState(data);
        setError('');
      },
      (err) => {
        if (!controller.signal.aborted) {
          setError(err instanceof Error ? err.message : 'Could not load color roles.');
        }
      },
    );
    return () => controller.abort();
  }, [endpoint, getFixtureInventory, refreshCount, setError, storageKey]);

  const openGroup = (group: ColorRoleGroup | null) => {
    setSelected(group);
    setCustomOrder(null);
    setDragIndex(null);
    setDraft(group ? { ...group, paletteStyle: { ...group.paletteStyle }, options: group.options.map((o) => ({ ...o })) } : blankSettings());
    setError('');
    setNotice('');

  };

  const duplicatePalette = () => {
    if (!selected || busy) return;
    const suffix = ' (copy)';
    const title = draft.title.trim() || selected.title;
    const copy: ColorRoleGroupSettings = {
      title: title.slice(0, 100 - suffix.length).replace(/[\uD800-\uDBFF]$/, '').trimEnd() + suffix,
      description: draft.description,
      channelId: '',
      transportMode: draft.transportMode,
      singleChoice: draft.singleChoice,
      allowDeselect: draft.allowDeselect,
      paletteStyle: { ...draft.paletteStyle },
      options: draft.options.map(option => ({ ...option })),
    };
    openGroup(null);
    setDraft(copy);
    setNotice('Copied into a new draft. Choose a channel before publishing.');
    document.getElementById('cr-title')?.focus();
  };

  const inventory = state?.inventory ?? null;
  const inventoryRoles = useMemo(() => inventory?.roles ?? [], [inventory?.roles]);
  const driftItems = useMemo(() => inventory ? detectRoleColorDrift(draft.options, inventory.roles) : [], [draft.options, inventory]);

  const updateDraft = <K extends keyof ColorRoleGroupSettings>(key: K, value: ColorRoleGroupSettings[K]) => {
    setDraft((prev) => ({ ...prev, [key]: value }));
  };

  const updateStyle = <K extends keyof ColorRoleGroupSettings['paletteStyle']>(
    key: K,
    value: ColorRoleGroupSettings['paletteStyle'][K],
  ) => {
    setDraft((prev) => ({ ...prev, paletteStyle: { ...prev.paletteStyle, [key]: value } }));
  };

  const addExistingRoles = (rolesToAdd: readonly ColorRoleInventoryRole[]) => {
    const alreadySelected = new Set(draft.options.map(option => option.roleId));
    const additions: ColorRoleOption[] = rolesToAdd.flatMap(role => {
      if (!role.assignable || alreadySelected.has(role.id)) return [];
      alreadySelected.add(role.id);
      return [{ roleId: role.id, label: role.name.slice(0, 80), colorHexSnapshot: role.colorHex, roleColorStyle: role.roleColorStyle }];
    });
    if (!additions.length) return;
    const maximum = maximumOptions;
    if (draft.options.length + additions.length > maximum) {
      setError('You can add up to ' + (maximum - draft.options.length) + ' more roles to this palette.');
      return;
    }
    setError('');
    updateDraft('options', [...draft.options, ...additions]);
  };

  const moveOption = (index: number, delta: -1 | 1) => {
    const target = index + delta;
    if (target < 0 || target >= draft.options.length) return;
    const copy = [...draft.options];
    const [moved] = copy.splice(index, 1);
    copy.splice(target, 0, moved);
    updateDraft('options', copy);
  };

  const resetToDiscordOrder = () => {
    if (!inventory || draft.options.length < 2) return;
    // Inventory order breaks same-position ties; missing roles stay at the
    // end in their original order and still block publishing until rechecked.
    const rank = new Map(inventoryRoles.map((role, i) => [role.id, { position: role.position, index: i }]));
    const sorted = [...draft.options].sort((a, b) => {
      const left = rank.get(a.roleId);
      const right = rank.get(b.roleId);
      if (!left || !right) return Number(Boolean(right)) - Number(Boolean(left));
      return right.position - left.position || left.index - right.index;
    });
    if (sorted.every((option, i) => option.roleId === draft.options[i].roleId)) {
      setNotice('The palette already follows Discord role order.');
      return;
    }
    setCustomOrder(draft.options.map(option => option.roleId));
    updateDraft('options', sorted);
    setNotice('Display order reset to Discord role list order (Discord roles themselves were not moved).');
  };

  const undoDiscordOrder = () => {
    if (!customOrder) return;
    const rank = new Map(customOrder.map((roleId, index) => [roleId, index]));
    const restored = [...draft.options].sort((a, b) =>
      (rank.get(a.roleId) ?? rank.size) - (rank.get(b.roleId) ?? rank.size));
    updateDraft('options', restored);
    setCustomOrder(null);
    setNotice('Previous palette order restored.');
  };

  const refreshInventory = async (updateColorSnapshots: boolean) => {
    if (operation.current) return;
    operation.current = true;
    setBusy(true);
    setError('');
    setNotice('');
    try {
      let nextInventory = inventory;
      if (fixture) {
        nextInventory = buildFixtureInventory();
        setState((prev) => (prev ? { ...prev, inventory: nextInventory } : prev));
      } else {
        const res = await fetch(endpoint, { credentials: 'same-origin', cache: 'no-store' });
        if (!res.ok) throw new Error('Could not reload Discord channels and roles.');
        const data = readApiState(await res.json());
        setState(data);
        nextInventory = data.inventory;
      }
      if (!nextInventory) throw new Error('Discord channels and roles could not be verified. Try refreshing again.');
      if (!updateColorSnapshots) {
        setNotice('Channel and role lists refreshed.');
        return;
      }
      const diffs = detectRoleColorDrift(draft.options, nextInventory.roles);
      const byId = new Map(nextInventory.roles.map((r) => [r.id, r]));
      updateDraft(
        'options',
        draft.options.map((opt) => {
          const live = byId.get(opt.roleId);
          return live ? { ...opt, colorHexSnapshot: live.colorHex, roleColorStyle: live.roleColorStyle } : opt;
        }),
      );
      setNotice(
        diffs.length
          ? `Refreshed role colors (${diffs.length} ${diffs.length === 1 ? 'role' : 'roles'} changed in Discord). Save or update messages to apply.`
          : 'All role colors match Discord.',
      );
    } catch (err) {
      setState((previous) => previous ? { ...previous, inventory: null } : previous);
      setError(err instanceof Error ? err.message : 'Could not refresh role colors.');
    } finally {
      operation.current = false;
      setBusy(false);
    }
  };

  const handleCreateRoles = async (
    toCreate: Array<{ name: string; colorHex: string; emoji?: string }>,
    placementAfterRoleId?: string,
  ) => {
    if (fixture) {
      const existingCustom = readFixtureCreated(fixtureRolesKey);
      const createdRoles: ColorRoleInventoryRole[] = toCreate.map((item, idx) => ({
        id: String(920000000000000100n + BigInt(existingCustom.length + idx + 1)),
        name: item.name,
        position: 2,
        colorHex: item.colorHex,
        roleColorStyle: 'solid',
        assignable: true,
        blockedReason: null,
      }));
      localStorage.setItem(fixtureRolesKey, JSON.stringify([...createdRoles, ...existingCustom]));
      const nextInv = buildFixtureInventory();
      setState((prev) => (prev ? { ...prev, inventory: nextInv } : prev));
      const additions: ColorRoleOption[] = createdRoles.map((r, i) => ({
        roleId: r.id,
        label: r.name.slice(0, 80),
        emoji: toCreate[i]?.emoji,
        colorHexSnapshot: r.colorHex,
        roleColorStyle: 'solid',
      }));
      updateDraft('options', [...draft.options, ...additions].slice(0, maximumOptions));
      setNotice(`Created ${createdRoles.length} synthetic color ${createdRoles.length === 1 ? 'role' : 'roles'} in fixture.`);
      return { created: createdRoles };
    }

    const res = await fetch(endpoint, {
      method: 'POST',
      credentials: 'same-origin',
      headers: { 'Content-Type': 'application/json', 'X-CSRF-Token': csrfToken ?? '' },
      body: JSON.stringify({
        action: 'create-roles',
        placementAfterRoleId,
        roles: toCreate.map((r) => ({ name: r.name, colorHex: r.colorHex })),
      }),
    });
    const body = (await res.json().catch(() => null)) as {
      created?: Array<{ id: string; name: string; position: number; colorHex: string | null }>;
      error?: string;
      warnings?: string[];
    } | null;

    const createdList = body?.created ?? [];
    const warnings = Array.isArray(body?.warnings) ? body.warnings.filter((warning): warning is string => typeof warning === 'string') : [];
    if (createdList.length > 0) {
      const createdInventory: ColorRoleInventoryRole[] = createdList.map((r) => ({
        id: r.id,
        name: r.name,
        position: r.position,
        colorHex: r.colorHex,
        roleColorStyle: 'solid',
        assignable: true,
        blockedReason: null,
      }));
      setState((prev) =>
        prev?.inventory
          ? {
              ...prev,
              inventory: { ...prev.inventory, roles: [...createdInventory, ...prev.inventory.roles] },
            }
          : prev,
      );
      const emojiByName = new Map(toCreate.map((c) => [c.name.trim().toLowerCase(), c.emoji]));
      const maxTotal = maximumOptions;
      const additions: ColorRoleOption[] = createdList.map((r) => ({
        roleId: r.id,
        label: r.name.slice(0, 80),
        emoji: emojiByName.get(r.name.trim().toLowerCase()),
        colorHexSnapshot: r.colorHex,
        roleColorStyle: 'solid',
      }));
      updateDraft('options', [...draft.options, ...additions].slice(0, maxTotal));
    }

    if (!res.ok) {
      return { created: createdList, error: body?.error ?? 'Role creation stopped.' };
    }
    setNotice([`Created ${createdList.length} neutral Discord color ${createdList.length === 1 ? 'role' : 'roles'}.`, ...warnings].join(' '), warnings.length > 0);
    return { created: createdList };
  };

  const handleRenderExactWebp = async (pageIndex: number, signal: AbortSignal) => {
    const parsed = parseColorRoleSettings(draft);
    if (!parsed) throw new Error('Complete all role options before rendering WebP.');
    const res = await fetch(endpoint, {
      method: 'POST',
      credentials: 'same-origin',
      headers: { 'Content-Type': 'application/json', 'X-CSRF-Token': csrfToken ?? '' },
      body: JSON.stringify({ action: 'render-preview', settings: parsed, pageIndex }),
      signal,
    });
    const body = (await res.json().catch(() => null)) as { base64?: string; width?: number; height?: number; contentType?: string; pageIndex?: number; error?: string } | null;
    if (!res.ok || typeof body?.base64 !== 'string' || !body.base64 || body.contentType !== 'image/webp' ||
      body.pageIndex !== pageIndex || !Number.isInteger(body.width) || !Number.isInteger(body.height) ||
      body.width! <= 0 || body.height! <= 0 || body.width! > 2048 || body.height! > 4096) {
      throw new Error(body?.error ?? 'Could not render WebP preview.');
    }
    return {
      url: `data:image/webp;base64,${body.base64}`,
      width: body.width!,
      height: body.height!,
    };
  };

  const setColorHandoff = async (adopt: boolean) => {
    if (!selected || operation.current || !editable || !hasPublishedMessages) return;
    operation.current = true;
    setBusy(true);
    setError('');
    try {
      let next: ColorRoleGroup;
      if (fixture) {
        next = { ...selected, adoptedRoleIds: adopt ? selected.options.map(option => option.roleId) : [] };
        localStorage.setItem(storageKey, JSON.stringify((state?.groups ?? []).map(group => group.id === next.id ? next : group)));
      } else {
        const res = await fetch(endpoint, {
          method: 'POST', credentials: 'same-origin',
          headers: { 'Content-Type': 'application/json', 'X-CSRF-Token': csrfToken ?? '' },
          body: JSON.stringify({ action: 'adopt-colors', id: selected.id, revision: selected.revision, adopt }),
        });
        const value = await res.json().catch(() => null);
        if (!res.ok || !value?.group) throw new Error(value?.error ?? 'Could not update existing color handling.');
        next = readGroup(value.group);
      }
      setSelected(next);
      setDraft(prev => ({ ...prev, adoptedRoleIds: next.adoptedRoleIds }));
      setState(prev => prev ? { ...prev, groups: prev.groups.map(group => group.id === next.id ? next : group) } : prev);
      setNotice(adopt ? 'Existing colors can now be changed with this picker.' : 'Existing colors are protected again.');
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Could not update existing color handling.');
    } finally {
      operation.current = false;
      setBusy(false);
    }
  };

  const persist = async (action: 'save' | 'publish' | 'disable') => {
    if (operation.current || !editable || (action === 'publish' && publishBlockedReason) ||
      (action === 'save' && (hasPublishedMessages || inventoryBlockReason))) return;
    operation.current = true;
    setBusy(true);
    setError('');
    setNotice('');
    try {
      const settings = action === 'disable' ? null : parseColorRoleSettings(draft);
      if (action !== 'disable' && !settings) {
        throw new Error('Check the title, roles, and reaction emojis before saving.');
      }
      let nextGroup: ColorRoleGroup;
      let warnings: string[] = [];
      let controlsRemoved = true;

      if (fixture) {
        if (action === 'disable' && !selected) return;
        const base = settings ?? selected!;
        const allPages = paginateColorRoleOptions(base.options, base.transportMode, base.paletteStyle);
        const pages = (base.privatePaging || base.showAllCards ? allPages.slice(0, 1) : allPages).map((_p, idx) => ({
          pageIndex: idx,
          messageId: action === 'publish' ? selected?.pages[idx]?.messageId ?? `93000000000000010${idx}` : selected?.pages[idx]?.messageId ?? null,
          attachmentName: `color-palette-p${idx + 1}.webp`,
          contentHash: `fixture-${idx}`,
        }));
        nextGroup = {
          ...base,
          id: selected?.id ?? newKey(),
          revision: newKey(),
          styleHash: 'fixture-style',
          enabled: action === 'publish' || (action === 'save' && selected?.enabled === true),
          pages,
          updatedAt: Date.now(),
        };
        const updated = [...(state?.groups ?? []).filter((g) => g.id !== nextGroup.id), nextGroup];
        localStorage.setItem(storageKey, JSON.stringify(updated));
      } else {
        const res = await fetch(endpoint, {
          method: 'POST',
          credentials: 'same-origin',
          headers: { 'Content-Type': 'application/json', 'X-CSRF-Token': csrfToken ?? '' },
          body: JSON.stringify({
            action,
            id: selected?.id,
            revision: selected?.revision,
            settings,
          }),
        });
        const body = (await res.json().catch(() => null)) as {
          group?: ColorRoleGroup;
          warnings?: string[];
          controlsRemoved?: boolean;
          error?: string;
        } | null;
        if (!res.ok || !body?.group) {
          throw new Error(body?.error ?? 'Could not save color roles.');
        }
        nextGroup = readGroup(body.group);
        warnings = body.warnings ?? [];
        controlsRemoved = body.controlsRemoved === true;
      }

      openGroup(nextGroup);
      setState((prev) =>
        prev
          ? {
              ...prev,
              groups: [...prev.groups.filter((g) => g.id !== nextGroup.id), nextGroup],
            }
          : prev,
      );

      if (action === 'save') {
        setNotice('Draft saved.');
      } else if (action === 'disable') {
        setNotice(
          controlsRemoved
            ? 'Color picker paused and controls removed. Member roles were kept.'
            : 'Color picker paused. Some Discord controls could not be updated.',
          !controlsRemoved,
        );
      } else {
        const warningNote = warnings.length ? ` Warnings: ${warnings.join(' ')}` : '';
        setNotice(
          fixture
            ? 'Fixture preview published. Nothing was posted to Discord.'
            : `${hasPublishedMessages ? 'Discord messages updated.' : 'Color picker posted.'}${warningNote}`,
          warnings.length > 0,
        );
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not update color roles.');
    } finally {
      operation.current = false;
      setBusy(false);
    }
  };

  const editable = fixture || Boolean(csrfToken);
  const draftIssues = validateColorRoleDraft(draft);
  const pages = paginateColorRoleOptions(draft.options, draft.transportMode, draft.paletteStyle);
  const numberedButtons = draft.transportMode === 'buttons' && (draft.paletteStyle.buttonLabelMode === 'number' || draft.paletteStyle.buttonLabelMode === 'both');
  const hasPendingPublication = Boolean(selected?.pages.some(page => !page.messageId && page.contentHash.startsWith('pending:')));
  const hasPublishedMessages = hasPendingPublication || Boolean(selected?.pages.some(page => page.messageId));
  const selectedReactionBlocked = draft.transportMode === 'reactions' && Boolean(inventory && !inventory.reactionGatewayReady);

  const unassignableSelected = draft.options.filter(
    (opt) => opt.roleId && !inventoryRoles.some((r) => r.id === opt.roleId && r.assignable),
  );
  const noColorSelected = draft.options.filter((opt) => opt.colorHexSnapshot === null);
  const enhancedSelected = draft.options.filter(
    (opt) => opt.roleColorStyle === 'gradient' || opt.roleColorStyle === 'holographic',
  );

  const inventoryBlockReason = !inventory
    ? 'Discord channels and roles could not be verified. Refresh Discord lists to try again.'
    : draft.channelId && !inventory.channels.some((channel) => channel.id === draft.channelId)
      ? 'The selected channel is no longer available for posting.'
      : unassignableSelected.length
        ? `These roles are missing or cannot be assigned: ${unassignableSelected.map((role) => role.label).join(', ')}.`
        : null;
  const publishBlockedReason = !editable ? 'Sign in again before publishing.'
    : inventoryBlockReason
      ?? (!draft.channelId ? 'Choose a channel before publishing.' : null)
      ?? (!inventory?.canReadAuditLog ? 'Intendant needs View Audit Log in Discord before publishing.' : null)
      ?? (selectedReactionBlocked ? inventory?.reactionGatewayNote ?? 'The reaction receiver is unavailable.' : null)
      ?? draftIssues[0]
      ?? (!selected ? 'Save draft before publishing.' : null);

  const confirmPublishLabel = fixture ? 'Apply in fixture'
    : hasPendingPublication ? 'Check & recover'
    : hasPublishedMessages ? selected?.enabled ? 'Confirm update' : 'Confirm enable'
    : 'Post to Discord';
  const destinationName = inventory?.channels.find(channel => channel.id === draft.channelId)?.name;
  const deliveryMode = draft.transportMode === 'select' ? 'Dropdown' : draft.transportMode === 'buttons' ? 'Buttons' : 'Emoji reactions';
  const reviewSummary = [
    'Color Roles: ' + (draft.title.trim() || 'Untitled'),
    'Channel: ' + (destinationName ? '#' + destinationName : 'Not verified'),
    'Layout: ' + deliveryMode + ' / ' + pages.length + (pages.length === 1 ? ' page / ' : ' pages / ') +
      draft.options.length + (draft.options.length === 1 ? ' role' : ' roles'),
    ...(draft.showAllCards && pages.length > 1 ? ['Posts: one public panel showing all cards.'] : []),
    ...(draft.privatePaging && draft.transportMode !== 'reactions' && pages.length > 1 ? ['Posts: one public panel with private browsing.'] : []),
    'Deselect: ' + (draft.allowDeselect ? 'Allowed' : 'Disabled'),
    ...(hasPendingPublication ? ['An earlier post was unconfirmed. The update checks for that message first.'] : []),
    publishBlockedReason ? 'Blocked: ' + publishBlockedReason : 'Ready for review. No message was sent.',
  ].join('\n');

  const copyReview = async () => {
    try {
      await navigator.clipboard.writeText(reviewSummary);
      setReviewCopyStatus('Review copied.');
    } catch {
      setReviewCopyStatus('Could not copy. You can select the review text.');
    }
  };

  const selectedRoleIds = useMemo(() => new Set(draft.options.map(option => option.roleId)), [draft.options]);
  const filteredRoles = useMemo(() => {
    const terms = roleSearch.normalize('NFKC').trim().toLowerCase().split(/\s+/).filter(Boolean);
    return inventoryRoles.filter(role => {
      if (roleFilter === 'available' && (!role.assignable || selectedRoleIds.has(role.id))) return false;
      if (roleFilter === 'colored' && !role.colorHex) return false;
      const text = [
        role.name, role.id, describeRoleColorHonesty(role.colorHex, role.roleColorStyle),
      ].join(' ').normalize('NFKC').toLowerCase();
      return terms.every(term => text.includes(term));
    }).sort((left, right) => {
      if (roleSort === 'discord') return right.position - left.position;
      const alphabetical = () => left.name.localeCompare(right.name, undefined, { numeric: true, sensitivity: 'base' });
      if (roleSort === 'color') {
        return Number(Boolean(right.colorHex)) - Number(Boolean(left.colorHex)) ||
          (left.colorHex ?? '').localeCompare(right.colorHex ?? '') || alphabetical();
      }
      return alphabetical() || right.position - left.position;
    });
  }, [inventoryRoles, roleFilter, roleSearch, roleSort, selectedRoleIds]);

  const availableMatches = filteredRoles.filter(role => role.assignable && !selectedRoleIds.has(role.id));
  const groups = state?.groups ?? [];
  const adoptedCount = selected?.adoptedRoleIds?.length ?? 0;
  const perPage = colorRolePageCapacity(draft.transportMode, draft.paletteStyle);

  if (!state && !error) {
    return <div aria-busy="true" aria-label="Loading color roles"><Skeleton className="h-64 w-full" /></div>;
  }

  const preview = <ColorRolesPreview settings={draft} inventoryRoles={inventoryRoles} guildId={guildId}
    pageIds={selected?.pages} fixture={fixture} onRenderWebp={editable && inventory && !busy ? handleRenderExactWebp : undefined} />;

  return (
    <section className="space-y-4 pb-16 lg:pb-0" aria-labelledby="color-roles-heading">
      <header className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 id="color-roles-heading" className="text-xl font-semibold">
            Color Roles
          </h2>
          <p className="text-sm text-muted-foreground">
            Members pick a display name color from an ordered palette image.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {selected && hasPublishedMessages && <AlertDialog>
            <AlertDialogTrigger asChild>
              <Button type="button" variant="outline" disabled={!editable || busy}>Existing colors{adoptedCount ? ' (' + adoptedCount + ' managed)' : ''}</Button>
            </AlertDialogTrigger>
            <AlertDialogContent>
              <AlertDialogHeader>
                <AlertDialogTitle>Existing color roles</AlertDialogTitle>
                <AlertDialogDescription>
                  Let this picker replace its {selected.options.length} published color roles, including colors assigned by another bot or staff. Member roles change only when they pick or clear a color. Other roles stay untouched.
                </AlertDialogDescription>
              </AlertDialogHeader>
              <AlertDialogFooter>
                <AlertDialogCancel>Cancel</AlertDialogCancel>
                {adoptedCount > 0 && <AlertDialogAction variant="outline" onClick={() => void setColorHandoff(false)}>Stop managing existing colors</AlertDialogAction>}
                <AlertDialogAction onClick={() => void setColorHandoff(true)}>Manage published colors</AlertDialogAction>
              </AlertDialogFooter>
            </AlertDialogContent>
          </AlertDialog>}
          {selected && <Button type="button" variant="outline" disabled={!editable || busy} onClick={duplicatePalette}>Duplicate palette</Button>}
          <Button type="button" variant="outline" disabled={!state || busy} onClick={() => openGroup(null)}>
            New color set
          </Button>
        </div>
      </header>

      {error && (
        <Alert variant="destructive">
          <AlertDescription className="flex flex-wrap items-center justify-between gap-2">
            <span>{error}</span>
            {!state && (
              <Button type="button" size="sm" variant="outline" onClick={() => { setError(''); setRefreshCount((c) => c + 1); }}>
                Retry
              </Button>
            )}
          </AlertDescription>
        </Alert>
      )}
      {notice && (
        <p role="status" className="text-sm text-muted-foreground">
          {notice}
        </p>
      )}

      {state && (
        <div className="space-y-4">
          <Dialog open={mobilePreviewOpen} onOpenChange={setMobilePreviewOpen}>
            <DialogTrigger asChild>
              <Button type="button" variant="secondary" className="fixed right-4 bottom-[max(1rem,env(safe-area-inset-bottom))] z-30 shadow-md lg:hidden">
                Preview
              </Button>
            </DialogTrigger>
            <DialogContent aria-describedby={undefined} className="max-h-[calc(100dvh-2rem)] gap-2 overflow-y-auto overscroll-contain p-3 sm:max-w-lg">
              <DialogTitle className="sr-only">Color Roles preview</DialogTitle>
              <div className="pt-8">{preview}</div>
            </DialogContent>
          </Dialog>
          {groups.length > 0 && (
            <div className="flex flex-wrap items-center gap-2" aria-label="Saved color sets">
              {groups.map((g) => (
                <Button
                  key={g.id}
                  type="button"
                  size="sm"
                  variant={selected?.id === g.id ? 'secondary' : 'outline'}
                  className="h-auto gap-2 py-1.5"
                  aria-pressed={selected?.id === g.id}
                  disabled={busy}
                  onClick={() => openGroup(g)}
                >
                  <span className="max-w-[14rem] truncate">{g.title}</span>
                  <Badge variant="outline">
                    {g.enabled ? 'Live' : g.pages.some((p) => p.messageId) ? 'Paused' : 'Draft'}
                  </Badge>
                </Button>
              ))}
            </div>
          )}

          <div className="grid grid-cols-1 items-start gap-4 lg:grid-cols-[minmax(0,1.2fr)_minmax(0,1fr)]">
            <div className="order-first min-w-0 lg:order-last lg:sticky lg:top-4">
              {preview}
            </div>

            <fieldset disabled={busy} className="min-w-0 space-y-4">
              <Card className="min-w-0">
                <CardHeader>
                  <CardTitle className="text-base">{selected ? 'Edit color message' : 'Message & channel'}</CardTitle>
                </CardHeader>
                <CardContent className="space-y-3">
                  <DiscordChannelPicker
                    id="cr-channel"
                    label="Channel"
                    placeholder="Choose a channel for publishing"
                    value={draft.channelId}
                    choices={inventory?.channels ?? []}
                    unavailableLabel="Previously selected channel (unavailable)"
                    onChange={(val) => updateDraft('channelId', val)}
                    disabled={hasPublishedMessages}
                  />
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <p className="text-xs text-muted-foreground">{hasPublishedMessages
                      ? 'Posted pages stay in their original channel.'
                      : 'You can save now and pick a channel later.'}</p>
                    <div className="flex flex-wrap gap-1">
                      {!hasPublishedMessages && draft.channelId && <Button type="button" size="sm" variant="ghost" onClick={() => updateDraft('channelId', '')}>Clear channel</Button>}
                      <Button type="button" size="sm" variant="ghost" onClick={() => void refreshInventory(false)}>Refresh Discord lists</Button>
                    </div>
                  </div>

                  <div className="space-y-1.5">
                    <Label htmlFor="cr-title">Message title</Label>
                    <Input
                      id="cr-title"
                      value={draft.title}
                      maxLength={100}
                      onChange={(e) => updateDraft('title', e.target.value)}
                    />
                  </div>

                  <div className="space-y-1.5">
                    <Label htmlFor="cr-description">Message text</Label>
                    <Textarea
                      id="cr-description"
                      value={draft.description}
                      maxLength={1500}
                      rows={3}
                      onChange={(e) => updateDraft('description', e.target.value)}
                    />
                  </div>

                  <div className="space-y-1.5">
                    <Label id="cr-mode-label">Picker mode</Label>
                    <RadioGroup className="grid-cols-1 gap-2 sm:grid-cols-3" aria-labelledby="cr-mode-label"
                      value={draft.transportMode} onValueChange={(value) => setDraft(prev => ({ ...prev, transportMode: value as ColorTransportMode,
                        ...(value !== 'select' ? { showAllCards: undefined } : {}),
                        ...(value !== 'select' && prev.paletteStyle.artworkShape === 'single' ? { paletteStyle: { ...prev.paletteStyle, artworkShape: 'channel' } }
                          : value === 'buttons' && prev.paletteStyle.colorsPerPage === '25' ? { paletteStyle: { ...prev.paletteStyle, colorsPerPage: '20' } } : {}),
                      }))}>
                      {(
                        [
                          { id: 'buttons', label: 'Buttons', limit: '20 / page' },
                          { id: 'select', label: 'Dropdown', limit: '25 / page' },
                          { id: 'reactions', label: 'Emoji reactions', limit: '20 / page' },
                        ] as const
                      ).map((mode) => (
                        <Label htmlFor={`cr-mode-${mode.id}`} key={mode.id}
                          className="flex cursor-pointer items-start gap-2 rounded-md border px-3 py-2">
                          <RadioGroupItem value={mode.id} id={`cr-mode-${mode.id}`} />
                          <span className="flex min-w-0 flex-col gap-1">
                            <span className="text-xs font-semibold">{mode.label}</span>
                            <span className="text-[11px] text-muted-foreground">{mode.limit}</span>
                          </span>
                        </Label>
                      ))}
                    </RadioGroup>
                  </div>

                  {selectedReactionBlocked && (
                    <Alert variant="destructive">
                      <AlertDescription>{inventory?.reactionGatewayNote}</AlertDescription>
                    </Alert>
                  )}

                  <div className="flex items-center justify-between gap-3 rounded-md border p-3">
                    <div className="space-y-0.5">
                      <Label htmlFor="cr-allow-deselect">Allow deselect</Label>
                      <p className="text-xs text-muted-foreground">
                        Single-choice switching is always active. Off prevents members from removing their color once chosen.
                      </p>
                    </div>
                    <Switch
                      id="cr-allow-deselect"
                      checked={draft.allowDeselect}
                      onCheckedChange={(val) => updateDraft('allowDeselect', val)}
                    />
                  </div>
                </CardContent>
              </Card>

              <Card className="min-w-0">
                <CardHeader className="flex flex-row flex-wrap items-center justify-between gap-2 space-y-0">
                  <div>
                    <CardTitle className="text-base">
                      Color roles ({draft.options.length}/{maximumOptions})
                    </CardTitle>
                    <p className="text-xs text-muted-foreground">
                      Reordering the palette does not change Discord role positions.
                    </p>
                  </div>
                  <div className="flex flex-wrap items-center gap-2">
                    <Button type="button" size="sm" variant="outline" disabled={busy} onClick={() => void refreshInventory(true)}>
                      Refresh colors
                    </Button>
                  </div>
                </CardHeader>
                <CardContent className="space-y-4">
                  {driftItems.length > 0 && (
                    <Alert>
                      <AlertDescription className="text-xs">
                        Color changes detected in Discord: {driftItems.map((d) => `${d.label} (${d.previousHex ?? 'none'} → ${d.currentHex ?? 'none'})`).join(', ')}.
                      </AlertDescription>
                    </Alert>
                  )}

                  <div className="space-y-2">
                    <Label htmlFor="cr-role-search">Add existing Discord roles</Label>
                    <Input
                      id="cr-role-search"
                      type="search"
                      placeholder="Search by role name, hex, or ID"
                      value={roleSearch}
                      onChange={(e) => setRoleSearch(e.target.value)}
                    />
                    <div className="grid gap-2 sm:grid-cols-2">
                      <div className="space-y-1">
                        <Label htmlFor="cr-role-sort" className="text-xs">Sort roles</Label>
                        <select id="cr-role-sort" value={roleSort} onChange={e => setRoleSort(e.target.value)}
                          className="h-8 w-full rounded-md border border-input bg-background px-2 text-sm focus-visible:ring-2 focus-visible:ring-ring">
                          <option value="discord">Discord order</option>
                          <option value="name">Name A–Z</option>
                          <option value="color">Color hex</option>
                        </select>
                      </div>
                      <div className="space-y-1">
                        <Label htmlFor="cr-role-filter" className="text-xs">Show roles</Label>
                        <select id="cr-role-filter" value={roleFilter} onChange={e => setRoleFilter(e.target.value)}
                          className="h-8 w-full rounded-md border border-input bg-background px-2 text-sm focus-visible:ring-2 focus-visible:ring-ring">
                          <option value="all">All roles</option>
                          <option value="available">Available to add</option>
                          <option value="colored">With a color</option>
                        </select>
                      </div>
                    </div>
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <p role="status" className="text-xs text-muted-foreground">{filteredRoles.length} of {inventoryRoles.length} roles</p>
                      {roleSearch.trim() && availableMatches.length > 1 && availableMatches.length <= maximumOptions - draft.options.length && (
                        <Button type="button" size="sm" variant="outline" onClick={() => { addExistingRoles(availableMatches); document.getElementById('cr-role-search')?.focus(); }}>
                          Add {availableMatches.length} matching roles
                        </Button>
                      )}
                    </div>
                    <div role="group" aria-label="Matching Discord roles" className="max-h-56 space-y-1 overflow-y-auto rounded-md border p-1.5">
                      {filteredRoles.length === 0 ? (
                        <p className="p-2 text-xs text-muted-foreground">No matching roles found.</p>
                      ) : (
                        filteredRoles.map((role) => {
                          const alreadyAdded = selectedRoleIds.has(role.id);
                          return (
                            <div key={role.id} className="flex items-center justify-between gap-2 rounded px-2 py-1.5 hover:bg-muted/50">
                              <div className="flex min-w-0 items-center gap-2">
                                <span
                                  className="size-4 shrink-0 rounded border"
                                  style={
                                    role.colorHex
                                      ? { backgroundColor: role.colorHex }
                                      : {
                                          backgroundImage:
                                            'repeating-linear-gradient(135deg, #6b7280 0 3px, #4b5563 3px 6px)',
                                        }
                                  }
                                />
                                <div className="min-w-0">
                                  <p className="truncate text-sm font-medium">{role.name}</p>
                                  <p className="truncate text-xs text-muted-foreground">
                                    pos {role.position} · {describeRoleColorHonesty(role.colorHex, role.roleColorStyle)}
                                    {!role.assignable && role.blockedReason ? ` · ${role.blockedReason}` : ''}
                                  </p>
                                </div>
                              </div>
                              <Button
                                type="button"
                                size="sm"
                                variant="outline"
                                aria-label={alreadyAdded ? role.name + ' added' : role.assignable ? 'Add ' + role.name : role.name + ' blocked'}
                                disabled={alreadyAdded || !role.assignable || busy}
                                onClick={() => addExistingRoles([role])}
                              >
                                {alreadyAdded ? 'Added' : role.assignable ? 'Add' : 'Blocked'}
                              </Button>
                            </div>
                          );
                        })
                      )}
                    </div>
                  </div>
                  <div className="flex flex-wrap items-center justify-between gap-2 border-y py-3">
                    <Button asChild size="sm" variant="ghost">
                      <a href={buildDashboardPath({ guildId, tab: 'server-operations', query: { ops: 'order' } })}
                        target="_blank" rel="noopener">Reorder Discord roles</a>
                    </Button>
                    <ColorRolePresetDialog
                      existingRoles={inventoryRoles}
                      placementAnchors={inventory?.placementAnchors}
                      remainingSlots={Math.max(0, maximumOptions - draft.options.length)}
                      disabled={!editable || !inventory || draft.options.length >= maximumOptions}
                      busy={busy}
                      onConfirmCreate={handleCreateRoles}
                    />
                  </div>

                  {draft.options.length > 0 && (
                    <div className="space-y-2">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <span className="text-xs font-medium text-muted-foreground">
                          Panel order ({pages.length} {pages.length === 1 ? 'page' : 'pages'}, up to {perPage} per page)
                        </span>
                        <div className="flex flex-wrap items-center gap-1">
                          <Button type="button" size="sm" variant="ghost" onClick={resetToDiscordOrder} disabled={!inventory || draft.options.length < 2}>
                            Reset to Discord order
                          </Button>
                          {customOrder && <Button type="button" size="sm" variant="ghost" onClick={undoDiscordOrder}>Undo order reset</Button>}
                        </div>
                      </div>
                      <ul className="space-y-2" aria-label="Selected color roles">
                        {draft.options.map((opt, idx) => {
                          const liveRole = inventoryRoles.find((r) => r.id === opt.roleId);
                          const dupEmoji =
                            draft.transportMode === 'reactions' &&
                            opt.emoji &&
                            draft.options.filter(
                              (other) => other.emoji && reactionEmojiKey(other.emoji) === reactionEmojiKey(opt.emoji!),
                            ).length > 1;
                          const missingEmoji = draft.transportMode === 'reactions' && (!opt.emoji || !reactionEmojiKey(opt.emoji));
                          return (
                            <li
                              key={opt.roleId}
                              draggable
                              onDragStart={() => setDragIndex(idx)}
                              onDragEnd={() => setDragIndex(null)}
                              onDragOver={(e) => e.preventDefault()}
                              onDrop={() => {
                                if (dragIndex === null || dragIndex === idx || !draft.options[dragIndex]) return;
                                const copy = [...draft.options];
                                const [moved] = copy.splice(dragIndex, 1);
                                copy.splice(idx, 0, moved);
                                updateDraft('options', copy);
                                setDragIndex(null);
                              }}
                              className="space-y-1.5 rounded-md border p-2.5"
                            >
                              <div className="flex flex-wrap items-center gap-2">
                                <span className="w-5 shrink-0 font-mono text-xs text-muted-foreground">{idx + 1}.</span>
                                <span
                                  aria-label={describeRoleColorHonesty(opt.colorHexSnapshot, opt.roleColorStyle)}
                                  className="size-5 shrink-0 rounded border"
                                  style={
                                    opt.colorHexSnapshot
                                      ? { backgroundColor: opt.colorHexSnapshot }
                                      : {
                                          backgroundImage:
                                            'repeating-linear-gradient(135deg, #6b7280 0 3px, #4b5563 3px 6px)',
                                        }
                                  }
                                />
                                <Input
                                  value={opt.label}
                                  maxLength={80}
                                  aria-label={`Label for ${liveRole?.name ?? opt.label}`}
                                  className="min-w-[8rem] flex-1"
                                  onChange={(e) =>
                                    updateDraft(
                                      'options',
                                      draft.options.map((entry, i) => (i === idx ? { ...entry, label: e.target.value } : entry)),
                                    )
                                  }
                                />
                                <Input
                                  value={opt.emoji ?? ''}
                                  maxLength={20}
                                  placeholder={draft.transportMode === 'reactions' ? 'Emoji *' : 'Emoji'}
                                  aria-label={`Emoji for ${opt.label || idx + 1}`}
                                  className="w-20"
                                  onChange={(e) =>
                                    updateDraft(
                                      'options',
                                      draft.options.map((entry, i) =>
                                        i === idx ? { ...entry, emoji: e.target.value } : entry,
                                      ),
                                    )
                                  }
                                />
                                <div className="flex items-center gap-1">
                                  <Button
                                    type="button"
                                    size="sm"
                                    variant="ghost"
                                    aria-label={`Move ${opt.label || idx + 1} up`}
                                    disabled={idx === 0}
                                    onClick={() => moveOption(idx, -1)}
                                  >
                                    ↑
                                  </Button>
                                  <Button
                                    type="button"
                                    size="sm"
                                    variant="ghost"
                                    aria-label={`Move ${opt.label || idx + 1} down`}
                                    disabled={idx === draft.options.length - 1}
                                    onClick={() => moveOption(idx, 1)}
                                  >
                                    ↓
                                  </Button>
                                  <Button
                                    type="button"
                                    size="sm"
                                    variant="ghost"
                                    aria-label={`Remove ${opt.label || idx + 1}`}
                                    onClick={() => updateDraft('options', draft.options.filter((_, i) => i !== idx))}
                                  >
                                    Remove
                                  </Button>
                                </div>
                              </div>
                              <div className="flex flex-wrap items-center gap-2 pl-7 text-xs text-muted-foreground">
                                <span className="font-mono">
                                  {describeRoleColorHonesty(opt.colorHexSnapshot, opt.roleColorStyle)}
                                </span>
                                {liveRole && <span>· @{liveRole.name} (pos {liveRole.position})</span>}
                                {liveRole && !liveRole.assignable && (
                                  <span className="text-destructive">· {liveRole.blockedReason}</span>
                                )}
                                {missingEmoji && <span className="text-destructive">· Emoji required in reaction mode</span>}
                                {dupEmoji && <span className="text-destructive">· Duplicate emoji</span>}
                              </div>
                            </li>
                          );
                        })}
                      </ul>
                    </div>
                  )}

                </CardContent>
              </Card>

              <Card className="min-w-0">
                <CardHeader>
                  <CardTitle className="text-base">Palette image style</CardTitle>
                </CardHeader>
                <CardContent className="grid gap-3 sm:grid-cols-3">
                  <div className="space-y-1.5">
                    <Label htmlFor="cr-columns">Columns</Label>
                    <Select
                      value={String(draft.paletteStyle.columns)}
                      onValueChange={(val) =>
                        updateStyle('columns', (val === 'auto' ? 'auto' : Number(val)) as ColorPaletteColumns)
                      }
                    >
                      <SelectTrigger id="cr-columns"><SelectValue /></SelectTrigger>
                      <SelectContent>
                        <SelectItem value="auto">Auto</SelectItem>
                        <SelectItem value="1">1 column</SelectItem>
                        <SelectItem value="2">2 columns</SelectItem>
                        <SelectItem value="3">3 columns</SelectItem>
                        <SelectItem value="4">4 columns</SelectItem>
                      </SelectContent>
                    </Select>
                  </div>
                  {draft.paletteStyle.artworkShape !== 'single' && <div className="space-y-1.5">
                    <Label htmlFor="cr-artwork-shape">Card shape</Label>
                    <Select value={draft.paletteStyle.artworkShape ?? 'standard'} onValueChange={value => updateStyle('artworkShape', value as 'standard' | 'tall' | 'channel')}>
                      <SelectTrigger id="cr-artwork-shape"><SelectValue /></SelectTrigger>
                      <SelectContent>
                        <SelectItem value="channel">Consistent Discord width</SelectItem>
                        <SelectItem value="tall">Taller card</SelectItem>
                        <SelectItem value="standard">Standard</SelectItem>
                      </SelectContent>
                    </Select>
                    {draft.paletteStyle.artworkShape === 'channel' && <p className="text-xs text-muted-foreground">Fits more evenly in Discord. Uses up to {perPage} colors per card to keep images from narrowing.</p>}
                  </div>}
                  <div className="space-y-1.5">
                    <Label htmlFor="cr-density">Spacing</Label>
                    <Select
                      value={draft.paletteStyle.density}
                      onValueChange={(val) => updateStyle('density', val as ColorPaletteDensity)}
                    >
                      <SelectTrigger id="cr-density"><SelectValue /></SelectTrigger>
                      <SelectContent>
                        <SelectItem value="comfortable">Comfortable</SelectItem>
                        <SelectItem value="compact">Compact</SelectItem>
                      </SelectContent>
                    </Select>
                  </div>
                  <div className="space-y-1.5">
                    <Label htmlFor="cr-backplate">Backplate</Label>
                    <Select
                      value={draft.paletteStyle.backplateTone}
                      onValueChange={(val) => updateStyle('backplateTone', val as ColorBackplateTone)}
                    >
                      <SelectTrigger id="cr-backplate"><SelectValue /></SelectTrigger>
                      <SelectContent>
                        <SelectItem value="charcoal">Charcoal</SelectItem>
                        <SelectItem value="slate">Slate</SelectItem>
                        <SelectItem value="light">Light</SelectItem>
                      </SelectContent>
                    </Select>
                  </div>

                  {draft.transportMode !== 'reactions' && (
                    <div className="space-y-1.5">
                      <Label htmlFor="cr-page-size">Colors per page</Label>
                      <Select value={draft.paletteStyle.artworkShape === 'single' ? '25' : draft.paletteStyle.colorsPerPage ?? 'auto'}
                        disabled={draft.paletteStyle.artworkShape === 'single'}
                        onValueChange={value => updateStyle('colorsPerPage', value as ColorPalettePageSize)}>
                        <SelectTrigger id="cr-page-size"><SelectValue /></SelectTrigger>
                        <SelectContent>
                          <SelectItem value="auto">Automatic</SelectItem>
                          <SelectItem value="10">10 colors</SelectItem>
                          <SelectItem value="12">12 colors</SelectItem>
                          <SelectItem value="15">15 colors</SelectItem>
                          <SelectItem value="20">20 colors</SelectItem>
                          {draft.transportMode === 'select' && <SelectItem value="25">25 colors</SelectItem>}
                        </SelectContent>
                      </Select>
                      <div className="flex items-center gap-2 pt-1">
                        <Switch id="cr-balance-rows" checked={draft.paletteStyle.balanceRows ?? false} onCheckedChange={enabled => updateStyle('balanceRows', enabled)} />
                        <Label htmlFor="cr-balance-rows">Fill rows</Label>
                      </div>
                      {draft.paletteStyle.balanceRows && <p className="text-xs text-muted-foreground">Uses up to {perPage} colors per card. Centers the last row if it isn’t full.</p>}
                    </div>
                  )}
                  {draft.transportMode !== 'reactions' && (
                    <div className="space-y-1.5">
                      <Label htmlFor="cr-post-layout">Discord post layout</Label>
                      <Select value={draft.paletteStyle.artworkShape === 'single' ? 'single' : draft.showAllCards ? 'all' : draft.privatePaging ? 'one' : 'multiple'} onValueChange={value => setDraft(prev => ({ ...prev,
                        privatePaging: value === 'one' ? true : undefined,
                        showAllCards: value === 'all' ? true : undefined,
                        transportMode: value === 'all' || value === 'single' ? 'select' : prev.transportMode,
                        paletteStyle: { ...prev.paletteStyle, artworkShape: value === 'single' ? 'single' : prev.paletteStyle.artworkShape === 'single' ? 'channel' : prev.paletteStyle.artworkShape },
                      }))}>
                        <SelectTrigger id="cr-post-layout"><SelectValue /></SelectTrigger>
                        <SelectContent>
                          <SelectItem value="single">One image and dropdown</SelectItem>
                          <SelectItem value="one">One post with private pages</SelectItem>
                          <SelectItem value="all">Show all cards in one post</SelectItem>
                          <SelectItem value="multiple">One post per page</SelectItem>
                        </SelectContent>
                      </Select>
                      {draft.paletteStyle.artworkShape === 'single' && <p className="text-xs text-muted-foreground">All colors in one image and dropdown. Maximum 25 colors.</p>}
                      {draft.showAllCards && <p className="text-xs text-muted-foreground">Uses one dropdown per card.</p>}
                    </div>
                  )}
                  {draft.transportMode === 'buttons' && (
                    <div className="space-y-1.5">
                      <Label htmlFor="cr-button-labels">Button labels</Label>
                      <Select value={draft.paletteStyle.buttonLabelMode ?? (draft.paletteStyle.showNumbers ? 'both' : 'name')}
                        onValueChange={value => updateStyle('buttonLabelMode', value as 'name' | 'number' | 'both')}>
                        <SelectTrigger id="cr-button-labels"><SelectValue /></SelectTrigger>
                        <SelectContent>
                          <SelectItem value="number">Numbers only</SelectItem>
                          <SelectItem value="name">Role names only</SelectItem>
                          <SelectItem value="both">Numbers and names</SelectItem>
                        </SelectContent>
                      </Select>
                    </div>
                  )}
                  <div className="space-y-1.5">
                    <Label htmlFor="cr-swatch-style">Swatches</Label>
                    <Select value={draft.paletteStyle.swatchAppearance ?? 'chip'}
                      onValueChange={value => updateStyle('swatchAppearance', value as 'chip' | 'filled')}>
                      <SelectTrigger id="cr-swatch-style"><SelectValue /></SelectTrigger>
                      <SelectContent>
                        <SelectItem value="chip">Color chip</SelectItem>
                        <SelectItem value="filled">Filled tile</SelectItem>
                      </SelectContent>
                    </Select>
                  </div>

                  <div className="flex flex-wrap items-center gap-x-4 gap-y-2 sm:col-span-3">
                    <div className="flex items-center gap-2">
                      <Checkbox
                        id="cr-show-numbers"
                        checked={numberedButtons || draft.paletteStyle.showNumbers}
                        disabled={numberedButtons}
                        onCheckedChange={(v) => updateStyle('showNumbers', v === true)}
                      />
                      <Label htmlFor="cr-show-numbers">{numberedButtons ? 'Swatch numbers required for numbered buttons' : 'Show swatch numbers'}</Label>
                    </div>
                    <div className="flex items-center gap-2">
                      <Checkbox
                        id="cr-show-hex"
                        checked={draft.paletteStyle.showHex}
                        onCheckedChange={(v) => updateStyle('showHex', v === true)}
                      />
                      <Label htmlFor="cr-show-hex">Show hex codes</Label>
                    </div>
                  </div>
                </CardContent>
              </Card>

              <div className="flex flex-wrap items-center gap-2">
                {!hasPublishedMessages && (
                  <Button
                    type="button"
                    variant={selected ? 'outline' : 'default'}
                    disabled={!editable || draftIssues.length > 0 || busy || Boolean(inventoryBlockReason)}
                    onClick={() => void persist('save')}
                  >
                    Save draft
                  </Button>
                )}

                <AlertDialog onOpenChange={open => { if (open) setReviewCopyStatus(''); }}>
                  <AlertDialogTrigger asChild>
                    <Button type="button" variant={selected ? 'default' : 'outline'} disabled={busy}>
                      {hasPendingPublication ? 'Review & recover' : hasPublishedMessages ? (selected?.enabled ? 'Update Discord messages' : 'Enable picker') : 'Review & publish'}
                    </Button>
                  </AlertDialogTrigger>
                  <AlertDialogContent className="max-h-[min(85dvh,44rem)] max-w-[calc(100vw-2rem)] overflow-y-auto sm:max-w-lg">
                    <AlertDialogHeader>
                      <AlertDialogTitle>Review color picker publication</AlertDialogTitle>
                      <AlertDialogDescription>
                        {fixture
                          ? 'Fixture preview checks permissions locally without posting to Discord.'
                          : 'Intendant verifies Discord channel access, assignable roles, and audit log access before posting.'}
                      </AlertDialogDescription>
                    </AlertDialogHeader>

                    <div className="space-y-2 text-sm">
                      <p><strong>Channel:</strong> {destinationName ? '#' + destinationName : 'Not verified'}</p>
                      <p>
                        <strong>Pages:</strong> {pages.length} ({draft.options.length} color {draft.options.length === 1 ? 'role' : 'roles'} · {deliveryMode})
                      </p>
                      <p>
                        <strong>Deselect:</strong> {draft.allowDeselect ? 'Allowed' : 'Disabled (switch only)'}
                      </p>
                      {draft.showAllCards && pages.length > 1 && <p>All cards appear in one post. Updating uses the first post and removes extra Intendant posts.</p>}
                      {draft.privatePaging && draft.transportMode !== 'reactions' && pages.length > 1 && <p>Members select Browse colors to page privately. Updating a multi-post panel edits its first post and removes the extra Intendant posts.</p>}
                      {hasPendingPublication && <p className="text-muted-foreground">Discord did not confirm an earlier post. Recovery checks for the existing message before sending.</p>}
                      {noColorSelected.length > 0 && (
                        <p className="text-xs text-muted-foreground">
                          {noColorSelected.length} selected role(s) have no color set in Discord and will show a “No color” swatch.
                        </p>
                      )}
                      {enhancedSelected.length > 0 && (
                        <p className="text-xs text-muted-foreground">
                          Gradient/holographic roles keep their Discord enhanced styling; the palette card shows their base color.
                        </p>
                      )}
                      {publishBlockedReason && (
                        <Alert variant="destructive">
                          <AlertDescription>{publishBlockedReason}</AlertDescription>
                        </Alert>
                      )}
                    </div>

                    <div className="flex flex-wrap items-center gap-2">
                      <Button type="button" size="sm" variant="outline" onClick={() => void copyReview()}>Copy review</Button>
                      {reviewCopyStatus && <p role="status" className="text-xs text-muted-foreground">{reviewCopyStatus}</p>}
                    </div>

                    <AlertDialogFooter>
                      <AlertDialogCancel>Back</AlertDialogCancel>
                      <AlertDialogAction
                        disabled={Boolean(publishBlockedReason) || busy}
                        onClick={() => {
                          if (!publishBlockedReason && !busy) void persist('publish');
                        }}
                      >
                        {confirmPublishLabel}
                      </AlertDialogAction>
                    </AlertDialogFooter>
                  </AlertDialogContent>
                </AlertDialog>

                {selected?.enabled && (
                  <AlertDialog>
                    <AlertDialogTrigger asChild>
                      <Button type="button" variant="outline" disabled={!editable || busy}>Disable picker</Button>
                    </AlertDialogTrigger>
                    <AlertDialogContent>
                      <AlertDialogHeader>
                        <AlertDialogTitle>Disable this color picker?</AlertDialogTitle>
                        <AlertDialogDescription>Members will keep their current roles. The posted picker will stop accepting new choices.</AlertDialogDescription>
                      </AlertDialogHeader>
                      <AlertDialogFooter>
                        <AlertDialogCancel>Keep enabled</AlertDialogCancel>
                        <AlertDialogAction onClick={() => void persist('disable')}>Disable picker</AlertDialogAction>
                      </AlertDialogFooter>
                    </AlertDialogContent>
                  </AlertDialog>
                )}
              </div>
            </fieldset>
          </div>
        </div>
      )}
    </section>
  );
}
