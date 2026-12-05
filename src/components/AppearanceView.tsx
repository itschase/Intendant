import { useState } from 'react';
import {
  IconAlertTriangle as AlertTriangle,
  IconDeviceDesktop as Monitor,
  IconPalette as Palette,
  IconRefresh as RefreshCw,
  IconRotate as RotateCcw,
  IconShield as Shield,
  IconDeviceMobile as Smartphone,
} from '@tabler/icons-react';
import type {
  AppearanceAvatarFrame,
  AppearanceBackgroundPattern,
  AppearancePresetId,
  AppearanceProfileEffect,
  AppearanceSurfaceStyle,
  GuildAppearanceResponse,
  GuildAppearanceSettings,
} from '../../shared/types';
import { GuildAvatar } from '@/components/GuildAvatar';
import { StatusBadge } from '@/components/StatusBadge';
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert';
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from '@/components/ui/alert-dialog';
import { AspectRatio } from '@/components/ui/aspect-ratio';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Checkbox } from '@/components/ui/checkbox';
import { Input } from '@/components/ui/input';
import { RadioGroup, RadioGroupItem } from '@/components/ui/radio-group';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { Separator } from '@/components/ui/separator';
import { Skeleton } from '@/components/ui/skeleton';
import { formatLocalTime } from '@/lib/audit-format';

interface AppearanceViewProps {
  appearance: GuildAppearanceResponse | null;
  loading: boolean;
  saving: boolean;
  error: string | null;
  actionError?: string | null;
  isFixture: boolean;
  previewMode: 'desktop' | 'mobile';
  onPreviewModeChange: (mode: 'desktop' | 'mobile') => void;
  onRefresh: () => void;
  onSave: (
    patch: Partial<GuildAppearanceSettings> & { botNickname?: string | null },
  ) => Promise<void> | void;
  onReset: () => Promise<void> | void;
}

const PRESET_OPTIONS: Array<{
  id: AppearancePresetId;
  label: string;
  description: string;
}> = [
  {
    id: 'neutral_graphite',
    label: 'Neutral Graphite',
    description: 'Balanced charcoal surface and standard neutral borders.',
  },
  {
    id: 'charcoal_contrast',
    label: 'Charcoal Contrast',
    description: 'Higher contrast card edges on deep neutral canvas.',
  },
  {
    id: 'obsidian_border',
    label: 'Obsidian Border',
    description: 'Crisp hairline framing across diagnostic panels.',
  },
  {
    id: 'warm_ash',
    label: 'Warm Ash',
    description: 'Subtly softened neutral charcoal tone.',
  },
];

function validateHttpsAssetUrl(raw: string): string | null {
  const trimmed = raw.trim();
  if (!trimmed) return null;
  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    return 'Enter a valid HTTPS image URL or leave blank.';
  }
  if (parsed.protocol !== 'https:') {
    return 'Custom background URLs must use https://.';
  }
  if (/\.svg(?:$|\?)/i.test(parsed.pathname)) {
    return 'SVG images are blocked for custom backgrounds. Use PNG, WebP, JPG, or GIF.';
  }
  return null;
}

export function AppearanceView(props: AppearanceViewProps) {
  const { appearance, loading, error, onRefresh } = props;

  if (loading && !appearance) {
    return (
      <div className="space-y-4">
        <Skeleton className="h-8 w-56" />
        <Skeleton className="h-44 w-full" />
        <Skeleton className="h-64 w-full" />
      </div>
    );
  }

  if (error && !appearance) {
    return (
      <Alert variant="destructive">
        <AlertTriangle className="size-4" aria-hidden="true" />
        <AlertTitle>Could not load appearance settings</AlertTitle>
        <AlertDescription className="mt-2 space-y-2">
          <p>{error}</p>
          <Button variant="outline" size="sm" onClick={onRefresh}>
            <RefreshCw className="size-3.5" aria-hidden="true" />
            <span>Retry</span>
          </Button>
        </AlertDescription>
      </Alert>
    );
  }

  if (!appearance) return null;

  return (
    <AppearanceViewBody
      key={`${appearance.guild.id}:${appearance.settings.version}:${appearance.settings.updatedAt}:${appearance.botNickname.current ?? ''}`}
      {...props}
      appearance={appearance}
    />
  );
}

function AppearanceViewBody({
  appearance,
  loading,
  saving,
  actionError,
  isFixture,
  previewMode,
  onPreviewModeChange,
  onRefresh,
  onSave,
  onReset,
}: AppearanceViewProps & { appearance: GuildAppearanceResponse }) {
  const settings = appearance.settings;

  const [presetId, setPresetId] = useState<AppearancePresetId>(settings.presetId);
  const [surfaceStyle, setSurfaceStyle] = useState<AppearanceSurfaceStyle>(settings.surfaceStyle);
  const [backgroundPattern, setBackgroundPattern] = useState<AppearanceBackgroundPattern>(settings.backgroundPattern);
  const [customBackgroundUrl, setCustomBackgroundUrl] = useState<string>(settings.customBackgroundUrl ?? '');
  const [avatarFrame, setAvatarFrame] = useState<AppearanceAvatarFrame>(settings.avatarFrame);
  const [profileEffect, setProfileEffect] = useState<AppearanceProfileEffect>(settings.profileEffect);
  const [reducedMotionFallback, setReducedMotionFallback] = useState<boolean>(settings.reducedMotionFallback);
  const [nicknameDraft, setNicknameDraft] = useState<string>(appearance.botNickname.current ?? '');

  const [confirmNickOpen, setConfirmNickOpen] = useState(false);
  const [confirmResetOpen, setConfirmResetOpen] = useState(false);

  const assetUrlError = validateHttpsAssetUrl(customBackgroundUrl);

  const handleSaveWorkspace = () => {
    if (assetUrlError) return;
    void onSave({
      presetId,
      surfaceStyle,
      backgroundPattern,
      customBackgroundUrl: customBackgroundUrl.trim() || null,
      avatarFrame,
      profileEffect,
      reducedMotionFallback,
    });
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="space-y-1">
          <h1 className="text-[28px] leading-[1.2] font-semibold text-foreground sm:text-[32px]">
            Appearance
          </h1>
          <p className="text-sm font-normal leading-relaxed text-muted-foreground">
            {isFixture
              ? `Simulated Discord server assets and Intendant workspace styling for ${appearance.guild.name}.`
              : `View Discord server assets, optionally update Intendant’s server nickname, and customize this dashboard for ${appearance.guild.name}.`}
          </p>
        </div>

        <Button
          variant="outline"
          size="sm"
          onClick={onRefresh}
          disabled={loading}
        >
          <RefreshCw
            className={`size-3.5 ${loading ? 'animate-spin' : ''}`}
            aria-hidden="true"
          />
          <span>Refresh</span>
        </Button>
      </div>

      {actionError ? (
        <Alert variant="destructive">
          <AlertTitle className="text-sm font-medium">Update failed</AlertTitle>
          <AlertDescription className="text-sm">{actionError}</AlertDescription>
        </Alert>
      ) : null}

      <Card>
        <CardHeader>
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <CardTitle className="text-[18px] leading-[1.35] font-semibold">
                Discord server identity &amp; assets
              </CardTitle>
              <CardDescription className="text-sm">
                Read directly from Discord. Updating server icons, banners, or invites is managed in Discord Server Settings.
              </CardDescription>
            </div>
            <Badge variant="outline">Discord source</Badge>
          </div>
        </CardHeader>
        <CardContent className="space-y-5">
          <p className="text-sm text-muted-foreground">{appearance.discordFieldNotice}</p>

          <div className="grid gap-4 md:grid-cols-3">
            <div className="space-y-2">
              <p className="text-sm font-medium text-foreground">
                Server icon {appearance.discordAssets.iconAnimated ? '(animated GIF)' : ''}
              </p>
              <div className="flex h-28 items-center justify-center rounded-md border border-border bg-muted/30">
                <GuildAvatar
                  name={appearance.guild.name}
                  guildId={appearance.guild.id}
                  iconHash={appearance.guild.iconHash}
                  size="lg"
                  frame={avatarFrame}
                />
              </div>
            </div>

            <div className="space-y-2">
              <p className="text-sm font-medium text-foreground">
                Server banner {appearance.discordAssets.bannerAnimated ? '(animated GIF)' : ''}
              </p>
              <AspectRatio
                ratio={16 / 9}
                className="overflow-hidden rounded-md border border-border bg-muted/30 flex items-center justify-center"
              >
                {appearance.discordAssets.bannerUrl ? (
                  <img
                    src={appearance.discordAssets.bannerUrl}
                    alt={`${appearance.guild.name} Discord banner`}
                    className="h-full w-full object-cover"
                    referrerPolicy="no-referrer"
                  />
                ) : (
                  <span className="text-sm text-muted-foreground">No Discord banner</span>
                )}
              </AspectRatio>
            </div>

            <div className="space-y-2">
              <p className="text-sm font-medium text-foreground">Invite splash</p>
              <AspectRatio
                ratio={16 / 9}
                className="overflow-hidden rounded-md border border-border bg-muted/30 flex items-center justify-center"
              >
                {appearance.discordAssets.splashUrl ? (
                  <img
                    src={appearance.discordAssets.splashUrl}
                    alt={`${appearance.guild.name} invite splash`}
                    className="h-full w-full object-cover"
                    referrerPolicy="no-referrer"
                  />
                ) : (
                  <span className="text-sm text-muted-foreground">No invite splash</span>
                )}
              </AspectRatio>
            </div>
          </div>

          <Separator />

          <div className="space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <p className="text-sm font-medium text-foreground">
                  Discord bot nickname (changes Discord)
                </p>
                <p className="text-sm text-muted-foreground">
                  {appearance.botNickname.reason}
                </p>
              </div>
              <StatusBadge
                tone={appearance.botNickname.editable ? 'success' : 'warning'}
                label={appearance.botNickname.editable ? 'Editable' : 'Locked'}
              />
            </div>

            <div className="flex flex-wrap items-center gap-2 max-w-md">
              <Input
                aria-label="Discord bot nickname"
                placeholder="Intendant (default)"
                maxLength={32}
                value={nicknameDraft}
                disabled={!appearance.botNickname.editable || saving}
                onChange={(e) => setNicknameDraft(e.target.value)}
              />
              <Button
                type="button"
                variant="outline"
                size="sm"
                disabled={!appearance.botNickname.editable || saving}
                onClick={() => setConfirmNickOpen(true)}
              >
                <Shield className="size-3.5" aria-hidden="true" />
                <span>Update nickname in Discord</span>
              </Button>
            </div>
          </div>
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <CardTitle className="text-[18px] leading-[1.35] font-semibold">
                Intendant workspace styling
              </CardTitle>
              <CardDescription className="text-sm">
                Saved only inside Intendant for this server (version v{settings.version}). Does not modify Discord.
              </CardDescription>
            </div>
            <Badge variant="secondary">Intendant only</Badge>
          </div>
        </CardHeader>
        <CardContent className="space-y-6">
          <div className="grid gap-6 lg:grid-cols-2">
            <div className="space-y-5">
              <div className="space-y-2.5">
                <p className="text-sm font-medium text-foreground">Neutral theme preset</p>
                <RadioGroup
                  value={presetId}
                  onValueChange={(value) => setPresetId(value as AppearancePresetId)}
                >
                  {PRESET_OPTIONS.map((opt) => (
                    <label
                      key={opt.id}
                      className="flex items-start gap-3 rounded-md border border-border p-3 cursor-pointer"
                    >
                      <RadioGroupItem value={opt.id} className="mt-0.5" />
                      <div>
                        <p className="text-sm font-medium text-foreground">{opt.label}</p>
                        <p className="text-sm text-muted-foreground">{opt.description}</p>
                      </div>
                    </label>
                  ))}
                </RadioGroup>
              </div>

              <div className="grid gap-4 sm:grid-cols-2">
                <div className="space-y-1.5">
                  <label htmlFor="surface-style-select" className="text-sm font-medium">
                    Surface style
                  </label>
                  <Select
                    value={surfaceStyle}
                    onValueChange={(v) => setSurfaceStyle(v as AppearanceSurfaceStyle)}
                  >
                    <SelectTrigger id="surface-style-select">
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="solid">Solid neutral</SelectItem>
                      <SelectItem value="subtle_grid">Subtle grid</SelectItem>
                      <SelectItem value="framed">Framed card borders</SelectItem>
                    </SelectContent>
                  </Select>
                </div>

                <div className="space-y-1.5">
                  <label htmlFor="bg-pattern-select" className="text-sm font-medium">
                    Background pattern
                  </label>
                  <Select
                    value={backgroundPattern}
                    onValueChange={(v) => setBackgroundPattern(v as AppearanceBackgroundPattern)}
                  >
                    <SelectTrigger id="bg-pattern-select">
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="none">None</SelectItem>
                      <SelectItem value="dot_matrix">Dot matrix</SelectItem>
                      <SelectItem value="hairline_grid">Hairline grid</SelectItem>
                    </SelectContent>
                  </Select>
                </div>

                <div className="space-y-1.5">
                  <label htmlFor="avatar-frame-select" className="text-sm font-medium">
                    Server avatar frame
                  </label>
                  <Select
                    value={avatarFrame}
                    onValueChange={(v) => setAvatarFrame(v as AppearanceAvatarFrame)}
                  >
                    <SelectTrigger id="avatar-frame-select">
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="rounded">Rounded</SelectItem>
                      <SelectItem value="square_bordered">Square bordered</SelectItem>
                      <SelectItem value="ring_subtle">Subtle ring</SelectItem>
                    </SelectContent>
                  </Select>
                </div>

                <div className="space-y-1.5">
                  <label htmlFor="profile-effect-select" className="text-sm font-medium">
                    Profile header effect
                  </label>
                  <Select
                    value={profileEffect}
                    onValueChange={(v) => setProfileEffect(v as AppearanceProfileEffect)}
                  >
                    <SelectTrigger id="profile-effect-select">
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="none">None</SelectItem>
                      <SelectItem value="subtle_sheen">Subtle sheen</SelectItem>
                      <SelectItem value="status_pulse">Status border highlight</SelectItem>
                    </SelectContent>
                  </Select>
                </div>
              </div>

              <div className="space-y-1.5">
                <label htmlFor="custom-bg-url" className="text-sm font-medium">
                  Custom background image URL (HTTPS, non-SVG)
                </label>
                <Input
                  id="custom-bg-url"
                  placeholder="https://cdn.example.com/server-surface.webp"
                  value={customBackgroundUrl}
                  onChange={(e) => setCustomBackgroundUrl(e.target.value)}
                />
                {assetUrlError ? (
                  <p role="alert" className="text-sm text-destructive">
                    {assetUrlError}
                  </p>
                ) : (
                  <p className="text-[13px] text-muted-foreground">
                    Validated for HTTPS-only non-SVG images. Leave blank to use the selected neutral surface.
                  </p>
                )}
              </div>

              <label className="flex items-start gap-2.5 text-sm cursor-pointer">
                <Checkbox
                  checked={reducedMotionFallback}
                  onCheckedChange={(checked) => setReducedMotionFallback(checked === true)}
                />
                <div className="space-y-0.5">
                  <span className="font-medium text-foreground">
                    Enforce reduced-motion fallback
                  </span>
                  <p className="text-muted-foreground">
                    Disables animated sheen or transitions automatically when OS reduced-motion is enabled.
                  </p>
                </div>
              </label>

              <div className="flex flex-wrap items-center gap-2 pt-1">
                <Button
                  type="button"
                  size="sm"
                  disabled={saving || Boolean(assetUrlError)}
                  onClick={handleSaveWorkspace}
                >
                  <Palette className="size-3.5" aria-hidden="true" />
                  <span>{saving ? 'Saving...' : 'Save workspace appearance'}</span>
                </Button>
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  disabled={saving}
                  onClick={() => setConfirmResetOpen(true)}
                >
                  <RotateCcw className="size-3.5" aria-hidden="true" />
                  <span>Reset to defaults</span>
                </Button>
                <span className="text-[13px] text-muted-foreground tabular-nums">
                  Version {settings.version} · Updated {formatLocalTime(settings.updatedAt)}
                </span>
              </div>
            </div>

            <div className="space-y-3">
              <div className="flex items-center justify-between">
                <p className="text-sm font-medium text-foreground">Live surface preview</p>
                <div className="flex items-center gap-1">
                  <Button
                    type="button"
                    variant={previewMode === 'desktop' ? 'secondary' : 'ghost'}
                    size="sm"
                    onClick={() => onPreviewModeChange('desktop')}
                  >
                    <Monitor className="size-3.5" aria-hidden="true" />
                    <span>Desktop</span>
                  </Button>
                  <Button
                    type="button"
                    variant={previewMode === 'mobile' ? 'secondary' : 'ghost'}
                    size="sm"
                    onClick={() => onPreviewModeChange('mobile')}
                  >
                    <Smartphone className="size-3.5" aria-hidden="true" />
                    <span>Mobile</span>
                  </Button>
                </div>
              </div>

              <div
                data-preview-mode={previewMode}
                data-preset={presetId}
                data-surface={surfaceStyle}
                data-pattern={backgroundPattern}
                className={`rounded-lg border border-border bg-background p-4 transition-all ${
                  previewMode === 'mobile' ? 'mx-auto max-w-[320px]' : 'w-full'
                } ${surfaceStyle === 'framed' ? 'ring-1 ring-border' : ''}`}
                style={
                  customBackgroundUrl && !assetUrlError
                    ? {
                        backgroundImage: `linear-gradient(rgba(12,12,12,0.82), rgba(12,12,12,0.88)), url("${customBackgroundUrl.trim()}")`,
                        backgroundSize: 'cover',
                        backgroundPosition: 'center',
                      }
                    : undefined
                }
              >
                <div className="rounded-md border border-border bg-card/95 p-4 space-y-3">
                  <div className="flex items-center gap-3">
                    <GuildAvatar
                      name={appearance.guild.name}
                      guildId={appearance.guild.id}
                      iconHash={appearance.guild.iconHash}
                      size="lg"
                      frame={avatarFrame}
                    />
                    <div className="min-w-0">
                      <p className="truncate text-sm font-semibold text-foreground">
                        {appearance.guild.name}
                      </p>
                      <p className="text-[13px] text-muted-foreground">
                        {PRESET_OPTIONS.find((p) => p.id === presetId)?.label} · {previewMode === 'mobile' ? 'Compact mobile' : 'Desktop workspace'}
                      </p>
                    </div>
                  </div>
                  <div className="flex flex-wrap gap-1.5">
                    <Badge variant="outline" className="text-xs">
                      Frame: {avatarFrame.replace('_', ' ')}
                    </Badge>
                    <Badge variant="outline" className="text-xs">
                      Pattern: {backgroundPattern.replace('_', ' ')}
                    </Badge>
                    <Badge variant="outline" className="text-xs">
                      Effect: {profileEffect.replace('_', ' ')}
                    </Badge>
                  </div>
                </div>
              </div>
            </div>
          </div>
        </CardContent>
      </Card>

      <AlertDialog open={confirmNickOpen} onOpenChange={setConfirmNickOpen}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Update bot nickname in Discord?</AlertDialogTitle>
            <AlertDialogDescription>
              This sends a write to Discord for {appearance.guild.name} and records an audit event. Leave blank to clear the custom nickname.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancel</AlertDialogCancel>
            <AlertDialogAction
              onClick={() => {
                setConfirmNickOpen(false);
                void onSave({
                  botNickname: nicknameDraft.trim() || null,
                });
              }}
            >
              Apply to Discord
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      <AlertDialog open={confirmResetOpen} onOpenChange={setConfirmResetOpen}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Reset Intendant workspace appearance?</AlertDialogTitle>
            <AlertDialogDescription>
              Restores Neutral Graphite defaults for {appearance.guild.name} and increments the saved settings version. Your Discord server assets and bot nickname are untouched.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancel</AlertDialogCancel>
            <AlertDialogAction
              onClick={() => {
                setConfirmResetOpen(false);
                void onReset();
              }}
            >
              Reset styling
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}
