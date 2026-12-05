import { useEffect, useRef, useState } from 'react';
import { IconPhotoPlus as PhotoPlus } from '@tabler/icons-react';
import type { GuildMediaAsset } from '../../shared/types';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';

interface BrandedCardModalProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  guildName: string;
  mediaAssets: GuildMediaAsset[];
  saving: boolean;
  onSaveCard: (input: {
    name: string;
    dataUri: string;
    cardConfig: Record<string, unknown>;
  }) => Promise<void>;
}

const BG_PRESETS = [
  { id: '#18181b', label: 'Neutral Graphite (#18181b)' },
  { id: '#09090b', label: 'Deep Charcoal (#09090b)' },
  { id: '#27272a', label: 'Slate Zinc (#27272a)' },
  { id: '#262626', label: 'Warm Neutral (#262626)' },
];

export function BrandedCardModal({
  open,
  onOpenChange,
  guildName,
  mediaAssets,
  saving,
  onSaveCard,
}: BrandedCardModalProps) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const [name, setName] = useState(`${guildName} Stream Card`);
  const [headline, setHeadline] = useState(`${guildName} Broadcast`);
  const [subtitle, setSubtitle] = useState('Live event & community update');
  const [bgPreset, setBgPreset] = useState('#18181b');
  const [bgImageUrl, setBgImageUrl] = useState('');
  const [logoAssetId, setLogoAssetId] = useState('none');
  const [logoPos, setLogoPos] = useState<'top-left' | 'center' | 'bottom-right'>('top-left');
  const [cropMode, setCropMode] = useState<'cover' | 'contain'>('cover');
  const [scrimOpacity, setScrimOpacity] = useState(0.5);
  const [renderError, setRenderError] = useState<string | null>(null);

  useEffect(() => {
    if (!open) return;
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    let cancelled = false;

    const drawCard = async () => {
      setRenderError(null);
      const w = 1200;
      const h = 630;
      canvas.width = w;
      canvas.height = h;

      // Base background fill
      ctx.fillStyle = bgPreset;
      ctx.fillRect(0, 0, w, h);

      // Subtle architectural grid lines in neutral gray
      ctx.strokeStyle = 'rgba(255,255,255,0.06)';
      ctx.lineWidth = 1;
      for (let x = 0; x <= w; x += 60) {
        ctx.beginPath();
        ctx.moveTo(x, 0);
        ctx.lineTo(x, h);
        ctx.stroke();
      }
      for (let y = 0; y <= h; y += 60) {
        ctx.beginPath();
        ctx.moveTo(0, y);
        ctx.lineTo(w, y);
        ctx.stroke();
      }

      const loadSafeImage = (src: string): Promise<HTMLImageElement | null> =>
        new Promise((resolve) => {
          if (!src) return resolve(null);
          const img = new Image();
          img.crossOrigin = 'anonymous';
          img.onload = () => resolve(img);
          img.onerror = () => resolve(null);
          img.src = src;
        });

      const trimmedBgUrl = bgImageUrl.trim();
      if (trimmedBgUrl && trimmedBgUrl.startsWith('https://')) {
        const bgImg = await loadSafeImage(trimmedBgUrl);
        if (cancelled) return;
        if (bgImg) {
          const scale =
            cropMode === 'cover'
              ? Math.max(w / bgImg.width, h / bgImg.height)
              : Math.min(w / bgImg.width, h / bgImg.height);
          const drawW = bgImg.width * scale;
          const drawH = bgImg.height * scale;
          ctx.drawImage(bgImg, (w - drawW) / 2, (h - drawH) / 2, drawW, drawH);
        } else {
          setRenderError('Could not load cross-origin background image for export; falling back to solid neutral canvas.');
        }
      }

      // Scrim overlay
      ctx.fillStyle = `rgba(9, 9, 11, ${Math.min(0.85, Math.max(0, scrimOpacity))})`;
      ctx.fillRect(0, 0, w, h);

      // Outer border
      ctx.strokeStyle = 'rgba(255,255,255,0.16)';
      ctx.lineWidth = 2;
      ctx.strokeRect(24, 24, w - 48, h - 48);

      // Optional logo/avatar overlay
      const chosenLogo =
        logoAssetId !== 'none'
          ? mediaAssets.find((a) => a.id === logoAssetId)
          : undefined;
      if (chosenLogo) {
        const logoImg = await loadSafeImage(chosenLogo.previewUrl);
        if (cancelled) return;
        if (logoImg) {
          const size = 112;
          const lx =
            logoPos === 'top-left'
              ? 64
              : logoPos === 'center'
                ? (w - size) / 2
                : w - size - 64;
          const ly =
            logoPos === 'top-left'
              ? 64
              : logoPos === 'center'
                ? 110
                : h - size - 64;
          ctx.save();
          ctx.fillStyle = '#27272a';
          ctx.fillRect(lx - 4, ly - 4, size + 8, size + 8);
          ctx.drawImage(logoImg, lx, ly, size, size);
          ctx.restore();
        }
      }

      // Text block
      ctx.fillStyle = '#f4f4f5';
      ctx.font = '600 54px sans-serif';
      const titleY = logoPos === 'center' && chosenLogo ? 330 : 390;
      ctx.fillText(headline.trim().slice(0, 48) || guildName, 64, titleY, w - 128);

      ctx.fillStyle = '#a1a1aa';
      ctx.font = '400 28px sans-serif';
      ctx.fillText(subtitle.trim().slice(0, 72), 64, titleY + 54, w - 128);

      ctx.fillStyle = '#71717a';
      ctx.font = '500 22px monospace';
      ctx.fillText(guildName, 64, h - 64);
    };

    void drawCard();
    return () => {
      cancelled = true;
    };
  }, [
    open,
    bgPreset,
    bgImageUrl,
    logoAssetId,
    logoPos,
    cropMode,
    scrimOpacity,
    headline,
    subtitle,
    guildName,
    mediaAssets,
  ]);

  const handleSave = async () => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    let dataUri: string;
    try {
      dataUri = canvas.toDataURL('image/png');
    } catch {
      setRenderError('Browser security blocked exporting cross-origin background pixels. Clear external background URL or use a Guild Media asset.');
      return;
    }
    await onSaveCard({
      name: name.trim() || `${guildName} Card`,
      dataUri,
      cardConfig: {
        headline: headline.trim(),
        subtitle: subtitle.trim(),
        bgPreset,
        logoPos,
        cropMode,
        scrimOpacity,
      },
    });
    onOpenChange(false);
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-2xl">
        <DialogHeader>
          <DialogTitle>Create branded PNG card (1200×630)</DialogTitle>
          <DialogDescription>
            Composes a raster PNG banner using canvas for announcements, social alerts, or bot profile imagery. Saved privately inside {guildName} Guild Media.
          </DialogDescription>
        </DialogHeader>

        <div className="space-y-4">
          <div className="overflow-hidden rounded-md border border-border bg-muted/30">
            <canvas
              ref={canvasRef}
              className="aspect-[1200/630] w-full block"
              aria-label="Branded card canvas preview"
            />
          </div>

          {renderError ? (
            <p className="text-xs text-muted-foreground">{renderError}</p>
          ) : null}

          <div className="grid gap-3 sm:grid-cols-2">
            <div className="space-y-1.5">
              <Label htmlFor="card-asset-name">Asset name</Label>
              <Input
                id="card-asset-name"
                value={name}
                onChange={(e) => setName(e.target.value)}
              />
            </div>

            <div className="space-y-1.5">
              <Label htmlFor="card-bg-preset">Background color</Label>
              <Select value={bgPreset} onValueChange={setBgPreset}>
                <SelectTrigger id="card-bg-preset">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {BG_PRESETS.map((p) => (
                    <SelectItem key={p.id} value={p.id}>
                      {p.label}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>

            <div className="space-y-1.5">
              <Label htmlFor="card-headline">Headline text</Label>
              <Input
                id="card-headline"
                maxLength={48}
                value={headline}
                onChange={(e) => setHeadline(e.target.value)}
              />
            </div>

            <div className="space-y-1.5">
              <Label htmlFor="card-subtitle">Subtitle</Label>
              <Input
                id="card-subtitle"
                maxLength={72}
                value={subtitle}
                onChange={(e) => setSubtitle(e.target.value)}
              />
            </div>

            <div className="space-y-1.5">
              <Label htmlFor="card-bg-url">Optional background image (HTTPS)</Label>
              <Input
                id="card-bg-url"
                placeholder="https://cdn.example.com/backdrop.png"
                value={bgImageUrl}
                onChange={(e) => setBgImageUrl(e.target.value)}
              />
            </div>

            <div className="space-y-1.5">
              <Label htmlFor="card-crop-mode">Image crop mode</Label>
              <Select
                value={cropMode}
                onValueChange={(v) => setCropMode(v as 'cover' | 'contain')}
              >
                <SelectTrigger id="card-crop-mode">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="cover">Cover (fill frame)</SelectItem>
                  <SelectItem value="contain">Contain (fit whole image)</SelectItem>
                </SelectContent>
              </Select>
            </div>

            <div className="space-y-1.5">
              <Label htmlFor="card-logo-asset">Logo overlay from Guild Media</Label>
              <Select value={logoAssetId} onValueChange={setLogoAssetId}>
                <SelectTrigger id="card-logo-asset">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="none">No logo overlay</SelectItem>
                  {mediaAssets.map((a) => (
                    <SelectItem key={a.id} value={a.id}>
                      {a.name}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>

            <div className="space-y-1.5">
              <Label htmlFor="card-logo-pos">Logo position</Label>
              <Select
                value={logoPos}
                onValueChange={(v) =>
                  setLogoPos(v as 'top-left' | 'center' | 'bottom-right')
                }
              >
                <SelectTrigger id="card-logo-pos">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="top-left">Top left</SelectItem>
                  <SelectItem value="center">Top center</SelectItem>
                  <SelectItem value="bottom-right">Bottom right</SelectItem>
                </SelectContent>
              </Select>
            </div>
          </div>

          <div className="space-y-1.5">
            <Label htmlFor="card-scrim">
              Dark scrim opacity ({Math.round(scrimOpacity * 100)}%)
            </Label>
            <input
              id="card-scrim"
              type="range"
              min={0}
              max={0.85}
              step={0.05}
              value={scrimOpacity}
              onChange={(e) => setScrimOpacity(Number.parseFloat(e.target.value))}
              className="w-full accent-zinc-300"
            />
          </div>
        </div>

        <DialogFooter>
          <Button
            type="button"
            variant="outline"
            onClick={() => onOpenChange(false)}
          >
            Cancel
          </Button>
          <Button type="button" disabled={saving} onClick={() => void handleSave()}>
            <PhotoPlus className="size-3.5" aria-hidden="true" />
            <span>{saving ? 'Saving card...' : 'Save to Guild Media'}</span>
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
