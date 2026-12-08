import { useEffect, useId, useRef, useState, type PointerEvent } from 'react';
import { IconGripVertical, IconPhoto, IconPlus, IconTrash } from '@tabler/icons-react';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle, DialogTrigger } from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import {
  artworkPercent, ARTWORK_HEIGHT, ARTWORK_WIDTH, drawArtwork, exportArtwork, loadArtworkFile, type ArtworkLogo,
} from '@/lib/creator-artwork';

function Slider({ name, value, max = 100, min = 0, onChange }: {
  name: string; value: number; min?: number; max?: number; onChange: (value: number) => void;
}) {
  const id = useId();
  return <div className="space-y-1">
    <div className="flex items-center justify-between gap-2"><Label htmlFor={id}>{name}</Label><output htmlFor={id} className="text-xs tabular-nums text-muted-foreground">{value}</output></div>
    <input id={id} type="range" className="block w-full accent-foreground" min={min} max={max} value={value}
      onChange={event => onChange(Number(event.target.value))} />
  </div>;
}

function CoverArtworkEditor({ platform, onApply, onDone }: { platform: string; onApply?: (blob: Blob) => Promise<void>; onDone: () => void }) {
  const backgroundId = useId(), logoId = useId();
  const canvas = useRef<HTMLCanvasElement>(null);
  const preview = useRef<HTMLDivElement>(null);
  const images = useRef(new Set<ImageBitmap>());
  const mounted = useRef(false);
  const [background, setBackground] = useState<ImageBitmap | null>(null);
  const [logos, setLogos] = useState<ArtworkLogo[]>([]);
  const [selectedId, setSelectedId] = useState('');
  const [working, setWorking] = useState(false);
  const job = useRef(false);
  const [error, setError] = useState('');
  const active = logos.find(logo => logo.id === selectedId);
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
    if (canvas.current) drawArtwork(canvas.current, background, logos);
  }, [background, logos]);

  function change(id: string, values: Partial<ArtworkLogo>) {
    setLogos(previous => previous.map(logo => logo.id === id ? { ...logo, ...values } : logo));
  }
  function move(event: PointerEvent<HTMLButtonElement>, logo: ArtworkLogo) {
    const rect = preview.current?.getBoundingClientRect();
    if (!rect || !drag.current || drag.current.id !== event.pointerId) return;
    change(logo.id, { x: artworkPercent(event.clientX - rect.left - drag.current.x, rect.width),
      y: artworkPercent(event.clientY - rect.top - drag.current.y, rect.height) });
  }
  async function selectFile(file: File, isLogo: boolean) {
    if (job.current) return;
    job.current = true;
    setError(''); setWorking(true);
    try {
      const image = await loadArtworkFile(file);
      if (!mounted.current) { image.close(); return; }
      images.current.add(image);
      if (isLogo) {
        const id = crypto.randomUUID();
        setLogos(previous => [...previous, { id, name: file.name, image, x: 85, y: 80, size: 24,
          opacity: 100, tint: null, glow: 0, glowColor: '#ffffff' }]);
        setSelectedId(id);
      } else {
        if (background) { background.close(); images.current.delete(background); }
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
    if (!background || job.current) return;
    job.current = true;
    setError(''); setWorking(true);
    try {
      const file = await exportArtwork(background, logos);
      if (!mounted.current) return;
      if (onApply) { await onApply(file); if (mounted.current) onDone(); }
      else {
        const url = URL.createObjectURL(file);
        const link = document.createElement('a');
        link.href = url; link.download = 'profile-cover.webp'; link.click();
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
      <canvas ref={canvas} width={ARTWORK_WIDTH} height={ARTWORK_HEIGHT} aria-label={platform + ' cover artwork preview'} className="block aspect-video w-full" />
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

    <div className="grid gap-3 sm:grid-cols-2">
      <div className="space-y-1.5">
        <Label htmlFor={backgroundId}>Background image</Label>
        <Input id={backgroundId} type="file" accept="image/png,image/jpeg,image/webp" disabled={working}
          onChange={event => { const file = event.target.files?.[0]; event.target.value = ''; if (file) void selectFile(file, false); }} />
      </div>
      <div className="space-y-1.5">
        <Label htmlFor={logoId}>Add a logo ({logos.length}/3)</Label>
        <Input id={logoId} type="file" accept="image/png,image/jpeg,image/webp" disabled={!background || working || logos.length >= 3}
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
          active.image.close(); images.current.delete(active.image);
          setLogos(rest); setSelectedId(rest.at(-1)?.id ?? '');
        }}><IconTrash aria-hidden /></Button>
      </div>
      <div className="grid gap-3 sm:grid-cols-2">
        <Slider name="Horizontal position (%)" value={active.x} onChange={x => change(active.id, { x })} />
        <Slider name="Vertical position (%)" value={active.y} onChange={y => change(active.id, { y })} />
        <Slider name="Logo size (%)" value={active.size} min={5} max={85} onChange={size => change(active.id, { size })} />
        <Slider name="Logo opacity (%)" value={active.opacity} onChange={opacity => change(active.id, { opacity })} />
        <Slider name="Glow (px)" value={active.glow} max={60} onChange={glow => change(active.id, { glow })} />
        <label className="flex flex-wrap items-center justify-between gap-2 text-sm">Glow color
          <Input type="color" value={active.glowColor} className="w-14 p-1" onChange={event => change(active.id, { glowColor: event.target.value })} /></label>
      </div>
      <div className="flex flex-wrap gap-2">
        <Button type="button" size="sm" variant={active.tint ? 'outline' : 'secondary'} onClick={() => change(active.id, { tint: null })}>Original colors</Button>
        <Button type="button" size="sm" variant={active.tint === '#ffffff' ? 'secondary' : 'outline'} onClick={() => change(active.id, { tint: '#ffffff' })}>White logo</Button>
        <Button type="button" size="sm" variant={active.glow ? 'outline' : 'secondary'} onClick={() => change(active.id, { glow: 0 })}>No glow</Button>
        <Button type="button" size="sm" variant={active.glow === 24 ? 'secondary' : 'outline'} onClick={() => change(active.id, { glow: 24, glowColor: active.tint ?? '#ffffff' })}>Soft glow</Button>
        <label className="flex items-center gap-2 text-sm">Logo tint
          <Input type="color" value={active.tint ?? '#ffffff'} className="w-14 p-1" onInput={event => change(active.id, { tint: event.currentTarget.value })} /></label>
      </div>
    </fieldset>}
    {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
    <div className="flex flex-wrap items-center justify-between gap-3">
      <p className="max-w-sm text-xs text-muted-foreground">{onApply
        ? 'Saves one WebP to Guild Media and sets it as the draft cover. Anyone with the image link can view it.'
        : 'Artwork is rendered on this device. Download it to keep a copy.'}</p>
      <Button type="button" disabled={!background || working} onClick={() => void finish()}>
        {working ? 'Working…' : onApply ? 'Use as cover' : 'Download WebP'}
      </Button>
    </div>
  </div>;
}

export function CreatorArtworkDialog({ platform, onApply, disabled }: {
  platform: string; onApply?: (blob: Blob) => Promise<void>; disabled?: boolean;
}) {
  const [open, setOpen] = useState(false);
  return <Dialog open={open} onOpenChange={setOpen}>
    <DialogTrigger asChild><Button type="button" variant="outline" size="sm" disabled={disabled}>
      <IconPlus aria-hidden />Design cover
    </Button></DialogTrigger>
    <DialogContent className="max-h-[90dvh] overflow-y-auto sm:max-w-3xl">
      <DialogHeader>
        <DialogTitle>{platform} cover artwork</DialogTitle>
        <DialogDescription>Layer logos on a 16:9 image. Use transparent logos for the cleanest glow.</DialogDescription>
      </DialogHeader>
      {open && <CoverArtworkEditor platform={platform} onApply={onApply} onDone={() => setOpen(false)} />}
    </DialogContent>
  </Dialog>;
}
