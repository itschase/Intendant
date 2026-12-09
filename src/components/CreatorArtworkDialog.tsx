import { useEffect, useId, useRef, useState, type PointerEvent } from 'react';
import { IconGripVertical, IconPhoto, IconPlus, IconTrash } from '@tabler/icons-react';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle, DialogTrigger } from '@/components/ui/dialog';
import { Checkbox } from '@/components/ui/checkbox';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Textarea } from '@/components/ui/textarea';
import { Slider as Range } from '@/components/ui/slider';
import { detectArtworkMark, platformArtworkMarks } from '@/lib/creator-artwork-marks';
import { readArtworkRecipe, saveArtworkRecipe } from '@/lib/creator-artwork-recipes';
import {
  artworkPercent, ARTWORK_HEIGHT, ARTWORK_WIDTH, defaultArtworkFraming, drawArtwork, exportArtwork, exportCreatorLogoOverlay, exportCreatorPreview, loadArtworkFile, loadOfficialMark, logoStylePresets, makePlatformLogo,
  readArtworkStyle, saveArtworkStyle, encodeArtworkStyleCode, decodeArtworkStyleCode, MAX_ARTWORK_STYLE_CODE_LENGTH,
  type ArtworkLogo, type ArtworkLogoStyle,
} from '@/lib/creator-artwork';

function Slider({ name, value, max = 100, min = 0, onChange }: {
  name: string; value: number; min?: number; max?: number; onChange: (value: number) => void;
}) {
  const id = useId();
  const [typed, setTyped] = useState<string | null>(null);
  return <div className="space-y-1">
    <div className="flex items-center justify-between gap-2">
      <Label htmlFor={id}>{name}</Label>
      <Input id={id} type="number" className="h-7 w-16 px-1 text-right text-xs tabular-nums"
        value={typed ?? value} min={min} max={max}
        onChange={event => setTyped(event.currentTarget.value)}
        onBlur={event => {
          const number = event.currentTarget.valueAsNumber;
          if (Number.isFinite(number)) onChange(Math.min(max, Math.max(min, Math.round(number))));
          setTyped(null);
        }}
        onKeyDown={event => { if (event.key === 'Enter') event.currentTarget.blur(); }} />
    </div>
    <Range label={name} value={[value]} min={min} max={max} onValueChange={values => onChange(values[0])} />
  </div>;
}

function PortableLogoStyle({ logo, disabled, apply }: { logo: ArtworkLogo; disabled: boolean; apply: (style: ArtworkLogoStyle) => void }) {
  const id = useId();
  const [code, setCode] = useState('');
  const [status, setStatus] = useState('');
  const [error, setError] = useState('');
  async function copy() {
    setError('');
    try {
      const next = encodeArtworkStyleCode(logo);
      setCode(next);
      setStatus('');
      try {
        await navigator.clipboard.writeText(next);
        setStatus('Logo style copied.');
      } catch {
        setStatus('Select the code and copy it.');
      }
    } catch {
      setStatus('');
      setError('This logo style could not be copied.');
    }
  }
  function importStyle() {
    setStatus('');
    const next = decodeArtworkStyleCode(code);
    if (!next) {
      setError(code.length > MAX_ARTWORK_STYLE_CODE_LENGTH ? 'This style code is too long.' : 'Paste a valid Intendant logo style code.');
      return;
    }
    setError('');
    apply(next);
    setStatus('Style applied to ' + logo.name + '.');
  }

  return <details className="space-y-2 rounded-md border px-3 py-2">
    <summary className="cursor-pointer text-sm font-medium">Transfer logo style</summary>
    <p id={id + '-help'} className="text-xs text-muted-foreground">Copy to another server or browser. The code contains styling only, not images or links.</p>
    <div className="space-y-1">
      <Label htmlFor={id}>Logo style code</Label>
      <Textarea id={id} rows={2} value={code} disabled={disabled} autoComplete="off" spellCheck={false}
        aria-invalid={Boolean(error)} aria-describedby={id + '-help' + (error ? ' ' + id + '-error' : '')}
        onChange={event => {
          setCode(event.currentTarget.value.slice(0, MAX_ARTWORK_STYLE_CODE_LENGTH + 1));
          setError('');
          setStatus('');
        }} />
    </div>
    <div className="flex flex-wrap items-center gap-2">
      <Button type="button" size="sm" variant="outline" disabled={disabled} onClick={() => void copy()}>Copy current style</Button>
      <Button type="button" size="sm" variant="outline" disabled={disabled || !code.trim()} onClick={importStyle}>Apply style code</Button>
    </div>
    {status && <p role="status" className="text-xs text-muted-foreground">{status}</p>}
    {error && <p role="alert" id={id + '-error'} className="text-xs text-destructive">{error}</p>}
  </details>;
}

type CoverArtworkProps = {
  platform: string;
  onApply?: (blob: Blob) => Promise<string | void>;
  onApplyReusableLogo?: (layer: Blob) => Promise<string | void>;
  reusableLogoUrl?: string;
  recipeScope?: string;
  coverUrl?: string;
  target?: 'cover' | 'post';
  loadSource?: () => Promise<File>;
};

function CoverArtworkEditor({ platform, onApply, onApplyReusableLogo, reusableLogoUrl, onDone, recipeScope, coverUrl, target = 'cover', loadSource }: CoverArtworkProps & { onDone: () => void }) {
  const backgroundId = useId(), logoId = useId();
  const canvas = useRef<HTMLCanvasElement>(null);
  const preview = useRef<HTMLDivElement>(null);
  const images = useRef(new Set<ImageBitmap>());
  const mounted = useRef(false);
  const [framing, setFraming] = useState(defaultArtworkFraming);
  const [background, setBackground] = useState<ImageBitmap | null>(null);
  const [logos, setLogos] = useState<ArtworkLogo[]>(() => {
    const mark = detectArtworkMark(platform);
    return mark ? [makePlatformLogo(mark)] : [];
  });
  const [selectedId, setSelectedId] = useState('platform-mark');
  const [reuseLogo, setReuseLogo] = useState(Boolean(reusableLogoUrl));
  const [restoreKey] = useState(() => {
    const artworkUrl = reusableLogoUrl || coverUrl;
    return recipeScope && artworkUrl ? { scope: recipeScope, coverUrl: artworkUrl } : null;
  });
  const [working, setWorking] = useState(Boolean(restoreKey));
  const [applied, setApplied] = useState(false);
  const [savedStyle, setSavedStyle] = useState(() => recipeScope ? readArtworkStyle(recipeScope) : null);
  const [styleStatus, setStyleStatus] = useState('');
  const job = useRef(Boolean(restoreKey));
  const backgroundFile = useRef<File | null>(null);
  const logoFiles = useRef(new Map<string, File>());
  const [error, setError] = useState('');
  const active = logos.find(logo => logo.id === selectedId);
  const builtin = logos.find(logo => logo.mark);
  const [official, setOfficial] = useState<{ key: string; image: ImageBitmap } | null>(null);
  const hasBackground = Boolean(background);
  const stockMark = builtin?.mark;
  const stockVariant = builtin?.officialVariant;
  const stockKey = stockMark ? stockMark + ':' + (stockVariant ?? '') : '';
  const forCanvas = (layers: ArtworkLogo[]) => layers.map(layer => layer.mark && official?.key === stockKey ? { ...layer, image: official.image } : layer);
  const drag = useRef<{ id: number; x: number; y: number } | null>(null);

  useEffect(() => {
    const owned = images.current;
    mounted.current = true;
    return () => {
      mounted.current = false;
      for (const image of owned) image.close();
      owned.clear();
    };
  }, []);

  useEffect(() => {
    if (!restoreKey) return;
    let cancelled = false;
    async function restore() {
      const decoded: ImageBitmap[] = [];
      try {
        const recipe = restoreKey && await readArtworkRecipe(restoreKey.scope, restoreKey.coverUrl);
        if (!recipe || cancelled) return;
        const image = await loadArtworkFile(recipe.background);
        decoded.push(image);
        const restored: ArtworkLogo[] = [];
        const sourceFiles = new Map<string, File>();
        for (const { file, ...layer } of recipe.layers) {
          if (file) {
            const bitmap = await loadArtworkFile(file);
            decoded.push(bitmap);
            sourceFiles.set(layer.id, file);
            restored.push({ ...layer, image: bitmap });
          } else if (layer.mark && detectArtworkMark(layer.mark)) restored.push(layer);
        }
        if (cancelled) return;
        for (const bitmap of decoded.splice(0)) images.current.add(bitmap);
        backgroundFile.current = recipe.background;
        logoFiles.current = sourceFiles;
        setBackground(image);
        setFraming(recipe.framing ?? defaultArtworkFraming);
        setLogos(restored);
        setSelectedId(restored[0]?.id ?? '');
      } catch {
        // Browser storage can be unavailable; the published cover is not changed.
      } finally {
        for (const bitmap of decoded) bitmap.close();
        if (!cancelled) { job.current = false; setWorking(false); }
      }
    }
    void restore();
    return () => { cancelled = true; };
  }, [restoreKey]);

  useEffect(() => {
    if (!stockMark || !hasBackground) return;
    const controller = new AbortController();
    let loaded: ImageBitmap | undefined;
    void loadOfficialMark(stockMark, stockVariant, controller.signal).then(bitmap => {
      if (controller.signal.aborted) { bitmap.close(); return; }
      loaded = bitmap;
      setOfficial({ key: stockKey, image: bitmap });
    }).catch(() => {
      if (!controller.signal.aborted) setError('Official artwork could not load. Choose another mark or no platform logo.');
    });
    return () => { controller.abort(); loaded?.close(); };
  }, [stockMark, stockVariant, stockKey, hasBackground]);

  useEffect(() => {
    if (canvas.current) drawArtwork(canvas.current, background,
      logos.map(layer => layer.mark && official?.key === stockKey ? { ...layer, image: official.image } : layer), framing);
  }, [background, logos, framing, stockKey, official]);

  function change(id: string, values: Partial<ArtworkLogo>) {
    setLogos(previous => previous.map(logo => logo.id === id ? { ...logo, ...values } : logo));
  }
  function chooseMark(value: string) {
    if (value === 'none') {
      const rest = logos.filter(logo => !logo.mark);
      setLogos(rest);
      if (active?.mark) setSelectedId(rest.at(-1)?.id ?? '');
      return;
    }
    const mark = detectArtworkMark(value);
    if (!mark || (!builtin && logos.length >= 3)) return;
    const replacement = makePlatformLogo(mark);
    setLogos(previous => builtin
      ? previous.map(logo => logo.id === builtin.id ? { ...logo, name: replacement.name, mark, officialVariant: replacement.officialVariant } : logo)
      : [replacement, ...previous]);
    setSelectedId(replacement.id);
  }
  function move(event: PointerEvent<HTMLButtonElement>, logo: ArtworkLogo) {
    const rect = preview.current?.getBoundingClientRect();
    if (!rect || !drag.current || drag.current.id !== event.pointerId) return;
    change(logo.id, { x: artworkPercent(event.clientX - rect.left - drag.current.x, rect.width),
      y: artworkPercent(event.clientY - rect.top - drag.current.y, rect.height) });
  }
  async function selectFile(source: File | (() => Promise<File>), isLogo: boolean) {
    if (job.current) return;
    job.current = true;
    setError(''); setWorking(true);
    try {
      const file = typeof source === 'function' ? await source() : source;
      const image = await loadArtworkFile(file);
      if (!mounted.current) { image.close(); return; }
      images.current.add(image);
      if (isLogo) {
        const id = crypto.randomUUID();
        logoFiles.current.set(id, file);
        setLogos(previous => [...previous, { id, name: file.name, image, x: 85, y: 80, size: 24,
          opacity: 100, tint: null, glow: 0, glowColor: '#ffffff' }]);
        setSelectedId(id);
      } else {
        if (background) { background.close(); images.current.delete(background); }
        backgroundFile.current = file;
        setFraming(defaultArtworkFraming);
        setBackground(image);
      }
    } catch (reason) {
      if (mounted.current) setError(reason instanceof Error ? reason.message : 'Could not open this image.');
    } finally {
      job.current = false;
      if (mounted.current) setWorking(false);
    }
  }
  async function finish() {
    if (!background || job.current || (stockKey && official?.key !== stockKey)) return;
    job.current = true;
    setError(''); setWorking(true);
    try {
      const persistent = reuseLogo && onApplyReusableLogo;
      const layers = forCanvas(logos);
      const file = persistent ? await exportCreatorLogoOverlay(layers)
        : await (target === 'post' ? exportCreatorPreview : exportArtwork)(background, layers, framing);
      if (!mounted.current) return;
      if (persistent || onApply) {
        const nextCoverUrl = persistent ? await persistent(file) : await onApply?.(file);
        if (recipeScope && nextCoverUrl && backgroundFile.current) {
          try {
            await saveArtworkRecipe(recipeScope, nextCoverUrl, {
              background: backgroundFile.current,
              layers: logos.map(logo => ({ id: logo.id, name: logo.name, mark: logo.mark,
                x: logo.x, y: logo.y, size: logo.size, opacity: logo.opacity, tint: logo.tint,
                glow: logo.glow, glowColor: logo.glowColor, variant: logo.variant, officialVariant: logo.officialVariant, file: logoFiles.current.get(logo.id) })),
              framing,
            });
          } catch {
            if (mounted.current) {
              setApplied(true);
              setError('Cover saved, but this browser could not keep the editable layers.');
            }
            return;
          }
        }
        if (mounted.current) onDone();
      }
      else {
        const url = URL.createObjectURL(file);
        const link = document.createElement('a');
        link.href = url; link.download = target === 'post' ? 'post-preview.webp' : 'profile-cover.webp'; link.click();
        window.setTimeout(() => URL.revokeObjectURL(url), 10_000);
      }
    } catch (reason) {
      if (mounted.current) setError(reason instanceof Error ? reason.message : 'Could not export this image.');
    } finally {
      job.current = false;
      if (mounted.current) setWorking(false);
    }
  }

  return <div className="space-y-4">
    <div ref={preview} className="relative overflow-hidden rounded-md border bg-muted">
      <canvas ref={canvas} width={ARTWORK_WIDTH} height={ARTWORK_HEIGHT} aria-label={platform + (target === 'post' ? ' post artwork preview' : ' cover artwork preview')} className="block aspect-video w-full" />
      {!background && <div className="pointer-events-none absolute inset-0 grid place-content-center justify-items-center gap-2 text-sm text-muted-foreground">
        <IconPhoto className="size-6" aria-hidden="true" />Choose a background to start
      </div>}
      {active && background && <button type="button" aria-label={'Drag ' + active.name} title="Drag logo; use X and Y controls for exact placement"
        className="absolute top-0 start-0 flex size-7 -translate-x-1/2 -translate-y-1/2 touch-none cursor-grab items-center justify-center rounded border border-white/60 bg-black/80 text-white focus-visible:ring-2 focus-visible:ring-ring active:cursor-grabbing"
        style={{ insetInlineStart: Math.max(4, Math.min(96, active.x)) + '%', top: Math.max(7, Math.min(93, active.y)) + '%' }}
        onPointerDown={event => {
          if (working || !event.isPrimary || event.button !== 0) return;
          const rect = preview.current?.getBoundingClientRect();
          if (!rect) return;
          drag.current = { id: event.pointerId, x: event.clientX - rect.left - active.x / 100 * rect.width, y: event.clientY - rect.top - active.y / 100 * rect.height };
          event.currentTarget.setPointerCapture(event.pointerId);
        }}
        onPointerMove={event => move(event, active)}
        onLostPointerCapture={() => { drag.current = null; }}
        onPointerUp={() => { drag.current = null; }}
        onPointerCancel={() => { drag.current = null; }}
        onKeyDown={event => {
          const delta = event.shiftKey ? 10 : 1;
          const dx = event.key === 'ArrowRight' ? delta : event.key === 'ArrowLeft' ? -delta : 0;
          const dy = event.key === 'ArrowDown' ? delta : event.key === 'ArrowUp' ? -delta : 0;
          if (!working && (dx || dy)) { event.preventDefault(); change(active.id, { x: artworkPercent(active.x + dx, 100), y: artworkPercent(active.y + dy, 100) }); }
        }}>
        <IconGripVertical className="size-4" aria-hidden />
      </button>}
    </div>

    {loadSource && <Button type="button" variant="outline" size="sm" disabled={working}
      onClick={() => void selectFile(loadSource, false)}>Load current thumbnail</Button>}
    {target === 'post' && background && <details className="rounded-md border px-3 py-2">
      <summary className="cursor-pointer text-sm font-medium">Frame the thumbnail</summary>
      <div className="mt-2 grid gap-3 sm:grid-cols-3">
        <Slider name="Zoom (%)" value={framing.zoom} min={100} max={300} onChange={zoom => setFraming(value => ({ ...value, zoom }))} />
        <Slider name="Crop left to right (%)" value={framing.x} onChange={x => setFraming(value => ({ ...value, x }))} />
        <Slider name="Crop top to bottom (%)" value={framing.y} onChange={y => setFraming(value => ({ ...value, y }))} />
      </div>
    </details>}
    <div className="grid gap-3 sm:grid-cols-2">
      <div className="space-y-1.5">
        <Label htmlFor={logoId + '-mark'}>Platform mark</Label>
        <Select value={builtin?.mark ?? 'none'} onValueChange={chooseMark} disabled={working || (!builtin && logos.length >= 3)}>
          <SelectTrigger id={logoId + '-mark'}><SelectValue /></SelectTrigger>
          <SelectContent>
            {Object.entries(platformArtworkMarks).map(([key, mark]) => <SelectItem key={key} value={key}>{mark.label}</SelectItem>)}
            <SelectItem value="none">No platform mark</SelectItem>
          </SelectContent>
        </Select>
      </div>
      <div className="space-y-1.5">
        <Label htmlFor={backgroundId}>Background image</Label>
        <Input id={backgroundId} type="file" accept="image/png,image/jpeg,image/webp" disabled={working}
          onChange={event => { const file = event.target.files?.[0]; event.target.value = ''; if (file) void selectFile(file, false); }} />
      </div>
      <div className="space-y-1.5">
        <Label htmlFor={logoId}>Upload a custom logo ({logos.length}/3 layers)</Label>
        <Input id={logoId} type="file" accept="image/png,image/jpeg,image/webp" disabled={working || logos.length >= 3}
          onChange={event => { const file = event.target.files?.[0]; event.target.value = ''; if (file) void selectFile(file, true); }} />
      </div>
    </div>

    {active && <fieldset disabled={working} className="min-w-0 space-y-3 rounded-md border p-3">
      <legend className="px-1 text-sm font-medium">Logo layers</legend>
      <div className="flex flex-wrap gap-1.5">
        {logos.map(logo => <Button key={logo.id} type="button" size="sm" variant={active.id === logo.id ? 'secondary' : 'outline'}
          aria-pressed={logo.id === active.id} className="max-w-full" onClick={() => setSelectedId(logo.id)}><span className="truncate">{logo.name}</span></Button>)}
        <Button type="button" size="icon-sm" variant="ghost" aria-label={'Remove ' + active.name} onClick={() => {
          const rest = logos.filter(logo => logo.id !== active.id);
          if (active.image) { active.image.close(); images.current.delete(active.image); }
          logoFiles.current.delete(active.id);
          setLogos(rest); setSelectedId(rest.at(-1)?.id ?? '');
        }}><IconTrash aria-hidden /></Button>
      </div>
      {active.mark ? <div className="flex flex-wrap gap-2" aria-label="Logo placement presets">
        <Button type="button" size="sm" variant="outline" onClick={() => change(active.id, { x: 85, y: 78, size: 23 })}>Bottom right</Button>
        <Button type="button" size="sm" variant="outline" onClick={() => change(active.id, { x: 50, y: 50, size: 28 })}>Centered</Button>
        <Button type="button" size="sm" variant="outline" onClick={() => change(active.id, { x: 15, y: 22, size: 23 })}>Top left</Button>
        <Button type="button" size="sm" variant="outline" onClick={() => change(active.id, { glow: 24, glowColor: '#ffffff' })}>Soft glow</Button>
      </div> : <div className="flex flex-wrap gap-2" aria-label="Cover style presets">
        <Button type="button" size="sm" variant="outline" onClick={() => change(active.id, logoStylePresets.whiteGlow)}>White corner glow</Button>
        <Button type="button" size="sm" variant="outline" onClick={() => change(active.id, logoStylePresets.platformColor)}>{active.mark ? 'Platform color' : 'Original corner'}</Button>
        <Button type="button" size="sm" variant="outline" onClick={() => change(active.id, logoStylePresets.centered)}>Centered white</Button>
      </div>}
      {active.mark && <div className="space-y-1.5">
        <Label htmlFor={logoId + '-variant'}>Official logo variant</Label>
        <Select value={active.officialVariant ?? platformArtworkMarks[active.mark].variants[0].id}
          onValueChange={officialVariant => { setError(''); change(active.id, { officialVariant }); }}>
          <SelectTrigger id={logoId + '-variant'}><SelectValue /></SelectTrigger>
          <SelectContent>{platformArtworkMarks[active.mark].variants.map(variant =>
            <SelectItem key={variant.id} value={variant.id}>{variant.label}</SelectItem>)}</SelectContent>
        </Select>
      </div>}
      {recipeScope && <div className="flex flex-wrap items-center gap-2">
        <Button type="button" size="sm" variant="outline" onClick={() => {
          try {
            saveArtworkStyle(recipeScope, active);
            setSavedStyle(readArtworkStyle(recipeScope));
            setStyleStatus('Logo style saved on this browser.');
          } catch { setStyleStatus('This browser could not save the style.'); }
        }}>Save logo style</Button>
        <Button type="button" size="sm" variant="outline" disabled={!savedStyle}
          onClick={() => {
            if (savedStyle) { change(active.id, savedStyle); setStyleStatus('Saved style applied.'); }
          }}>Use saved style</Button>
        <span role="status" className="text-xs text-muted-foreground">{styleStatus}</span>
      </div>}
      <PortableLogoStyle key={active.id} logo={active} disabled={working} apply={style => change(active.id, style)} />
      <div className="grid gap-3 sm:grid-cols-2">
        <Slider name="Horizontal position (%)" value={active.x} onChange={x => change(active.id, { x })} />
        <Slider name="Vertical position (%)" value={active.y} onChange={y => change(active.id, { y })} />
        <Slider name="Logo size (%)" value={active.size} min={5} max={85} onChange={size => change(active.id, { size })} />
        <Slider name="Logo opacity (%)" value={active.opacity} onChange={opacity => change(active.id, { opacity })} />
        <Slider name="Glow (px)" value={active.glow} max={60} onChange={glow => change(active.id, { glow })} />
        <label className="flex flex-wrap items-center justify-between gap-2 text-sm">Glow color
          <Input type="color" value={active.glowColor} className="w-14 p-1" onChange={event => change(active.id, { glowColor: event.target.value })} /></label>
      </div>
      {!active.mark && <div className="flex flex-wrap gap-2">
        <Button type="button" size="sm" variant={active.tint ? 'outline' : 'secondary'} onClick={() => change(active.id, { tint: null })}>Original colors</Button>
        <Button type="button" size="sm" variant={active.tint === '#ffffff' ? 'secondary' : 'outline'} onClick={() => change(active.id, { tint: '#ffffff' })}>White logo</Button>
        <Button type="button" size="sm" variant={active.glow ? 'outline' : 'secondary'} onClick={() => change(active.id, { glow: 0 })}>No glow</Button>
        <Button type="button" size="sm" variant={active.glow === 24 ? 'secondary' : 'outline'} onClick={() => change(active.id, { glow: 24, glowColor: active.tint ?? '#ffffff' })}>Soft glow</Button>
        <label className="flex items-center gap-2 text-sm">Logo tint
          <Input type="color" value={active.tint ?? '#ffffff'} className="w-14 p-1" onInput={event => change(active.id, { tint: event.currentTarget.value })} /></label>
      </div>}
    </fieldset>}
    {onApplyReusableLogo && <label className="flex items-start gap-2 border-t pt-3 text-sm">
      <Checkbox checked={reuseLogo} disabled={working} onCheckedChange={checked => setReuseLogo(checked === true)} />
      <span><span className="font-medium">Apply this logo style to future uploads</span>
        <span className="block text-xs text-muted-foreground">Keeps your logo layers and effects when the thumbnail changes. Use only with artwork you have permission to customize.</span>
      </span>
    </label>}
    {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
    <div className="flex flex-wrap items-center justify-between gap-3">
      <p className="max-w-sm text-xs text-muted-foreground">{onApply
        ? target === 'post' ? reuseLogo ? 'Saves the logo style, not the current background. Save the hub to apply it.' : 'Saves one lossless WebP for this post.' : 'Saves one WebP to Guild Media and sets it as the draft cover. Anyone with the image link can view it.'
        : 'Artwork is rendered on this device. Download it to keep a copy.'}</p>
      <Button type="button" disabled={!background || working || Boolean(stockKey && official?.key !== stockKey)} onClick={() => applied ? onDone() : void finish()}>
        {applied ? 'Done' : working ? 'Working…' : onApply ? target === 'post' ? reuseLogo ? 'Use this logo style' : 'Use as post preview' : 'Use as cover' : 'Download WebP'}
      </Button>
    </div>
  </div>;
}

export function CreatorArtworkDialog({ platform, onApply, onApplyReusableLogo, reusableLogoUrl, disabled, recipeScope, coverUrl, target = 'cover', loadSource }: CoverArtworkProps & { disabled?: boolean }) {
  const [open, setOpen] = useState(false);
  return <Dialog open={open} onOpenChange={setOpen}>
    <DialogTrigger asChild><Button type="button" variant="outline" size="sm" disabled={disabled}>
      <IconPlus aria-hidden />{target === 'post' ? 'Design post preview' : 'Design cover'}
    </Button></DialogTrigger>
    <DialogContent className="max-h-[90dvh] overflow-y-auto sm:max-w-3xl">
      <DialogHeader>
        <DialogTitle>{platform} {target === 'post' ? 'post preview designer' : 'cover artwork'}</DialogTitle>
        <DialogDescription>{target === 'post' ? 'Start with the current thumbnail or upload an image, then frame it and place a logo.' : 'Add a background, then adjust the platform mark or upload your own logo.'}</DialogDescription>
      </DialogHeader>
      {open && <CoverArtworkEditor platform={platform} onApply={onApply} onApplyReusableLogo={onApplyReusableLogo} reusableLogoUrl={reusableLogoUrl} recipeScope={recipeScope} coverUrl={coverUrl} target={target} loadSource={loadSource} onDone={() => setOpen(false)} />}
    </DialogContent>
  </Dialog>;
}
