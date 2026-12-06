import { useState, type ChangeEvent } from 'react';
import {
  IconAlertTriangle as AlertTriangle,
  IconDeviceDesktop as Monitor,
  IconPalette as Palette,
  IconPlus as Plus,
  IconRefresh as RefreshCw,
  IconRotate as RotateCcw,
  IconShield as Shield,
  IconDeviceMobile as Smartphone,
  IconTrash as Trash2,
  IconUpload as Upload,
  IconWebhook as WebhookIcon,
} from '@tabler/icons-react';
import type {
  AppearanceAvatarFrame,
  AppearanceBackgroundPattern,
  AppearancePresetId,
  AppearanceProfileEffect,
  AppearanceSurfaceStyle,
  GuildAppearanceResponse,
  GuildAppearanceSettings,
  GuildWebhookRecord,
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
import { Label } from '@/components/ui/label';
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
import { Textarea } from '@/components/ui/textarea';
import { formatLocalTime } from '@/lib/audit-format';

interface AppearanceViewProps {
  appearance: GuildAppearanceResponse | null;
  webhooks?: GuildWebhookRecord[];
  loading: boolean;
  saving: boolean;
  error: string | null;
  actionError?: string | null;
  isFixture: boolean;
  previewMode: 'desktop' | 'mobile';
  onPreviewModeChange: (mode: 'desktop' | 'mobile') => void;
  onRefresh: () => void;
  onSave: (
    patch: Partial<GuildAppearanceSettings> & {
      botNickname?: string | null;
      botProfile?: {
        nick?: string | null;
        bio?: string | null;
        avatarDataUri?: string | null;
        bannerDataUri?: string | null;
        avatarAssetId?: string | null;
        bannerAssetId?: string | null;
      };
    },
  ) => Promise<void> | void;
  onSaveSenderProfile?: (input: {
    id?: string;
    name: string;
    avatarUrl?: string | null;
    defaultWebhookId?: string | null;
  }) => Promise<boolean>;
  onDeleteSenderProfile?: (profileId: string) => Promise<void> | void;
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
    return 'SVG images are blocked. Use PNG, WebP, JPG, or GIF.';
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
      key={`${appearance.guild.id}:${appearance.settings.version}:${appearance.settings.updatedAt}:${appearance.botProfile.verifiedAt ?? ''}:${appearance.botNickname.current ?? ''}`}
      {...props}
      appearance={appearance}
    />
  );
}

function AppearanceViewBody({
  appearance,
  webhooks = [],
  loading,
  saving,
  actionError,
  isFixture,
  previewMode,
  onPreviewModeChange,
  onRefresh,
  onSave,
  onSaveSenderProfile,
  onDeleteSenderProfile,
  onReset,
}: AppearanceViewProps & { appearance: GuildAppearanceResponse }) {
  const settings = appearance.settings;

  // Section 1: Discord Server Bot Profile
  const [nicknameDraft, setNicknameDraft] = useState<string>(appearance.botProfile.nick ?? '');
  const [bioDraft, setBioDraft] = useState<string>(appearance.botProfile.bio ?? '');
  const [avatarDataUri, setAvatarDataUri] = useState<string | null | undefined>(undefined);
  const [bannerDataUri, setBannerDataUri] = useState<string | null | undefined>(undefined);
  const [avatarAssetId, setAvatarAssetId] = useState<string>('keep');
  const [bannerAssetId, setBannerAssetId] = useState<string>('keep');
  const [imageReadError, setImageReadError] = useState<string | null>(null);

  // Section 2: Webhook Sender Identities
  const [senderName, setSenderName] = useState('');
  const [senderAvatarUrl, setSenderAvatarUrl] = useState('');
  const [senderDefaultHookId, setSenderDefaultHookId] = useState('none');

  // Section 3: Intendant Workspace Styling
  const [presetId, setPresetId] = useState<AppearancePresetId>(settings.presetId);
  const [surfaceStyle, setSurfaceStyle] = useState<AppearanceSurfaceStyle>(settings.surfaceStyle);
  const [backgroundPattern, setBackgroundPattern] = useState<AppearanceBackgroundPattern>(settings.backgroundPattern);
  const [customBackgroundUrl, setCustomBackgroundUrl] = useState<string>(settings.customBackgroundUrl ?? '');
  const [avatarFrame, setAvatarFrame] = useState<AppearanceAvatarFrame>(settings.avatarFrame);
  const [profileEffect, setProfileEffect] = useState<AppearanceProfileEffect>(settings.profileEffect);
  const [reducedMotionFallback, setReducedMotionFallback] = useState<boolean>(settings.reducedMotionFallback);

  const [confirmBotProfileOpen, setConfirmBotProfileOpen] = useState(false);
  const [confirmResetOpen, setConfirmResetOpen] = useState(false);

  const assetUrlError = validateHttpsAssetUrl(customBackgroundUrl);
  const senderUrlError = validateHttpsAssetUrl(senderAvatarUrl);

  const handleBotImageFile = (
    event: ChangeEvent<HTMLInputElement>,
    target: 'avatar' | 'banner',
  ) => {
    setImageReadError(null);
    const file = event.target.files?.[0];
    if (!file) return;
    if (file.size > 512 * 1024) {
      setImageReadError('Discord bot profile uploads must be 512 KB or smaller.');
      return;
    }
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === 'string') {
        if (target === 'avatar') {
          setAvatarDataUri(reader.result);
          setAvatarAssetId('uploaded');
        } else {
          setBannerDataUri(reader.result);
          setBannerAssetId('uploaded');
        }
      }
    };
    reader.readAsDataURL(file);
    event.target.value = '';
  };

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

  const applyBotProfile = () => {
    const profilePatch: NonNullable<Parameters<typeof onSave>[0]['botProfile']> = {
      nick: nicknameDraft.trim() || null,
      bio: bioDraft.trim() || null,
    };
    if (avatarAssetId === 'clear') {
      profilePatch.avatarDataUri = null;
    } else if (avatarAssetId === 'uploaded' && avatarDataUri) {
      profilePatch.avatarDataUri = avatarDataUri;
    } else if (avatarAssetId !== 'keep') {
      profilePatch.avatarAssetId = avatarAssetId;
    }

    if (bannerAssetId === 'clear') {
      profilePatch.bannerDataUri = null;
    } else if (bannerAssetId === 'uploaded' && bannerDataUri) {
      profilePatch.bannerDataUri = bannerDataUri;
    } else if (bannerAssetId !== 'keep') {
      profilePatch.bannerAssetId = bannerAssetId;
    }

    void onSave({
      botNickname: nicknameDraft.trim() || null,
      botProfile: profilePatch,
    });
  };

  const effectiveBotAvatarPreview =
    avatarAssetId === 'clear'
      ? null
      : avatarAssetId === 'uploaded' && avatarDataUri
        ? avatarDataUri
        : avatarAssetId !== 'keep'
          ? (appearance.mediaAssets.find((a) => a.id === avatarAssetId)?.previewUrl ?? null)
          : appearance.botProfile.avatarUrl;

  const effectiveBotBannerPreview =
    bannerAssetId === 'clear'
      ? null
      : bannerAssetId === 'uploaded' && bannerDataUri
        ? bannerDataUri
        : bannerAssetId !== 'keep'
          ? (appearance.mediaAssets.find((a) => a.id === bannerAssetId)?.previewUrl ?? null)
          : appearance.botProfile.bannerUrl;

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="space-y-1">
          <h1 className="text-[28px] leading-[1.2] font-semibold text-foreground sm:text-[32px]">
            Appearance
          </h1>
          <p className="text-sm font-normal leading-relaxed text-muted-foreground">
            {isFixture
              ? `Server-level bot branding, webhook sender identities, and dashboard workspace styling for ${appearance.guild.name} (simulated).`
              : `Configure Intendant’s per-server Discord profile, reusable webhook identities, and dashboard workspace styling for ${appearance.guild.name}.`}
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

      {actionError || imageReadError ? (
        <Alert variant="destructive">
          <AlertTitle className="text-sm font-medium">Update failed</AlertTitle>
          <AlertDescription className="text-sm">{actionError || imageReadError}</AlertDescription>
        </Alert>
      ) : null}

      {/* Section 1: Discord Server Assets & Bot Profile */}
      <Card>
        <CardHeader>
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <CardTitle className="text-[18px] leading-[1.35] font-semibold">
                Discord server &amp; bot profile
              </CardTitle>
              <CardDescription className="text-sm">
                Server icon, banner, and invite splash are read from Discord. Bot nickname, bio, avatar, and banner update Intendant’s per-server profile inside {appearance.guild.name}.
              </CardDescription>
            </div>
            <Badge variant="outline">Changes Discord ({appearance.guild.name} only)</Badge>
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
                className="flex items-center justify-center overflow-hidden rounded-md border border-border bg-muted/30"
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
                className="flex items-center justify-center overflow-hidden rounded-md border border-border bg-muted/30"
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

          <div className="space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <p className="text-sm font-semibold text-foreground">
                  Per-server bot profile (changes Discord)
                </p>
                <p className="text-sm text-muted-foreground">
                  {appearance.botProfile.reason}
                </p>
              </div>
              <StatusBadge
                tone={appearance.botProfile.editable ? 'success' : 'warning'}
                label={appearance.botProfile.editable ? 'Editable' : 'Locked'}
              />
            </div>

            <div className="grid gap-6 lg:grid-cols-2">
              <div className="space-y-4">
                <div className="space-y-1.5">
                  <Label htmlFor="bot-profile-nick">Server nickname (max 32 chars)</Label>
                  <Input
                    id="bot-profile-nick"
                    aria-label="Discord bot nickname"
                    placeholder="Intendant (default)"
                    maxLength={32}
                    value={nicknameDraft}
                    disabled={!appearance.botProfile.editable || saving}
                    onChange={(e) => setNicknameDraft(e.target.value)}
                  />
                </div>

                <div className="space-y-1.5">
                  <Label htmlFor="bot-profile-bio">Server bot bio (max 190 chars)</Label>
                  <Textarea
                    id="bot-profile-bio"
                    rows={2}
                    maxLength={190}
                    placeholder="Server announcements and automation operator"
                    value={bioDraft}
                    disabled={!appearance.botProfile.editable || saving}
                    onChange={(e) => setBioDraft(e.target.value)}
                  />
                </div>

                <div className="grid gap-3 sm:grid-cols-2">
                  <div className="space-y-1.5">
                    <Label htmlFor="bot-avatar-source">Bot avatar in {appearance.guild.name}</Label>
                    <Select
                      value={avatarAssetId}
                      disabled={!appearance.botProfile.editable || saving}
                      onValueChange={setAvatarAssetId}
                    >
                      <SelectTrigger id="bot-avatar-source">
                        <SelectValue />
                      </SelectTrigger>
                      <SelectContent>
                        <SelectItem value="keep">Keep current avatar</SelectItem>
                        <SelectItem value="clear">Reset to global bot avatar</SelectItem>
                        {avatarDataUri ? (
                          <SelectItem value="uploaded">Uploaded file</SelectItem>
                        ) : null}
                        {appearance.mediaAssets.map((a) => (
                          <SelectItem key={a.id} value={a.id}>
                            Media: {a.name}
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                    <label className="inline-flex h-8 cursor-pointer items-center gap-1.5 border border-border bg-card px-2.5 text-xs font-medium hover:bg-muted">
                      <Upload className="size-3.5" aria-hidden="true" />
                      <span>Upload avatar</span>
                      <input
                        type="file"
                        accept="image/png,image/jpeg,image/webp,image/gif"
                        className="sr-only"
                        disabled={!appearance.botProfile.editable || saving}
                        onChange={(e) => handleBotImageFile(e, 'avatar')}
                      />
                    </label>
                  </div>

                  <div className="space-y-1.5">
                    <Label htmlFor="bot-banner-source">Bot banner in {appearance.guild.name}</Label>
                    <Select
                      value={bannerAssetId}
                      disabled={!appearance.botProfile.editable || saving}
                      onValueChange={setBannerAssetId}
                    >
                      <SelectTrigger id="bot-banner-source">
                        <SelectValue />
                      </SelectTrigger>
                      <SelectContent>
                        <SelectItem value="keep">Keep current banner</SelectItem>
                        <SelectItem value="clear">Clear server bot banner</SelectItem>
                        {bannerDataUri ? (
                          <SelectItem value="uploaded">Uploaded file</SelectItem>
                        ) : null}
                        {appearance.mediaAssets.map((a) => (
                          <SelectItem key={a.id} value={a.id}>
                            Media: {a.name}
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                    <label className="inline-flex h-8 cursor-pointer items-center gap-1.5 border border-border bg-card px-2.5 text-xs font-medium hover:bg-muted">
                      <Upload className="size-3.5" aria-hidden="true" />
                      <span>Upload banner</span>
                      <input
                        type="file"
                        accept="image/png,image/jpeg,image/webp,image/gif"
                        className="sr-only"
                        disabled={!appearance.botProfile.editable || saving}
                        onChange={(e) => handleBotImageFile(e, 'banner')}
                      />
                    </label>
                  </div>
                </div>

                <div className="flex flex-wrap items-center gap-2">
                  <Button
                    type="button"
                    size="sm"
                    disabled={!appearance.botProfile.editable || saving}
                    onClick={() => setConfirmBotProfileOpen(true)}
                  >
                    <Shield className="size-3.5" aria-hidden="true" />
                    <span>Save bot profile in Discord</span>
                  </Button>
                  {appearance.botProfile.verifiedAt ? (
                    <span className="text-xs text-muted-foreground tabular-nums">
                      Verified: {formatLocalTime(appearance.botProfile.verifiedAt)}
                    </span>
                  ) : null}
                </div>

                <p className="text-xs text-muted-foreground">{appearance.botProfile.endpointNote}</p>
              </div>

              {/* Bot profile card preview + field outcomes */}
              <div className="space-y-3">
                <div className="overflow-hidden rounded-md border border-border bg-card">
                  <div className="h-24 bg-muted/40">
                    {effectiveBotBannerPreview ? (
                      <img
                        src={effectiveBotBannerPreview}
                        alt="Bot profile banner preview"
                        className="h-full w-full object-cover"
                        referrerPolicy="no-referrer"
                      />
                    ) : null}
                  </div>
                  <div className="space-y-2 p-4">
                    <div className="flex items-center gap-3">
                      {effectiveBotAvatarPreview ? (
                        <img
                          src={effectiveBotAvatarPreview}
                          alt="Bot server avatar preview"
                          className="size-12 rounded-full border border-border object-cover"
                          referrerPolicy="no-referrer"
                        />
                      ) : (
                        <div className="flex size-12 items-center justify-center rounded-full border border-border bg-muted text-sm font-semibold">
                          IN
                        </div>
                      )}
                      <div>
                        <p className="text-sm font-semibold text-foreground">
                          {nicknameDraft.trim() || 'Intendant'}
                        </p>
                        <p className="text-xs text-muted-foreground">
                          Per-server profile in {appearance.guild.name}
                        </p>
                      </div>
                    </div>
                    {bioDraft.trim() ? (
                      <p className="text-xs leading-relaxed text-muted-foreground">
                        {bioDraft.trim()}
                      </p>
                    ) : null}
                  </div>
                </div>

                {appearance.botProfile.lastFieldOutcomes ? (
                  <div className="space-y-1.5 rounded-md border border-border bg-muted/20 p-3">
                    <p className="text-xs font-medium text-foreground">
                      Last read-back verification outcomes
                    </p>
                    {Object.entries(appearance.botProfile.lastFieldOutcomes).map(([field, res]) => (
                      <div key={field} className="flex items-center justify-between gap-2 text-xs">
                        <span className="font-mono text-muted-foreground">{field}</span>
                        <span className="truncate text-foreground">{res.message}</span>
                      </div>
                    ))}
                  </div>
                ) : null}
              </div>
            </div>
          </div>
        </CardContent>
      </Card>

      {/* Section 2: Webhook & Sender Identities */}
      <Card>
        <CardHeader>
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <CardTitle className="text-[18px] leading-[1.35] font-semibold">
                Webhook &amp; sender identities
              </CardTitle>
              <CardDescription className="text-sm">
                Reusable display names and avatars applied when Embed Studio or Social Alerts publish via Discord webhooks. Does not change Intendant’s server bot profile.
              </CardDescription>
            </div>
            <Badge variant="outline">Webhook senders only</Badge>
          </div>
        </CardHeader>
        <CardContent className="space-y-4">
          {onSaveSenderProfile ? (
            <div className="grid gap-2 sm:grid-cols-4">
              <Input
                aria-label="Sender display name"
                placeholder="Sender display name"
                value={senderName}
                onChange={(e) => setSenderName(e.target.value)}
              />
              <Input
                className="sm:col-span-2"
                aria-label="Webhook avatar URL"
                placeholder="Avatar HTTPS URL (non-SVG)"
                value={senderAvatarUrl}
                onChange={(e) => setSenderAvatarUrl(e.target.value)}
              />
              <div className="flex gap-1.5">
                <Select value={senderDefaultHookId} onValueChange={setSenderDefaultHookId}>
                  <SelectTrigger aria-label="Default webhook">
                    <SelectValue placeholder="Webhook" />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="none">Any webhook</SelectItem>
                    {webhooks.map((w) => (
                      <SelectItem key={w.id} value={w.id}>
                        {w.name}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
                <Button
                  type="button"
                  size="sm"
                  disabled={!senderName.trim() || Boolean(senderUrlError) || saving}
                  onClick={async () => {
                    const saved = await onSaveSenderProfile({
                      name: senderName.trim(),
                      avatarUrl: senderAvatarUrl.trim() || null,
                      defaultWebhookId: senderDefaultHookId === 'none' ? null : senderDefaultHookId,
                    });
                    if (!saved) return;
                    setSenderName('');
                    setSenderAvatarUrl('');
                  }}
                >
                  <Plus className="size-3.5" aria-hidden="true" />
                  <span>Add</span>
                </Button>
              </div>
            </div>
          ) : null}

          {senderUrlError ? (
            <p className="text-xs text-destructive">{senderUrlError}</p>
          ) : null}

          <div className="grid gap-3 sm:grid-cols-2">
            {appearance.senderProfiles.length === 0 ? (
              <p className="text-sm text-muted-foreground">
                No reusable webhook sender profiles created yet.
              </p>
            ) : (
              appearance.senderProfiles.map((sp) => (
                <div
                  key={sp.id}
                  className="flex items-center justify-between gap-3 rounded-md border border-border bg-card p-3"
                >
                  <div className="flex min-w-0 items-center gap-3">
                    {sp.avatarUrl ? (
                      <img
                        src={sp.avatarUrl}
                        alt={sp.name}
                        className="size-9 shrink-0 rounded-full border border-border object-cover"
                        referrerPolicy="no-referrer"
                      />
                    ) : (
                      <div className="flex size-9 shrink-0 items-center justify-center rounded-full border border-border bg-muted">
                        <WebhookIcon className="size-4 text-muted-foreground" aria-hidden="true" />
                      </div>
                    )}
                    <div className="min-w-0">
                      <p className="truncate text-sm font-medium">{sp.name}</p>
                      <p className="text-xs text-muted-foreground">
                        {sp.defaultWebhookId
                          ? `Default webhook linked`
                          : 'Usable with any verified webhook'}
                      </p>
                    </div>
                  </div>
                  {onDeleteSenderProfile ? (
                    <Button
                      type="button"
                      variant="ghost"
                      size="sm"
                      aria-label={`Delete sender profile ${sp.name}`}
                      onClick={() => void onDeleteSenderProfile(sp.id)}
                    >
                      <Trash2 className="size-3.5" aria-hidden="true" />
                    </Button>
                  ) : null}
                </div>
              ))
            )}
          </div>
        </CardContent>
      </Card>

      {/* Section 3: Intendant Workspace Styling */}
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
                      className="flex cursor-pointer items-start gap-3 rounded-md border border-border p-3"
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

              <label className="flex cursor-pointer items-start gap-2.5 text-sm">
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
                <div className="space-y-3 rounded-md border border-border bg-card/95 p-4">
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
                        {PRESET_OPTIONS.find((p) => p.id === presetId)?.label} ·{' '}
                        {previewMode === 'mobile' ? 'Compact mobile' : 'Desktop workspace'}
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

      <AlertDialog open={confirmBotProfileOpen} onOpenChange={setConfirmBotProfileOpen}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Apply bot profile changes in Discord?</AlertDialogTitle>
            <AlertDialogDescription>
              Updates Intendant’s per-server nickname, bio, avatar, and banner for {appearance.guild.name} via Discord REST, performs a read-back verification, and records an audit event.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancel</AlertDialogCancel>
            <AlertDialogAction
              onClick={() => {
                setConfirmBotProfileOpen(false);
                applyBotProfile();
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
              Restores Neutral Graphite defaults for {appearance.guild.name} and increments the saved settings version. Your Discord server bot profile and assets are untouched.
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
