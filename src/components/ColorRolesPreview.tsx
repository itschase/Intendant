import { useEffect, useRef, useState } from 'react';
import {
  buildColorRolePageMessage,
  colorPageAttachmentName,
  colorRoleButtonLabel,
  describeRoleColorHonesty,
  paginateColorRoleOptions,
  planColorRoleReaction,
  planColorRoleSelection,
  showColorRoleNumbers,
  type ColorRoleGroupSettings,
  type ColorRoleInventoryRole,
} from '../../shared/color-roles';
import { colorPaletteInk, colorPaletteLayout } from '../../shared/color-palette-layout';
import { reactionEmojiKey } from '../../shared/reaction-role-events';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Dialog, DialogContent, DialogTitle, DialogTrigger } from '@/components/ui/dialog';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';

type Props = {
  settings: ColorRoleGroupSettings;
  inventoryRoles: readonly ColorRoleInventoryRole[];
  guildId: string;
  pageIds?: Array<{ pageIndex: number; messageId: string | null }>;
  fixture: boolean;
  onRenderWebp?: (pageIndex: number, signal: AbortSignal) => Promise<{ url: string; width: number; height: number }>;
};

const BACKPLATE_STYLES = {
  charcoal: {
    frame: 'bg-[#18191d] border-[#3a3d48] text-[#f4f5f8]',
    card: 'bg-[#23252c] border-[#3a3d48]',
    muted: 'text-[#a8afbc]',
    badge: 'bg-[#32353f] text-[#e8ecf4]',
  },
  slate: {
    frame: 'bg-[#1c222c] border-[#444f62] text-[#f4f6fa]',
    card: 'bg-[#29313f] border-[#444f62]',
    muted: 'text-[#b0bbce]',
    badge: 'bg-[#384254] text-[#eaf0f8]',
  },
  light: {
    frame: 'bg-[#f3f5f8] border-[#d4d9e2] text-[#16181e]',
    card: 'bg-white border-[#d4d9e2]',
    muted: 'text-[#5e6676]',
    badge: 'bg-[#e8ebf2] text-[#242832]',
  },
} as const;

export function ColorRolesPreview({ settings, inventoryRoles, guildId, pageIds, fixture, onRenderWebp }: Props) {
  const [phoneWidth, setPhoneWidth] = useState(false);
  const [activePage, setActivePage] = useState(0);
  const [simulatedRoles, setSimulatedRoles] = useState<string[]>([]);
  const [simStatus, setSimStatus] = useState<string>('');
  type RenderResult = { url: string; width: number; height: number };
  const [webp, setWebp] = useState<{
    settings: ColorRoleGroupSettings; pageIndex: number; result?: RenderResult; error?: string;
  } | null>(null);
  const renderRequest = useRef<AbortController | null>(null);

  const pages = paginateColorRoleOptions(settings.options, settings.transportMode, settings.paletteStyle);
  const safePageIndex = pages.length ? Math.min(activePage, pages.length - 1) : 0;
  const page = pages[safePageIndex];
  const currentWebp = webp?.settings === settings && webp.pageIndex === safePageIndex ? webp : null;
  const webpPreview = currentWebp?.result;
  const webpError = currentWebp?.error;
  const renderingWebp = currentWebp !== null && !webpPreview && !webpError;

  useEffect(() => () => {
    renderRequest.current?.abort();
    renderRequest.current = null;
  }, [settings, safePageIndex]);
  const paletteTone = BACKPLATE_STYLES[settings.paletteStyle.backplateTone];

  const resolvedAccent = settings.paletteStyle.accentColorHex
    ?? page?.options.find((o) => o.colorHexSnapshot)?.colorHexSnapshot
    ?? '#5865f2';

  const { columns: cols, requestedColumns, fitDiscord } = colorPaletteLayout(settings.paletteStyle, page?.options.length ?? 0);

  const showNumbers = showColorRoleNumbers(settings.transportMode, settings.paletteStyle);
  const gridClass = cols === 1 ? 'grid-cols-1' : cols === 2 ? 'grid-cols-2' : cols === 3 ? 'grid-cols-3' : 'grid-cols-4';

  const higherColoredRole = (() => {
    const activeRoleId = simulatedRoles.find((id) => settings.options.some((o) => o.roleId === id));
    if (!activeRoleId) return null;
    const target = inventoryRoles.find((r) => r.id === activeRoleId);
    if (!target) return null;
    return inventoryRoles.find((r) => r.position > target.position && r.colorHex !== null) ?? null;
  })();

  const handleSimulatedChoice = (choice: string, values?: unknown) => {
    if (!page) return;
    const plan = planColorRoleSelection({
      settings,
      pageIndex: safePageIndex,
      choice,
      values,
      currentRoles: simulatedRoles,
    });
    if (plan.status === 'deselect_disabled') {
      setSimStatus('Deselect is turned off — members can switch colors, not clear them.');
      return;
    }
    if (plan.status === 'invalid') {
      setSimStatus('That choice is invalid.');
      return;
    }
    const next = [
      ...simulatedRoles.filter((id) => !plan.remove.includes(id)),
      ...plan.add,
    ];
    setSimulatedRoles(next);
    if (plan.add.length) {
      const addedOpt = settings.options.find((o) => o.roleId === plan.add[0]);
      setSimStatus(`Preview member now has ${addedOpt?.label ?? 'color role'}.`);
    } else if (plan.remove.length) {
      setSimStatus('Preview member cleared their color.');
    } else {
      setSimStatus('No role change needed.');
    }
  };

  const handleSimulatedReaction = (emoji: string) => {
    if (!page) return;
    const key = reactionEmojiKey(emoji);
    if (!key) return;
    const matching = page.options.find((o) => o.emoji && reactionEmojiKey(o.emoji) === key);
    if (!matching) return;
    const alreadyHeld = simulatedRoles.includes(matching.roleId);
    const kind = alreadyHeld ? 'remove' : 'add';
    const plan = planColorRoleReaction({
      settings,
      pageIndex: safePageIndex,
      emojiKey: key,
      kind,
      currentRoles: simulatedRoles,
    });
    if (plan.status === 'deselect_disabled') {
      setSimStatus('Reaction removed, but Allow deselect is off so the role stayed.');
      return;
    }
    if (plan.status !== 'apply') return;
    const next = [
      ...simulatedRoles.filter((id) => !plan.remove.includes(id)),
      ...plan.add,
    ];
    setSimulatedRoles(next);
    if (plan.add.length) {
      setSimStatus(`Reaction ${emoji} applied ${matching.label}.`);
    } else if (plan.remove.length) {
      setSimStatus(`Removed ${matching.label}.`);
    }
  };

  const triggerExactWebp = async () => {
    if (!onRenderWebp || !page || renderRequest.current) return;
    const controller = new AbortController();
    renderRequest.current = controller;
    const scope = { settings, pageIndex: safePageIndex };
    setWebp(scope);
    try {
      const result = await onRenderWebp(safePageIndex, controller.signal);
      if (!controller.signal.aborted) setWebp({ ...scope, result });
    } catch (err) {
      if (!controller.signal.aborted) setWebp({ ...scope, error: err instanceof Error ? err.message : 'Could not render WebP.' });
    } finally {
      if (renderRequest.current === controller) renderRequest.current = null;
    }
  };

  const builtPayload = page && settings.title.trim() && settings.options.every((o) => o.roleId && o.label.trim())
    ? buildColorRolePageMessage({
        settings: { ...settings, channelId: settings.channelId || '100000000000000000' },
        groupId: '0'.repeat(32),
        revision: '0'.repeat(32),
        pageIndex: safePageIndex,
      })
    : null;
  const activeOption = settings.options.find((o) => simulatedRoles.includes(o.roleId)) ?? null;
  const publishedMessageId = pageIds?.find((p) => p.pageIndex === safePageIndex)?.messageId;

  return (
    <Card className="min-w-0">
      <CardHeader className="flex flex-row flex-wrap items-center justify-between gap-2 space-y-0 pb-3">
        <div>
          <CardTitle className="text-base">Discord preview</CardTitle>
          <p className="text-xs text-muted-foreground">Try selections below without changing Discord roles.</p>
        </div>
        <div className="flex flex-wrap items-center gap-1.5">
          <Button
            type="button"
            size="sm"
            variant={!phoneWidth ? 'secondary' : 'ghost'}
            aria-pressed={!phoneWidth}
            onClick={() => setPhoneWidth(false)}
          >
            Desktop
          </Button>
          <Button
            type="button"
            size="sm"
            variant={phoneWidth ? 'secondary' : 'ghost'}
            aria-pressed={phoneWidth}
            onClick={() => setPhoneWidth(true)}
          >
            Phone width
          </Button>
        </div>
      </CardHeader>
      <CardContent className="space-y-3">
        {pages.length > 1 && (
          <div className="flex flex-wrap items-center gap-1.5" role="group" aria-label="Preview pages">
            {pages.map((p) => (
              <Button
                key={p.pageIndex}
                type="button"
                size="sm"
                variant={safePageIndex === p.pageIndex ? 'default' : 'outline'}
                aria-pressed={safePageIndex === p.pageIndex}
                onClick={() => setActivePage(p.pageIndex)}
              >
                Page {p.pageIndex + 1} ({p.options.length})
              </Button>
            ))}
          </div>
        )}

        <div className={phoneWidth ? 'mx-auto w-full max-w-[360px] transition-all' : 'w-full transition-all'}>
          <div className="rounded-lg border border-zinc-800 bg-[#313338] p-3 text-zinc-100">
            <div className="mb-2 flex flex-wrap items-center gap-2">
              <div className="flex size-7 shrink-0 items-center justify-center rounded-full bg-indigo-500 text-xs font-semibold text-white">
                I
              </div>
              <div className="flex items-center gap-1.5">
                <span className="text-sm font-semibold text-white">Intendant</span>
                <span className="rounded bg-[#5865f2] px-1 py-0.5 text-[10px] font-semibold uppercase tracking-wide text-white">
                  App
                </span>
              </div>
              {activeOption && (
                <span
                  className="ml-auto truncate text-xs font-medium"
                  style={activeOption.colorHexSnapshot ? { color: activeOption.colorHexSnapshot } : undefined}
                >
                  Preview name: Member
                </span>
              )}
            </div>

            <div
              className="space-y-2.5 rounded-md border border-zinc-700/80 bg-[#2b2d31] p-3"
              style={{ borderLeftWidth: '4px', borderLeftColor: resolvedAccent }}
            >
              <div className="space-y-1">
                <p className="break-words text-sm font-semibold text-white">
                  {safePageIndex === 0 ? settings.title.trim() || 'Display Name Color Roles' : settings.showAllCards ? '' : `Page ${safePageIndex + 1} of ${pages.length}`}
                  {safePageIndex === 0 && pages.length > 1 && !settings.showAllCards ? ` · Page 1 of ${pages.length}` : ''}
                </p>
                {safePageIndex === 0 && settings.description.trim() && (
                  <p className="whitespace-pre-wrap break-words text-xs text-zinc-300">
                    {settings.description}
                  </p>
                )}
              </div>

              {cols > requestedColumns && !webpPreview && (
                <p className="text-xs text-zinc-300">This page uses {cols} columns to fit every color.</p>
              )}
              {!page || page.options.length === 0 ? (
                <div className="rounded-md border border-dashed border-zinc-700 p-4 text-center text-xs text-zinc-400">
                  Add existing roles or create a preset palette to preview the swatch card.
                </div>
              ) : webpPreview ? (
                <div className="-mx-1 space-y-1.5">
                  <img
                    src={webpPreview.url}
                    alt=""
                    role="img"
                    aria-label={`Rendered lossless WebP color palette for page ${safePageIndex + 1}`}
                    width={webpPreview.width}
                    height={webpPreview.height}
                    className="block h-auto w-full rounded-md"
                  />
                  <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-zinc-400">
                    <span>Exact WebP output ({webpPreview.width} × {webpPreview.height})</span>
                    <div className="flex flex-wrap items-center gap-1">
                      <Dialog>
                        <DialogTrigger asChild>
                          <Button type="button" size="sm" variant="ghost" className="h-7 px-2 text-xs text-zinc-100">Enlarge image</Button>
                        </DialogTrigger>
                        <DialogContent aria-describedby={undefined} className="max-h-[calc(100dvh-1.5rem)] w-[calc(100vw-1.5rem)] max-w-[1600px] gap-3 overflow-y-auto overscroll-contain p-3 sm:max-w-[1600px] sm:p-5">
                          <DialogTitle className="pr-12">Exact palette image</DialogTitle>
                          <img src={webpPreview.url} alt="" role="img" aria-label="Enlarged exact palette image"
                            width={webpPreview.width} height={webpPreview.height} className="block h-auto w-full rounded-md" />
                        </DialogContent>
                      </Dialog>
                      {/^data:image\/webp;base64,[A-Za-z0-9+/]+={0,2}$/.test(webpPreview.url) && (
                        <Button asChild size="sm" variant="ghost" className="h-7 px-2 text-xs text-zinc-100">
                          <a href={webpPreview.url} download={colorPageAttachmentName(safePageIndex)}>Download WebP</a>
                        </Button>
                      )}
                      <Button type="button" size="sm" variant="ghost" className="h-7 px-2 text-xs text-zinc-200" onClick={() => setWebp(null)}>
                        Back to live layout
                      </Button>
                    </div>
                  </div>
                </div>
              ) : (
                <div className={`rounded-md border p-2.5 ${paletteTone.frame} w-full`} data-testid="color-palette-card">
                  <div className="mb-2 flex items-center justify-between gap-2 text-[11px]">
                    <span className="truncate font-semibold">{safePageIndex === 0 ? settings.title.trim() || 'Color Palette' : settings.showAllCards ? '' : `Page ${safePageIndex + 1} of ${pages.length}`}</span>
                    <span className={`shrink-0 ${paletteTone.muted}`}>
                      {safePageIndex === 0 && pages.length > 1 && !settings.showAllCards ? `Page 1/${pages.length} · ` : ''}
                      {page.options.length} {page.options.length === 1 ? 'color' : 'colors'}
                    </span>
                  </div>
                  <div className={`grid gap-1.5 ${gridClass}`} style={settings.paletteStyle.balanceRows ? { gridTemplateColumns: `repeat(${cols * 2}, minmax(0, 1fr))` } : undefined}>
                    {page.options.map((item, index) => {
                      const remainder = page.options.length % cols;
                      const partialStart = remainder > 0 && index === page.options.length - remainder;
                      const isActive = simulatedRoles.includes(item.roleId);
                      const hasColor = item.colorHexSnapshot !== null && item.roleColorStyle !== 'none';
                      const filled = settings.paletteStyle.swatchAppearance === 'filled' && hasColor
                        ? item.colorHexSnapshot : null;
                      const ink = filled ? colorPaletteInk(filled) : undefined;
                      return (
                        <div
                          key={item.roleId || item.globalIndex}
                          className={`flex min-w-0 items-center rounded border ${(filled || fitDiscord) && cols === 4 ? 'min-h-14 flex-col justify-center gap-0.5 text-center' : 'gap-2'} ${
                            settings.paletteStyle.density === 'compact' ? 'px-1.5 py-1' : 'px-2 py-1.5'
                          } ${paletteTone.card} ${isActive ? 'ring-1 ring-sky-400' : ''}`}
                          style={{ ...(filled ? { backgroundColor: filled, color: ink } : {}),
                            ...(settings.paletteStyle.balanceRows ? { gridColumn: partialStart ? `${cols - remainder + 1} / span 2` : 'span 2' } : {}) }}
                        >
                          {filled ? <span className="sr-only">{describeRoleColorHonesty(item.colorHexSnapshot, item.roleColorStyle)}</span> : <span
                            aria-label={describeRoleColorHonesty(item.colorHexSnapshot, item.roleColorStyle)}
                            className={`relative shrink-0 rounded border border-white/25 ${fitDiscord ? 'size-7' : 'size-6'}`}
                            style={
                              hasColor && item.colorHexSnapshot
                                ? {
                                    backgroundColor: item.colorHexSnapshot,
                                    backgroundImage:
                                      item.roleColorStyle === 'gradient' || item.roleColorStyle === 'holographic'
                                        ? 'linear-gradient(135deg, rgba(255,255,255,0.38) 0%, transparent 55%)'
                                        : undefined,
                                  }
                                : {
                                    backgroundImage:
                                      'repeating-linear-gradient(135deg, #4b5563 0 4px, #374151 4px 8px)',
                                  }
                            }
                          />}
                          {showNumbers && (
                            <span className={`inline-flex min-w-6 shrink-0 items-center justify-center rounded px-1 py-0.5 text-xs leading-none font-bold tabular-nums ${paletteTone.badge}`} style={filled ? { color: filled, backgroundColor: ink } : undefined}>
                              {item.displayNumber}
                            </span>
                          )}
                          <div className={`min-w-0 ${(filled || fitDiscord) && cols === 4 ? 'w-full' : 'flex-1'}`}>
                            <p className="truncate text-xs font-semibold leading-tight">
                              {settings.transportMode === 'reactions' && item.emoji ? `${item.emoji} ` : ''}
                              {item.label.trim() || 'Unnamed role'}
                            </p>
                            {settings.paletteStyle.showHex && (
                              <p className={`truncate font-mono text-[10px] leading-tight ${filled ? '' : paletteTone.muted}`}>
                                {item.colorHexSnapshot
                                  ? item.roleColorStyle === 'gradient'
                                    ? `${item.colorHexSnapshot.toUpperCase()} · Grad`
                                    : item.roleColorStyle === 'holographic'
                                      ? `${item.colorHexSnapshot.toUpperCase()} · Holo`
                                      : item.colorHexSnapshot.toUpperCase()
                                  : 'No color'}
                              </p>
                            )}
                          </div>
                        </div>
                      );
                    })}
                  </div>
                </div>
              )}

              {page && page.options.length > 0 && (
                <div className="pt-1">
                  {settings.transportMode === 'buttons' && (
                    <div className="flex flex-wrap gap-1.5">
                      {page.options.map((opt, localIdx) => {
                        const held = simulatedRoles.includes(opt.roleId);
                        return (
                          <button
                            key={opt.roleId || opt.globalIndex}
                            type="button"
                            aria-pressed={held}
                            onClick={() => handleSimulatedChoice(String(localIdx))}
                            className={`inline-flex max-w-full items-center gap-1 rounded px-2.5 py-1.5 text-xs font-medium transition ${
                              held
                                ? 'bg-[#5865f2] text-white'
                                : 'bg-[#4e5058] text-zinc-100 hover:bg-[#6d6f78]'
                            }`}
                          >
                            {opt.emoji && <span>{opt.emoji}</span>}
                            <span className="truncate">{colorRoleButtonLabel(opt, settings.paletteStyle)}</span>
                          </button>
                        );
                      })}
                      {settings.allowDeselect && (!settings.showAllCards || safePageIndex === pages.length - 1) && (
                        <button
                          type="button"
                          onClick={() => handleSimulatedChoice('x')}
                          className="inline-flex items-center rounded bg-[#3b3d44] px-2.5 py-1.5 text-xs font-medium text-zinc-200 hover:bg-[#4e5058]"
                        >
                          Clear color
                        </button>
                      )}
                    </div>
                  )}

                  {settings.transportMode === 'select' && (
                    <div className="space-y-1.5">
                      <Select
                        value={page.options.find((o) => simulatedRoles.includes(o.roleId))?.roleId ?? ''}
                        onValueChange={(val) => handleSimulatedChoice('s', val ? [val] : [])}
                      >
                        <SelectTrigger aria-label="Simulate choosing a color" className="h-9 w-full border-zinc-700 bg-[#1e1f22] text-xs text-zinc-100">
                          <SelectValue placeholder={pages.length > 1 && !settings.showAllCards ? `Choose a color (Page ${safePageIndex + 1} of ${pages.length})` : 'Choose a color'} />
                        </SelectTrigger>
                        <SelectContent>
                          {page.options.map((opt) => (
                            <SelectItem key={opt.roleId || opt.globalIndex} value={opt.roleId}>
                              {opt.emoji ? `${opt.emoji} ` : ''}
                              {showNumbers ? `${opt.displayNumber}. ` : ''}
                              {opt.label.trim() || 'Color'}
                              {opt.colorHexSnapshot ? ` (${opt.colorHexSnapshot.toUpperCase()})` : ' (No color)'}
                            </SelectItem>
                          ))}
                        </SelectContent>
                      </Select>
                      {settings.allowDeselect && (!settings.showAllCards || safePageIndex === pages.length - 1) && (
                        <button
                          type="button"
                          onClick={() => handleSimulatedChoice('x')}
                          className="inline-flex items-center rounded bg-[#3b3d44] px-2.5 py-1 text-xs font-medium text-zinc-200 hover:bg-[#4e5058]"
                        >
                          Clear color
                        </button>
                      )}
                    </div>
                  )}

                  {settings.transportMode === 'reactions' && (
                    <div className="space-y-1.5">
                      <p className="text-[11px] text-zinc-400">
                        Preview only. Use Buttons or Dropdown to publish a color picker.
                      </p>
                      <div className="flex flex-wrap gap-1.5">
                        {page.options.map((opt) => {
                          const held = simulatedRoles.includes(opt.roleId);
                          const emojiText = opt.emoji?.trim() || '?';
                          return (
                            <button
                              key={opt.roleId || opt.globalIndex}
                              type="button"
                              aria-label={`React ${emojiText} for ${opt.label}`}
                              aria-pressed={held}
                              disabled={!opt.emoji || !reactionEmojiKey(opt.emoji)}
                              onClick={() => opt.emoji && handleSimulatedReaction(opt.emoji)}
                              className={`inline-flex items-center gap-1 rounded border px-2 py-0.5 text-xs ${
                                held
                                  ? 'border-indigo-400 bg-indigo-500/25 text-indigo-100'
                                  : 'border-zinc-700 bg-[#232428] text-zinc-200 hover:bg-zinc-700'
                              }`}
                            >
                              <span>{emojiText}</span>
                              <span>{held ? 2 : 1}</span>
                            </button>
                          );
                        })}
                      </div>
                    </div>
                  )}
                </div>
              )}
            </div>
          </div>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-muted-foreground">
          <div className="min-w-0 flex-1 space-y-1">
            {simStatus && <p role="status">{simStatus}</p>}
            {higherColoredRole && (
              <p className="text-amber-600 dark:text-amber-400">
                Note: if a member also holds @{higherColoredRole.name} (pos {higherColoredRole.position}), Discord displays that higher role’s color instead.
              </p>
            )}
            {webpError && <p className="text-destructive">{webpError}</p>}
          </div>
          <div className="flex flex-wrap items-center gap-2">
            {onRenderWebp && !fixture && !webpPreview && page && page.options.length > 0 && builtPayload && (
              <Button type="button" size="sm" variant="outline" disabled={renderingWebp} onClick={() => void triggerExactWebp()}>
                {renderingWebp ? 'Rendering WebP…' : 'Preview exact WebP'}
              </Button>
            )}
            {publishedMessageId && settings.channelId && !fixture && (
              <a
                className="underline underline-offset-4"
                href={`https://discord.com/channels/${guildId}/${settings.channelId}/${publishedMessageId}`}
                target="_blank"
                rel="noreferrer"
              >
                Open page {safePageIndex + 1} in Discord
              </a>
            )}
          </div>
        </div>
      </CardContent>
    </Card>
  );
}
