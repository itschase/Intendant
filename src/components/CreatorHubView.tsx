import { CreatorHubTransferDialog } from '@/components/CreatorHubTransferDialog';
import { CreatorArtworkDialog } from '@/components/CreatorArtworkDialog';
import { exportCreatorPreview, loadArtworkFile, putCreatorCover } from '@/lib/creator-artwork';
import { socialPlatformColor } from '../../shared/social-platform-colors';
import { Checkbox } from '@/components/ui/checkbox';
import { DiscordPayloadPreview } from '@/components/DiscordPayloadPreview';
import { clearCreatorSourceDraft, readCreatorSourceDraft } from '@/lib/creator-sources';
import { BrandKitApplyButton } from '@/components/BrandKitApplyButton';
import { fixtureHubs, sampleHub } from '@/lib/creator-hub-fixture';
import { useEffect, useId, useMemo, useRef, useState } from 'react';
import { toast } from 'sonner';
import {
  createCreatorHubCompanionDraft, createCreatorHubDraft, creatorEditorialCards, creatorSectionHeading, defaultCreatorProfileLabel, emptyCreatorCard, emptyCreatorSection, MAX_CREATOR_CARDS,
  MAX_CREATOR_PINS, MAX_CREATOR_PROFILE_LINKS, moveCreatorItem, validateCreatorHub,
  visibleCreatorCards, hasCreatorRefreshSource, MAX_CREATOR_OVERRIDES, type CreatorCardOverride, type CreatorCard, type CreatorHub, type CreatorHubResponse, type CreatorHubRefreshState, type CreatorSection,
} from '../../shared/creator-hub';
import { creatorFeedProviderHint, parseCreatorFeedSource, supportsCreatorPublicAvatar } from '../../shared/creator-feed-sources';
import { validateAndRenderEmbedDraft } from '../../shared/embed-validation';
import type { EmbedMessageDraft } from '../../shared/types';
import { EmbedPreview } from '@/components/EmbedPreview';
import { useStudioPreviewEditor } from '@/components/StudioPreviewEditor';
import { CreatorHubReview } from '@/components/CreatorHubReview';
import { CreatorHubSourceEditor } from '@/components/CreatorHubSourceEditor';
import { CreatorHubBatchEditor } from '@/components/CreatorHubBatchEditor';
import { CreatorHubBundlePicker } from '@/components/CreatorHubBundlePicker';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Skeleton } from '@/components/ui/skeleton';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { parseError, readGuildWithRetry } from '@/lib/guild-read-retry';
import { buildDashboardPath } from '@/lib/routing';

function Field({ label, value, onChange, max, placeholder }: {
  label: string; value: string; onChange: (value: string) => void; max: number; placeholder?: string;
}) {
  const id = useId();
  return <div className="space-y-1.5">
    <Label htmlFor={id}>{label}</Label>
    <Input id={id} value={value} maxLength={max} placeholder={placeholder} onChange={(event) => onChange(event.target.value)} />
  </div>;
}

function providerThumbnail(url: string | undefined) {
  if (!url) return true;
  try {
    const parsed = new URL(url);
    return parsed.protocol === 'https:' && ['i.ytimg.com', 'img.youtube.com'].includes(parsed.hostname);
  } catch { return false; }
}

function OrderActions({ label, index, count, disabled, onMove, onRemove }: {
  label: string; index: number; count: number; disabled: boolean; onMove: (direction: -1 | 1) => void; onRemove: () => void;
}) {
  return <div className="flex flex-wrap gap-1">
    <Button size="sm" variant="ghost" aria-label={`Move ${label} up`} disabled={disabled || index === 0} onClick={() => onMove(-1)}>Up</Button>
    <Button size="sm" variant="ghost" aria-label={`Move ${label} down`} disabled={disabled || index >= count - 1} onClick={() => onMove(1)}>Down</Button>
    <Button size="sm" variant="ghost" aria-label={`Remove ${label}`} disabled={disabled} onClick={onRemove}>Remove</Button>
  </div>;
}


import { DiscordChannelPicker, type DiscordChannelChoice } from './DiscordChannelPicker';

type CreatorHubProps = { guildId: string; accountId?: string; csrfToken: string | null; isFixture?: boolean; onOpenBundles?: () => void; onBrowseSources?: () => void; transferDestinations?: ReadonlyArray<{ id: string; name: string }>; onOpenTransferDestination?: (guildId: string) => void; onOpenTransferStudio?: (guildId: string, seed: { title: string; draft: EmbedMessageDraft }) => void };

export function CreatorHubView(props: CreatorHubProps) {
  return <CreatorHubWorkspace key={`${props.guildId}:${props.accountId ?? ''}:${!!props.isFixture}`} {...props} />;
}

function CreatorHubWorkspace({ guildId, accountId, csrfToken, isFixture, onOpenBundles, onBrowseSources, transferDestinations = [], onOpenTransferDestination, onOpenTransferStudio }: CreatorHubProps) {
  const fixture = isFixture ? fixtureHubs.get(guildId) ?? sampleHub : null;
  const [hub, setHub] = useState<CreatorHub | null>(fixture?.hub ?? null);
  const [version, setVersion] = useState(fixture?.version ?? 0);
  const [saved, setSaved] = useState<CreatorHub | null>(fixture?.hub ?? null);
  const [loading, setLoading] = useState(!isFixture);
  const [loadAttempt, setLoadAttempt] = useState(0);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [status, setStatus] = useState('');
  const [copiedTemplateId, setCopiedTemplateId] = useState<string | null>(null);
  const [previewWidth, setPreviewWidth] = useState<'desktop' | 'mobile'>('desktop');
  const sectionIdPrefix = useId();
  const profileCheckActive = useRef(false);
  const [sourceDraft] = useState(() => readCreatorSourceDraft(guildId, 'creator-hub'));
  const [sourceUrl, setSourceUrl] = useState(sourceDraft?.url ?? '');
  const sourceInputId = useId();
  const [profileError, setProfileError] = useState('');
  const candidateProfile = parseCreatorFeedSource(sourceUrl);
  const duplicateProfile = candidateProfile && hub?.sections.some(section =>
    parseCreatorFeedSource(section.profileUrl)?.url === candidateProfile.url);
  useEffect(() => { clearCreatorSourceDraft(guildId, 'creator-hub', sourceDraft); }, [guildId, sourceDraft]);
  const [refresh, setRefresh] = useState<CreatorHubRefreshState | null>(fixture?.refresh ?? null);
  const [channelId, setChannelId] = useState('');
  const [showPublish, setShowPublish] = useState(false);
  const [destinations, setDestinations] = useState<DiscordChannelChoice[]>([]);
  const [destinationState, setDestinationState] = useState<'loading' | 'ready' | 'failed'>('loading');
  const base = `/api/guilds/${encodeURIComponent(guildId)}`;

  useEffect(() => {
    if (isFixture) return;
    const controller = new AbortController();
    void readGuildWithRetry(`${base}/creator-hub`, (response) => response.json() as Promise<CreatorHubResponse>,
      (path, init) => fetch(path, { ...init, signal: controller.signal }))
      .then((response) => {
        if (controller.signal.aborted) return;
        setHub(response.hub);
        setSaved(response.hub);
        setVersion(response.version);
        setRefresh(response.refresh ?? null);
      })
      .catch((reason: unknown) => {
        if (!controller.signal.aborted) setError(getError(reason));
      })
      .finally(() => { if (!controller.signal.aborted) setLoading(false); });
    return () => controller.abort();
  }, [base, isFixture, loadAttempt]);

  useEffect(() => {
    if (!showPublish || isFixture) return;
    const controller = new AbortController();
    fetch(base + '/discord-destinations', { signal: controller.signal }).then(async response => {
      if (!response.ok) throw new Error('Discord channels unavailable');
      const data = await response.json() as { destinations: Array<DiscordChannelChoice & { botCanEmbed: boolean }> };
      if (controller.signal.aborted) return;
      setDestinations(data.destinations.filter(channel => channel.botCanEmbed));
      setDestinationState('ready');
    }).catch(() => { if (!controller.signal.aborted) setDestinationState('failed'); });
    return () => controller.abort();
  }, [base, isFixture, showPublish]);

  const { cleanHub, reviewError } = useMemo(() => {
    try { return { cleanHub: hub && validateCreatorHub(hub), reviewError: '' }; }
    catch (reason) { return { cleanHub: null, reviewError: getError(reason) }; }
  }, [hub]);
  const cleanSaved = useMemo(() => {
    try { return saved && validateCreatorHub(saved); } catch { return null; }
  }, [saved]);

  function focusReviewEdit(index: number, url?: string, occurrence = 0) {
    const account = document.getElementById(sectionIdPrefix + '-account-' + index);
    if (!account) return;
    const post = url && Array.from(account.querySelectorAll<HTMLElement>('[data-review-post]')).filter(field => {
      const input = field.dataset.reviewPost;
      try { return !!input && new URL(input.trim()).href === url; } catch { return false; }
    })[occurrence];
    if (post) {
      const details = post.closest('details');
      if (details) details.open = true;
      post.focus();
    } else account.focus();
  }
  const preview = useMemo(() => {
    if (!cleanHub || (!cleanHub.sections.length && !cleanHub.profileLinks?.length)) return null;
    return validateAndRenderEmbedDraft({
      messageMode: 'components_v2', draft: createCreatorHubDraft(cleanHub, true), variables: {}, mediaAssets: [],
    });
  }, [cleanHub]);

  const companionPreview = useMemo(() => {
    const draft = cleanHub && createCreatorHubCompanionDraft(cleanHub);
    return draft ? validateAndRenderEmbedDraft({ messageMode: 'components_v2', draft, variables: {}, mediaAssets: [] }) : null;
  }, [cleanHub]);

  const previewEditor = useStudioPreviewEditor(
    preview?.rendered.componentsV2 ?? [],
    (blocks) => {
      if (!hub || busy) return;
      const indices = blocks.flatMap(block => {
        const index = profilePreviewIndex(block.id);
        return index === undefined ? [] : [index];
      });
      if (indices.length !== hub.sections.length || new Set(indices).size !== indices.length ||
        indices.some(index => index >= hub.sections.length)) return;
      draftChange(current => current.sections === hub.sections
        ? { ...current, sections: indices.map(index => current.sections[index]) }
        : current);
    },
    id => {
      const index = profilePreviewIndex(id);
      if (index !== undefined && !busy) focusReviewEdit(index);
    },
    {
      allowBlock: block => !busy && profilePreviewIndex(block.id) !== undefined,
      labelBlock: block => {
        const index = profilePreviewIndex(block.id);
        const section = index === undefined ? undefined : hub?.sections[index];
        return section ? section.platform + ' ' + section.handle + ' profile' : undefined;
      },
      siblingsOnly: true,
    },
  );

  function draftChange(update: (current: CreatorHub) => CreatorHub) {
    setStatus('');
    setCopiedTemplateId(null);
    setHub((current) => current ? update(current) : current);
  }
  function updateSection(index: number, update: (section: CreatorSection) => CreatorSection) {
    draftChange((current) => ({ ...current, sections: current.sections.map((section, i) => i === index ? update(section) : section) }));
  }
  function updateCard(sectionIndex: number, cardIndex: number, patch: Partial<CreatorCard>) {
    updateSection(sectionIndex, (section) => ({ ...section, cards: section.cards.map((card, i) => i === cardIndex ? { ...card, ...patch } : card) }));
  }

  function overrideCard(index: number, url: string, patch: Partial<Omit<CreatorCardOverride, 'url'>>) {
    updateSection(index, section => {
      const previous = section.cardOverrides?.find(entry => entry.url === url);
      const updated = { ...previous, ...patch, url };
      const rest = section.cardOverrides?.filter(entry => entry.url !== url) ?? [];
      if (!previous && rest.length >= MAX_CREATOR_OVERRIDES) return section;
      const keep = updated.title || updated.description || updated.imageUrl || updated.hidden;
      return { ...section, cardOverrides: !keep ? rest : previous
        ? section.cardOverrides?.map(entry => entry.url === url ? updated : entry)
        : [...rest, updated] };
    });
  }

  const dirty = JSON.stringify(hub) !== JSON.stringify(saved);
  const knownSourceIssue = saved?.sections.some(section => section.mode === 'automatic' &&
    refresh?.sources?.some(source => source.sourceUrl === parseCreatorFeedSource(section.profileUrl)?.url && source.status !== 'current'));
  const canPublish = !isFixture && !!csrfToken && version > 0 && !!preview?.valid && !dirty;

  async function hubAction<T>(body: object): Promise<T> {
    const response = await fetch(base + '/creator-hub', {
      method: 'POST', credentials: 'same-origin',
      headers: { 'Content-Type': 'application/json', 'X-CSRF-Token': csrfToken ?? '' },
      body: JSON.stringify(body),
    });
    if (!response.ok) throw await parseError(response);
    return response.json() as Promise<T>;
  }

  async function resolveProfile(url: string): Promise<CreatorSection> {
    const parsed = parseCreatorFeedSource(url);
    if (!parsed) throw new Error('Enter a supported social profile URL.');
    if (isFixture) {
      const demoFeed = parsed.automatic && parsed.platform !== 'Instagram';
      return { ...emptyCreatorSection(), accent: socialPlatformColor(parsed.platform), platform: parsed.platform,
        handle: parsed.handle, profileUrl: parsed.url, mode: demoFeed ? 'automatic' : 'links',
        cards: demoFeed ? sampleHub.hub.sections[0].cards : [] };
    }
    if (!csrfToken) throw new Error('Sign in to check this profile.');
    if (profileCheckActive.current) throw new Error('Wait for the other profile check to finish.');
    profileCheckActive.current = true;
    try { return (await hubAction<{ section: CreatorSection }>({ action: 'resolve', url: url.trim() })).section; }
    finally { profileCheckActive.current = false; }
  }

  async function addProfile() {
    if (!hub || busy) return;
    const parsed = parseCreatorFeedSource(sourceUrl.trim());
    if (!parsed) { setProfileError('Paste the profile page, not an individual post or share link.'); return; }
    if (hub.sections.some(section => parseCreatorFeedSource(section.profileUrl)?.url === parsed.url)) {
      setProfileError('This profile is already in the hub.'); return;
    }
    setBusy(true);
    setProfileError('');
    setError('');
    try {
      const result = { section: await resolveProfile(parsed.platform === 'Facebook' ? sourceUrl.trim() : parsed.url) };
      draftChange((current) => ({
        ...current,
        sections: [...current.sections, result.section],
        profileLinks: current.profileLinks?.filter(link => parseCreatorFeedSource(link.url)?.url !== parsed.url),
      }));
      setSourceUrl('');
      if (result.section.mode === 'automatic') {
        setStatus(result.section.cards.length ? 'Latest posts loaded. Save to keep this profile up to date.' : 'Automatic feed connected. No recent posts returned.');
      } else if (result.section.refreshPublicAvatar) {
        setStatus(result.section.avatarUrl ? 'Profile and automatic photo added.' : 'Profile added. Intendant will retry the public photo.');
      } else if (parsed.platform === 'Instagram') {
        setStatus('Instagram profile added as a link. ' + creatorFeedProviderHint('Instagram'));
      } else {
        setStatus(parsed.platform === 'Twitch' ? 'Twitch profile added as a link. Connect Twitch to import broadcasts.' : 'Profile added as a link. Add featured posts manually for this platform.');
      }
    } catch (reason) { setProfileError(getError(reason)); }
    finally { setBusy(false); }
  }

  async function refreshProfileMedia(index: number, section: CreatorSection) {
    if (busy || !csrfToken || isFixture) return;
    setBusy(true);
    setError('');
    try {
      const result = await hubAction<{ avatarUrl?: string; refreshPublicAvatar?: boolean; cards: Array<{ url: string; imageUrl: string }> }>({
        action: 'repair-media',
        section: { profileUrl: section.profileUrl, cards: section.cards.filter(card => providerThumbnail(card.imageUrl)).map(({ url, imageUrl }) => ({ url, imageUrl })) },
      });
      const images = new Map(result.cards.map(card => [card.url, card.imageUrl]));
      updateSection(index, current => current !== section ? current : {
        ...current, ...(result.avatarUrl ? { avatarUrl: result.avatarUrl } : {}),
        ...(result.refreshPublicAvatar && current.mode === 'links' ? { refreshPublicAvatar: true } : {}),
        cards: current.cards.map(card => {
          const imageUrl = images.get(card.url);
          return imageUrl ? { ...card, imageUrl } : card;
        }),
      });
      setStatus(result.refreshPublicAvatar ? 'Profile photo found. Save to keep it updated.' : 'Refreshed the available profile photo and thumbnails. Save to keep them.');
    } catch (reason) { setError(getError(reason)); }
    finally { setBusy(false); }
  }

  async function uploadProfilePhoto(index: number, section: CreatorSection, file: File) {
    if (busy || !csrfToken || isFixture) return;
    setBusy(true);
    setError('');
    let photo: ImageBitmap | undefined;
    try {
      photo = await loadArtworkFile(file);
      const avatarOverrideUrl = await putCreatorCover(guildId, csrfToken, section.platform + ' profile photo',
        await exportCreatorPreview(photo, [], undefined, true), 'avatar');
      updateSection(index, current => current === section ? { ...current, avatarOverrideUrl } : current);
      setStatus('Profile photo added to the draft.');
    } catch (reason) { setError(getError(reason)); }
    finally { photo?.close(); setBusy(false); }
  }

  async function loadPostThumbnail(url: string) {
    const response = await fetch(base + '/creator-hub', {
      method: 'POST', credentials: 'same-origin',
      headers: { 'Content-Type': 'application/json', 'X-CSRF-Token': csrfToken ?? '' },
      body: JSON.stringify({ action: 'artwork-source', url }),
    });
    if (!response.ok) throw new Error('Could not load the thumbnail. Upload a background image instead.');
    const blob = await response.blob();
    return new File([blob], 'post-thumbnail', { type: blob.type });
  }

  async function setRefreshSettings(enabled: boolean, cadenceDays?: 1 | 3 | 7) {
    if (busy || !saved?.sections.some(hasCreatorRefreshSource)) return;
    setBusy(true);
    setError('');
    try {
      if (isFixture) setRefresh({ enabled, cadenceDays: cadenceDays ?? refresh?.cadenceDays, status: 'pending', publicationId: null, lastCheckedAt: null, lastSuccessAt: null, nextCheckAt: null });
      else setRefresh((await hubAction<{ refresh: CreatorHubRefreshState }>({ action: 'set-refresh', enabled, cadenceDays })).refresh);
      const msg = enabled ? 'Refresh settings saved.' : 'Refresh paused. Existing posts stay visible.';
      setStatus(msg);
      toast.success(msg);
    } catch (reason) {
      const msg = getError(reason);
      setError(msg);
      toast.error(msg);
    }
    finally { setBusy(false); }
  }

  async function refreshNow() {
    if (busy || dirty || !saved?.sections.some(hasCreatorRefreshSource) || !csrfToken || isFixture) return;
    setBusy(true);
    setError('');
    setStatus('');
    try {
      const result = await hubAction<CreatorHubResponse>({ action: 'refresh-now' });
      setHub(result.hub);
      setSaved(result.hub);
      setVersion(result.version);
      setRefresh(result.refresh ?? null);
      const failed = result.refresh?.sources?.some(source => source.status !== 'current') || result.refresh?.status === 'source_unavailable';
      const msg = failed ? 'Some feeds did not refresh. Their saved posts were kept.' : 'Source check finished.';
      setStatus(msg);
      if (failed) toast.warning(msg);
      else toast.success(msg);
    } catch (reason) {
      const msg = getError(reason);
      setError(msg);
      toast.error(msg);
    }
    finally { setBusy(false); }
  }

  async function updateExisting() {
    if (!canPublish || busy || !refresh?.messageUrl) return;
    setBusy(true);
    setError('');
    setStatus('');
    try {
      setRefresh((await hubAction<{ refresh: CreatorHubRefreshState }>({ action: 'update-publication', version })).refresh);
      const msg = refresh?.companionMessageUrl ? 'Updated both linked Discord messages. Nothing was reposted.' : 'Updated the linked Discord message. Nothing was reposted.';
      setStatus(msg);
      toast.success(msg);
    } catch (reason) {
      const msg = getError(reason);
      setError(msg);
      toast.error(msg);
    }
    finally { setBusy(false); }
  }

  async function publish() {
    const destination = channelId.trim();
    if (!canPublish || busy || refresh?.retirementPending || destinationState !== 'ready' ||
        !destinations.some(channel => channel.id === destination)) return;
    setBusy(true);
    setError('');
    setStatus('');
    try {
      const result = await hubAction<{ refresh: CreatorHubRefreshState; retired: boolean; cleanupPending: boolean }>({
        action: 'publish', version, channelId: destination, expectedPublicationId: refresh?.publicationId ?? null,
      });
      setRefresh(result.refresh);
      setShowPublish(false);
      const msg = result.cleanupPending ? 'Replacement posted. The previous message is still there.'
        : result.retired ? 'Replacement posted. Previous message removed.' : 'Creator Hub published to Discord.';
      setStatus(msg);
      toast.success(msg);
    } catch (reason) {
      const msg = getError(reason);
      setError(msg);
      toast.error(msg);
    }
    finally { setBusy(false); }
  }

  async function publishCompanion() {
    if (!canPublish || busy || !companionPreview?.valid || !refresh?.messageUrl || refresh.companionMessageUrl) return;
    setBusy(true);
    setError('');
    setStatus('');
    try {
      const result = await hubAction<{ refresh: CreatorHubRefreshState; mainUpdated?: boolean }>({ action: 'publish-companion', version, expectedPublicationId: refresh.publicationId });
      setRefresh(result.refresh);
      const msg = result.mainUpdated === false ? 'Profile cards posted. Use Update Discord message to finish the original post.' : 'Profile cards posted after the original Hub.';
      setStatus(msg);
      toast.success(msg);
    } catch (reason) {
      const msg = getError(reason);
      setError(msg);
      toast.error(msg);
    }
    finally { setBusy(false); }
  }

  async function retryRetirement() {
    if (busy || !csrfToken || !refresh?.retirementPending) return;
    setBusy(true);
    setStatus('');
    setError('');
    try {
      const result = await hubAction<{ refresh: CreatorHubRefreshState; retired: boolean; restored?: true }>({ action: 'retry-retirement' });
      setRefresh(result.refresh);
      if (result.retired) { setStatus('Previous Discord message removed.'); toast.success('Previous Discord message removed.'); }
      else if (result.restored) { setStatus('The replacement was removed. The previous message is linked again.'); toast.info('The previous message is linked again.'); }
      else { const msg = 'Could not remove the previous message. Check the bot’s channel and pin permissions, then retry.'; setError(msg); toast.error(msg); }
    } catch (reason) {
      const msg = getError(reason);
      setError(msg);
      toast.error(msg);
    }
    finally { setBusy(false); }
  }

  async function mutate(copy: boolean) {
    if (!hub || (!csrfToken && !isFixture) || busy) return;
    setBusy(true);
    setError('');
    setStatus('');
    try {
      const clean = validateCreatorHub(hub);
      if (copy && (!preview?.valid || dirty)) throw new Error('Save a hub with a valid Discord preview first.');
      if (isFixture) {
        if (!copy) {
          const nextRefresh = refresh ?? (clean.sections.some(hasCreatorRefreshSource)
            ? { enabled: true, status: 'pending', publicationId: null, lastCheckedAt: null, lastSuccessAt: null, nextCheckAt: null } : null);
          fixtureHubs.set(guildId, { hub: clean, version: version + 1, refresh: nextRefresh });
          setHub(clean);
          setSaved(clean);
          setVersion(version + 1);
          setRefresh(nextRefresh);
          setStatus('Fixture saved locally.');
          toast.success('Fixture saved locally.');
        }
        return;
      }
      const studioCopy = copy ? createCreatorHubDraft(clean) : null;
      if (studioCopy) studioCopy.componentsV2 = studioCopy.componentsV2.map(block => block.type === 'container'
        ? { ...block, blocks: block.blocks.filter(child => child.type !== 'action_row' || !child.buttons.some(button => button.action === 'creator_directory')) } : block);
      const response = await fetch(copy ? `${base}/embeds/templates` : `${base}/creator-hub`, {
        method: copy ? 'POST' : 'PUT',
        credentials: 'same-origin',
        headers: { 'Content-Type': 'application/json', 'X-CSRF-Token': csrfToken ?? '' },
        body: JSON.stringify(copy ? {
          name: clean.title, category: 'creator_activity', messageMode: 'components_v2',
          payload: studioCopy, publishInitialRevision: false,
        } : { hub: clean, version }),
      });
      if (!response.ok) throw await parseError(response);
      if (copy) {
        setStatus('Unpublished draft copied to Embed Studio.');
        toast.success('Unpublished draft copied to Embed Studio.');
        const result = await response.json() as { template: { id: string } };
        setCopiedTemplateId(result.template.id);
      } else {
        const result = await response.json() as CreatorHubResponse;
        setHub(result.hub);
        setSaved(result.hub);
        setVersion(result.version);
        setRefresh(result.refresh ?? null);
        const msg = result.artworkPending ? 'Hub saved. The logo could not be applied yet; the original thumbnail is still in use.' : 'Creator Hub saved.';
        setStatus(msg);
        toast.success(msg);
      }
    } catch (reason) {
      const msg = getError(reason);
      setError(msg);
      toast.error(msg);
    }
    finally { setBusy(false); }
  }

  return <section aria-labelledby="creator-hub-title" className="space-y-5">
    <header className="space-y-1">
      <h1 id="creator-hub-title" className="text-2xl font-semibold tracking-tight">Creator Hub</h1>
      <p className="text-sm text-muted-foreground">Add and organize your creator’s social profiles.</p>
      {isFixture && <p className="text-sm text-muted-foreground">Fixture preview. Discord and Embed Studio actions are off.</p>}
    </header>
    {loading ? <div aria-label="Loading Creator Hub" aria-busy="true" className="grid gap-4 lg:grid-cols-2">
      <Skeleton className="h-56" /><Skeleton className="h-56" />
    </div> : null}
    {error ? <p role="alert" className="text-sm text-destructive">{error}</p> : null}
    {status ? <p role="status" className="text-sm text-muted-foreground">{status}</p> : null}
    {!loading && !hub ? <Button variant="outline" onClick={() => { setLoading(true); setError(''); setLoadAttempt((n) => n + 1); }}>Retry</Button> : null}
    {hub && <div className="grid items-start gap-5 xl:grid-cols-2">
      <section aria-label="Live Discord preview" tabIndex={0}
        className="order-1 min-w-0 space-y-3 rounded-lg border bg-card p-4 focus-visible:outline-2 focus-visible:outline-ring xl:sticky xl:top-16 xl:order-2 xl:max-h-[calc(100dvh-5rem)] xl:overflow-y-auto xl:overscroll-y-contain xl:[scrollbar-gutter:stable]">
        {preview ? <><EmbedPreview messageMode="components_v2" validation={preview} senderName="Intendant" previewWidth={previewWidth}
          onPreviewWidthChange={setPreviewWidth} studioEditor={previewEditor} enableV2PreviewLinks /><DiscordPayloadPreview validation={preview} /></> : <p className="text-sm text-muted-foreground">Complete an account to preview your message.</p>}
        {companionPreview?.valid && <section aria-label="Additional profile cards preview" className="space-y-2 border-t pt-3">
          <h2 className="text-sm font-semibold">Second Discord message</h2>
          <EmbedPreview messageMode="components_v2" validation={companionPreview} senderName="Intendant" previewWidth={previewWidth}
            onPreviewWidthChange={setPreviewWidth} enableV2PreviewLinks />
        </section>}
        <CreatorHubReview hub={cleanHub} saved={cleanSaved} validationError={reviewError} onEdit={focusReviewEdit} />
        {cleanSaved && accountId && onOpenBundles && <CreatorHubBundlePicker
          hub={cleanSaved} guildId={guildId} accountId={accountId} isFixture={isFixture} dirty={dirty} onOpenBundles={onOpenBundles} />}
        {cleanHub?.sections.some(section => visibleCreatorCards(section).some(card => card.imageUrl)) &&
          <details className="rounded-md border px-3 py-2">
            <summary className="cursor-pointer text-sm font-medium">Open content cards</summary>
            <div className="mt-3 space-y-4">
              {cleanHub.sections.filter(section => visibleCreatorCards(section).some(card => card.imageUrl)).map((section, index) =>
                <section key={index} aria-label={section.platform + ' ' + creatorSectionHeading(section)} className="space-y-2">
                  <h3 className="text-sm font-semibold">{section.platform} {'\u00b7'} {creatorSectionHeading(section)}</h3>
                  <div className="grid gap-2 sm:grid-cols-3">
                    {visibleCreatorCards(section).map((card, cardIndex) => <div key={cardIndex} className="overflow-hidden rounded-md border bg-muted/40">
                      <a href={card.url} target="_blank" rel="noreferrer" className="block hover:bg-muted">
                      {card.imageUrl && <img src={card.imageUrl} alt="" loading="lazy" referrerPolicy="no-referrer"
                        onError={event => { event.currentTarget.hidden = true; }} className="aspect-video w-full object-cover" />}
                      <span className="block p-2 text-sm font-medium">{card.title}</span>
                      </a>
                    </div>)}
                  </div>
                </section>)}
            </div>
          </details>}
      </section>
      <fieldset disabled={busy} className="order-2 min-w-0 space-y-4 xl:order-1">
        <legend className="sr-only">Creator Hub settings</legend>
        <div className="space-y-3 rounded-lg border bg-card p-4">
          <h2 className="text-base font-semibold">Add a social profile</h2>
          {!dirty && <Button size="sm" variant="outline" asChild><a href={buildDashboardPath({ guildId, tab: 'creator-sources' })} onClick={event => {
            if (onBrowseSources && event.button === 0 && !event.metaKey && !event.ctrlKey && !event.shiftKey && !event.altKey) {
              event.preventDefault(); onBrowseSources();
            }
          }}>Browse Creator Sources</a></Button>}
          <div className="space-y-2">
            <Label htmlFor={sourceInputId}>Social profile URL</Label>
            <div className="flex flex-col gap-2 sm:flex-row">
              <Input id={sourceInputId} value={sourceUrl} placeholder="tiktok.com/@creator" maxLength={500}
                aria-invalid={!!profileError || !!duplicateProfile} autoCapitalize="none" spellCheck={false} inputMode="url"
                aria-describedby={sourceInputId + '-hint'}
                onChange={event => { setSourceUrl(event.target.value); setProfileError(''); }}
                onKeyDown={event => {
                  if (event.key === 'Enter' && sourceUrl.trim() && !duplicateProfile) {
                    event.preventDefault(); void addProfile();
                  }
                }} />
              <Button className="shrink-0" disabled={!sourceUrl.trim() || !!duplicateProfile || (!csrfToken && !isFixture)}
                onClick={() => void addProfile()}>Add profile</Button>
            </div>
            <p id={sourceInputId + '-hint'} role={profileError ? 'alert' : undefined}
              className={'text-sm ' + (profileError || duplicateProfile ? 'text-destructive' : 'text-muted-foreground')}>
              {profileError || (duplicateProfile ? 'This profile is already in the hub.' : candidateProfile ? candidateProfile.platform + ' · @' + candidateProfile.handle +
                  (candidateProfile.platform === 'Instagram' ? ' · Recent posts require a connected professional account.' : candidateProfile.automatic ? '' : ' · Profile link; add featured posts manually.')
                : 'YouTube, Twitch, Kick, TikTok, Instagram, Facebook, X, or Snapchat')}
            </p>
          </div>
        </div>
        <section aria-labelledby="creator-header" className="space-y-3 rounded-lg border bg-card p-4">
          <h2 className="text-base font-semibold" id="creator-header">Creator header</h2>
          <div className="grid gap-3 sm:grid-cols-2">
            <Field label="Creator name" value={hub.creatorName ?? ''} onChange={creatorName => draftChange(current => ({ ...current, creatorName }))} max={80} />
            <div className="min-w-0 space-y-2">
              <Field label="Hub title" value={hub.title} onChange={(title) => draftChange((current) => ({ ...current, title }))} max={80} />
              <label className="flex items-center gap-2 text-sm">
                <Checkbox checked={!hub.hideTitle} onCheckedChange={checked => draftChange(current => ({ ...current, hideTitle: checked !== true }))} />
                Show hub title in Discord
              </label>
            </div>
          </div>
          <Field label="Introduction" placeholder="What should new members know?" value={hub.introduction ?? ''}
            onChange={introduction => draftChange(current => ({ ...current, introduction }))} max={180} />
          <Field label="Hub cover image URL" placeholder="https://..." value={hub.coverUrl ?? ''} max={500}
            onChange={(coverUrl) => draftChange((current) => ({ ...current, coverUrl }))} />
          <BrandKitApplyButton guildId={guildId} surface="creator-hub" target="main" isFixture={isFixture} disabled={busy || !hub.sections.length}
            onApply={(style) => draftChange((current) => ({ ...current, coverUrl: style.assets.cover ?? current.coverUrl, sections: current.sections.map(section => ({ ...section, accent: style.colors.accent })) }))} />
        </section>
        <details className="rounded-lg border bg-card p-4">
          <summary className="cursor-pointer text-base font-semibold">Extra social links ({hub.profileLinks?.length ?? 0}/{MAX_CREATOR_PROFILE_LINKS})</summary>
          <div className="mt-3 space-y-3">
            <p className="text-sm text-muted-foreground">List more profiles without adding another recent-post feed.</p>
            {(hub.profileLinks ?? []).map((link, i) => {
              const edit = (patch: Partial<typeof link>) => draftChange(current => ({ ...current,
                profileLinks: current.profileLinks?.map((entry, index) => index === i ? { ...entry, ...patch } : entry),
              }));
              return <div key={i} role="group" aria-label={'Social link ' + (i + 1)} className="space-y-2 rounded-md border p-3">
                <OrderActions label={'social link ' + (i + 1)} index={i} count={hub.profileLinks?.length ?? 0} disabled={busy}
                  onMove={direction => draftChange(current => ({ ...current, profileLinks: moveCreatorItem(current.profileLinks ?? [], i, direction) }))}
                  onRemove={() => draftChange(current => ({ ...current, profileLinks: current.profileLinks?.filter((_, index) => i !== index) }))} />
                <div className="grid gap-3 sm:grid-cols-2">
                  <Field label="Social link label" placeholder="Instagram" value={link.label} onChange={label => edit({ label })} max={34} />
                  <Field label="Social link URL" placeholder="https://..." value={link.url} onChange={url => edit({ url })} max={500} />
                </div>
              </div>;
            })}
            <Button variant="outline" size="sm" disabled={(hub.profileLinks?.length ?? 0) >= MAX_CREATOR_PROFILE_LINKS}
              onClick={() => draftChange(current => ({ ...current, profileLinks: [...(current.profileLinks ?? []), { label: '', url: '' }] }))}>Add social link</Button>
          </div>
        </details>
        {saved?.sections.some(hasCreatorRefreshSource) && <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border bg-card p-4">
          <div className="space-y-1">
            <h2 className="text-base font-semibold">{refresh?.cadenceDays && refresh.cadenceDays !== 1 ? 'Automatic updates' : 'Daily updates'} {refresh?.enabled ? 'on' : 'paused'}</h2>
            <p className="text-sm text-muted-foreground">{refresh?.lastSuccessAt ? 'All feeds last synced ' + new Date(refresh.lastSuccessAt).toLocaleString() : refresh?.lastCheckedAt ? 'No full sync has succeeded yet.' : 'No automatic check has run yet.'}</p>
            {refresh?.status === 'source_unavailable' && !knownSourceIssue &&
              <p className="text-sm text-muted-foreground">The last check was incomplete. Saved posts stayed visible.</p>}
            {refresh?.status === 'republish_required' && <p className="text-sm text-muted-foreground">Use Update Discord message to apply your saved layout to the original post.</p>}
            {refresh?.status === 'delivery_failed' && <p className="text-sm text-muted-foreground">Discord could not update the linked message. Check its channel and permissions.</p>}
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <div className="flex items-center gap-2">
              <Label htmlFor="creator-refresh-cadence">Refresh frequency</Label>
              <Select
                value={String(refresh?.cadenceDays ?? 1)}
                onValueChange={(val) => {
                  const next = Number(val);
                  if (next === 1 || next === 3 || next === 7) void setRefreshSettings(!!refresh?.enabled, next);
                }}
              >
                <SelectTrigger id="creator-refresh-cadence" aria-label="Refresh frequency" size="sm">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="1">Daily</SelectItem>
                  <SelectItem value="3">Every 3 days</SelectItem>
                  <SelectItem value="7">Weekly</SelectItem>
                </SelectContent>
              </Select>
            </div>
            <Button variant="outline" onClick={() => void setRefreshSettings(!refresh?.enabled)}>{refresh?.enabled ? 'Pause updates' : 'Resume updates'}</Button>
            <Button variant="outline" disabled={dirty || !csrfToken || isFixture} onClick={() => void refreshNow()}>Refresh now</Button>
            {refresh?.nextCheckAt && <span className="text-xs text-muted-foreground">Next check {new Date(refresh.nextCheckAt).toLocaleString()}</span>}
          </div>
        </div>}
        {hub.sections.map((section, index) => {
          const image = section.avatarOverrideUrl || section.avatarUrl;
          const latest = visibleCreatorCards(section)[0];
          const latestSource = latest && (section.mode === 'automatic' ? creatorEditorialCards(section).find(card => card.url === latest.url) : latest);
          const editedImage = latest && section.cardOverrides?.find(override => override.url === latest.url)?.imageUrl;
          const canDesign = latest && (section.mode !== 'automatic' || section.cardOverrides?.some(override => override.url === latest.url) ||
            (section.cardOverrides?.length ?? 0) < MAX_CREATOR_OVERRIDES);
          return <div key={index} id={sectionIdPrefix + '-account-' + index} tabIndex={-1}
          role="group" aria-label={'Account ' + (index + 1) + ' settings'} className="space-y-3 rounded-lg border bg-card p-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 className="text-base font-semibold">{section.platform || `Account ${index + 1}`}</h2>
            <OrderActions label={`account ${index + 1}`} index={index} count={hub.sections.length} disabled={busy}
              onMove={(direction) => draftChange((current) => ({ ...current, sections: moveCreatorItem(current.sections, index, direction) }))}
              onRemove={() => draftChange((current) => ({ ...current, sections: current.sections.filter((_, i) => i !== index) }))} />
          </div>
          {section.mode ? <div className="space-y-1">
            <p className="text-sm font-medium">{section.displayName || section.handle} {'\u00b7'} {section.mode === 'automatic' ? 'Automatic feed' : 'Profile link'}</p>
            <a className="break-all text-sm text-muted-foreground underline" href={section.profileUrl} target="_blank" rel="noreferrer">{section.profileUrl}</a>
            <CreatorHubSourceEditor key={section.profileUrl + ':' + section.mode} section={section} disabled={busy || (!csrfToken && !isFixture)}
              otherProfiles={new Set(hub.sections.filter((_, i) => index !== i)
                .map(account => parseCreatorFeedSource(account.profileUrl)?.url).filter((url): url is string => !!url))}
              resolveProfile={resolveProfile}
              onApply={(previous, replacement) => {
                const allowed = (current: CreatorHub) => current.sections[index] === previous &&
                  !current.sections.some((account, i) => index !== i && parseCreatorFeedSource(account.profileUrl)?.url === replacement.profileUrl);
                if (!allowed(hub)) return false;
                draftChange(current => allowed(current)
                  ? { ...current, sections: current.sections.map((account, i) => i === index ? replacement : account),
                    profileLinks: current.profileLinks?.filter(link => parseCreatorFeedSource(link.url)?.url !== replacement.profileUrl),
                  } : current);
                return true;
              }} />
          </div> : <div className="grid gap-3 sm:grid-cols-2">
            <Field label="Platform" placeholder="YouTube" value={section.platform} max={28} onChange={(platform) => updateSection(index, (current) => ({ ...current, platform,
              accent: (!current.platform && current.accent === emptyCreatorSection().accent) ||
                current.accent.toUpperCase() === socialPlatformColor(current.platform) ? socialPlatformColor(platform) : current.accent,
            }))} />
            <Field label="Handle" placeholder="@creator" value={section.handle} max={61} onChange={(handle) => updateSection(index, (current) => ({ ...current, handle }))} />
            <Field label="Profile link (optional)" value={section.profileUrl} max={500} onChange={(profileUrl) => updateSection(index, (current) => ({ ...current, profileUrl }))} />
          </div>}
          <div className="flex flex-wrap items-end gap-2">
            <Field label="Accent color" value={section.accent} max={7} onChange={(accent) => updateSection(index, (current) => ({ ...current, accent }))} />
            <Input type="color" aria-label="Pick account color" className="w-12 px-1.5"
              value={/^#[\da-f]{6}$/i.test(section.accent) ? section.accent : socialPlatformColor(section.platform)}
              onChange={event => { const accent = event.target.value; updateSection(index, current => ({ ...current, accent })); }} />
            <Button type="button" size="sm" variant="outline" onClick={() => updateSection(index, current => ({ ...current, accent: socialPlatformColor(current.platform) }))}>Use platform color</Button>
          </div>
          <div className="space-y-3 rounded-md border bg-background/40 p-3">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="flex min-w-0 items-center gap-2.5">
                {image ? <img key={image} src={image} alt="" className="size-10 rounded-md bg-muted object-cover"
                  referrerPolicy="no-referrer" onError={event => { event.currentTarget.hidden = true; }} />
                  : <span aria-hidden className="flex size-10 shrink-0 items-center justify-center rounded-md bg-muted text-xs font-semibold">{(section.platform || '?').slice(0, 2).toUpperCase()}</span>}
                <div className="min-w-0"><p className="text-sm font-medium">Profile photo</p>
                  <p className="text-xs text-muted-foreground">{section.avatarOverrideUrl ? 'Custom photo' : section.avatarUrl ? 'From the platform' : 'No photo available'}</p>
                </div>
              </div>
              <div className="flex flex-wrap gap-2">
                {parseCreatorFeedSource(section.profileUrl) && <Button type="button" variant="outline" size="sm" disabled={busy || !csrfToken || isFixture}
                  onClick={() => void refreshProfileMedia(index, section)}>{supportsCreatorPublicAvatar(section.platform) && section.mode === 'links' ? 'Refresh profile photo' : 'Refresh photo and thumbnails'}</Button>}
                {section.avatarOverrideUrl && <Button type="button" variant="ghost" size="sm" disabled={busy}
                  onClick={() => updateSection(index, current => ({ ...current, avatarOverrideUrl: undefined }))}>Use platform photo</Button>}
              </div>
            </div>
            <div className="grid gap-2 sm:grid-cols-2">
              <label className="space-y-1.5 text-sm font-medium">Upload profile photo
                <Input type="file" accept="image/png,image/jpeg,image/webp" disabled={busy || !csrfToken || isFixture}
                  onChange={event => { const file = event.currentTarget.files?.[0]; event.currentTarget.value = ''; if (file) void uploadProfilePhoto(index, section, file); }} />
              </label>
            </div>
            {section.refreshPublicAvatar && <div className="flex items-center gap-2">
              <span className="text-xs text-muted-foreground">Public profile photo refresh is on.</span>
              <Button type="button" variant="ghost" size="sm" disabled={busy}
                onClick={() => updateSection(index, current => ({ ...current, refreshPublicAvatar: undefined }))}>Stop refreshing photo</Button>
            </div>}
            {latest && <div className="flex flex-wrap items-center justify-between gap-2 border-t pt-3">
              <div className="min-w-0">
                <p className="text-sm font-medium">Featured post preview</p>
                <p className="max-w-sm truncate text-xs text-muted-foreground" title={latest.title}>{latest.title}</p>
                {section.postArtwork && <p className="text-xs text-muted-foreground">Logo style set to follow this feed.</p>}
                {latest.imageUrl?.endsWith('/hq720_2.jpg') &&
                  <p className="text-xs text-muted-foreground">YouTube HD video still. High-resolution cover art is unavailable.</p>}
              </div>
              <div className="flex flex-wrap gap-2">
                {section.postArtwork && <Button type="button" variant="ghost" size="sm" disabled={busy}
                  onClick={() => updateSection(index, current => ({ ...current, postArtwork: undefined, renderedPostArtwork: undefined }))}>Stop reusing logo</Button>}
                {editedImage && <Button type="button" variant="ghost" size="sm" disabled={busy}
                  onClick={() => overrideCard(index, latest.url, { imageUrl: undefined })}>Use original thumbnail</Button>}
                <CreatorArtworkDialog target="post" platform={section.platform || 'Social profile'}
                  disabled={!canDesign || busy || (!isFixture && !csrfToken)}
                  recipeScope={!isFixture && accountId ? JSON.stringify([accountId, guildId]) : undefined}
                  coverUrl={editedImage || (section.mode !== 'automatic' ? latest.imageUrl : undefined)}
                  reusableLogoUrl={section.postArtwork?.overlayUrl}
                  onApplyReusableLogo={isFixture || !csrfToken || section.mode !== 'automatic' ? undefined : async blob => {
                    const overlayUrl = await putCreatorCover(guildId, csrfToken, section.platform + ' reusable logo layer', blob, 'thumbnail');
                    updateSection(index, current => {
                      if (current.profileUrl !== section.profileUrl || current.mode !== 'automatic') return current;
                      return { ...current, postArtwork: { overlayUrl }, renderedPostArtwork: undefined };
                    });
                    setStatus('Logo style added. Save the hub to keep it for future uploads.');
                    return overlayUrl;
                  }}
                  loadSource={!isFixture && csrfToken && latestSource?.imageUrl ? () => loadPostThumbnail(latestSource.imageUrl!) : undefined}
                  onApply={isFixture || !csrfToken ? undefined : async blob => {
                    const imageUrl = await putCreatorCover(guildId, csrfToken, section.platform + ' post preview', blob, 'thumbnail');
                    if (section.mode === 'automatic') overrideCard(index, latest.url, { imageUrl });
                    else updateSection(index, current => ({ ...current, cards: current.cards.map(card => card.url === latest.url ? { ...card, imageUrl } : card) }));
                    setStatus('Designed preview added to the draft.');
                    return imageUrl;
                  }} />
              </div>
              {section.previewBannerUrl && <p className="basis-full text-xs text-muted-foreground">A fixed post strip is active. Clear it in Customize to display this thumbnail.</p>}
            </div>}
          </div>
          <details className="rounded-md border px-3 py-2">
            <summary className="cursor-pointer text-sm font-medium">Customize {section.platform || 'account'}</summary>
            <div className="mt-3 grid gap-3 sm:grid-cols-2">
              <div className="flex flex-wrap items-end gap-2">
                <div className="min-w-0 flex-1">
                  <Field label="Account cover image URL" placeholder="https://..." value={section.coverUrl ?? ''} max={500}
                    onChange={coverUrl => updateSection(index, current => ({ ...current, coverUrl }))} />
                </div>
                <CreatorArtworkDialog platform={section.platform || 'Social profile'} disabled={busy || (!isFixture && !csrfToken)}
                  recipeScope={!isFixture && accountId ? JSON.stringify([accountId, guildId]) : undefined} coverUrl={section.coverUrl}
                  onApply={isFixture || !csrfToken ? undefined : async blob => {
                    const coverUrl = await putCreatorCover(guildId, csrfToken, (section.platform + ' profile cover').trim(), blob);
                    setHub(current => {
                      if (!current) return current;
                      const target = current.sections.findIndex(item => item === section || (section.profileUrl && item.profileUrl === section.profileUrl));
                      if (target < 0) return current;
                      return { ...current, sections: current.sections.map((item, i) => i === target ? { ...item, coverUrl } : item) };
                    });
                    setStatus('Cover added to the draft. Save the hub to keep it.');
                    return coverUrl;
                  }} />
              </div>
              <Field label="Custom profile avatar URL" placeholder="https://..." value={section.avatarOverrideUrl ?? ''} max={500}
                onChange={avatarOverrideUrl => updateSection(index, current => ({ ...current, avatarOverrideUrl }))} />
              {section.mode !== 'automatic' && <Field label="Display name" max={80} value={section.displayName ?? ''}
                onChange={displayName => updateSection(index, current => ({ ...current, displayName }))} />}
              <Field label="Display title override" value={section.titleOverride ?? ''} max={80} onChange={(titleOverride) => updateSection(index, current => ({ ...current, titleOverride }))} />
              {section.profileUrl && <Field label="Profile button label" placeholder={defaultCreatorProfileLabel(section)} value={section.profileLinkLabel ?? ''} max={32}
                onChange={profileLinkLabel => updateSection(index, current => ({ ...current, profileLinkLabel }))} />}
              <div className="flex items-center gap-2">
                <Checkbox id={sectionIdPrefix + '-hide-handle-' + index} checked={section.hideHandle === true}
                  onCheckedChange={checked => updateSection(index, current => ({ ...current, hideHandle: checked === true }))} />
                <Label htmlFor={sectionIdPrefix + '-hide-handle-' + index}>Hide handle in message</Label>
              </div>
              <Field label="Content heading" value={section.contentHeading ?? ''} placeholder={creatorSectionHeading(section)} max={60} onChange={(contentHeading) => updateSection(index, current => ({ ...current, contentHeading }))} />
              <div className="space-y-1.5">
                <Label>Post layout</Label>
                <Select value={section.layout ?? 'showcase'} onValueChange={value => {
                  if (value === 'showcase' || value === 'rows' || value === 'compact' || value === 'links') updateSection(index, current => ({ ...current, layout: value }));
                }}>
                  <SelectTrigger aria-label="Post layout" className="w-full"><SelectValue /></SelectTrigger>
                  <SelectContent>
                    <SelectItem value="showcase">Showcase artwork</SelectItem>
                    <SelectItem value="rows">Individual cards</SelectItem>
                    <SelectItem value="compact">Thumbnail strip</SelectItem>
                    <SelectItem value="links">Text links only</SelectItem>
                  </SelectContent>
                </Select>
              </div>
              <div className="space-y-1.5">
                <Label>Posts to show</Label>
                <Select value={String(section.postLimit ?? MAX_CREATOR_CARDS)} onValueChange={value => {
                  const count = Number(value);
                  if (count === 0 || count === 1 || count === 2 || count === 3) updateSection(index, current => ({ ...current, postLimit: count }));
                }}>
                  <SelectTrigger aria-label="Posts to show" className="w-full"><SelectValue /></SelectTrigger>
                  <SelectContent>
                    <SelectItem value="3">3 posts</SelectItem><SelectItem value="2">2 posts</SelectItem>
                    <SelectItem value="1">1 post</SelectItem><SelectItem value="0">Profile only</SelectItem>
                  </SelectContent>
                </Select>
              </div>
              <div className="space-y-1.5">
                <Field label="Custom post strip image URL" placeholder="https://..." value={section.previewBannerUrl ?? ''} max={500}
                  onChange={previewBannerUrl => updateSection(index, current => ({ ...current, previewBannerUrl }))} />
                {section.previewBannerUrl && <p className="text-xs text-muted-foreground">Fixed artwork. Clear it to use current post thumbnails again.</p>}
              </div>
            </div>
          </details>
          <Field label="Account caption (optional)" value={section.subtitle} max={120} onChange={(subtitle) => updateSection(index, (current) => ({ ...current, subtitle }))} />
          {section.mode === 'automatic' ? <div className="space-y-2">
            <CreatorSourceStatus section={section} refresh={refresh} dirty={dirty}
              canCheck={!!csrfToken && !busy && !isFixture} onCheck={() => void refreshNow()} />
            <p className="text-sm text-muted-foreground">{section.cards.length} recent {section.cards.length === 1 ? 'post' : 'posts'}. New {section.platform.toLowerCase() === 'youtube' ? 'uploads' : 'posts'} replace older ones automatically.</p>
            <CreatorEditorialControls section={section} busy={busy}
              onSectionChange={change => updateSection(index, change)}
              onOverride={(url, patch) => overrideCard(index, url, patch)} />
          </div> : <div className="space-y-2">
            {section.cards.map((card, cardIndex) => <div key={cardIndex} data-review-post={card.url} tabIndex={-1}
              role="group" aria-label={'Post ' + (cardIndex + 1) + ' settings'} className="space-y-3 rounded-md border bg-background p-3">
              <div className="flex flex-wrap items-center justify-between">
                <h3 className="text-sm font-medium">Post {cardIndex + 1}</h3>
                <OrderActions label={`account ${index + 1}, post ${cardIndex + 1}`} index={cardIndex} count={section.cards.length} disabled={busy}
                  onMove={(direction) => updateSection(index, (current) => ({ ...current, cards: moveCreatorItem(current.cards, cardIndex, direction) }))}
                  onRemove={() => updateSection(index, (current) => ({ ...current, cards: current.cards.filter((_, i) => i !== cardIndex) }))} />
              </div>
              <div className="grid gap-3 sm:grid-cols-2">
                <Field label="Post title" value={card.title} max={80} onChange={(title) => updateCard(index, cardIndex, { title })} />
                <Field label="Post link" value={card.url} max={500} onChange={(url) => updateCard(index, cardIndex, { url })} />
                <Field label="Post thumbnail URL" value={card.imageUrl ?? ''} max={500} onChange={(imageUrl) => updateCard(index, cardIndex, { imageUrl })} />
                <Field label="Post caption (optional)" value={card.description} max={140} onChange={(description) => updateCard(index, cardIndex, { description })} />
                <Field label="Link button label" value={card.buttonLabel} max={24} onChange={(buttonLabel) => updateCard(index, cardIndex, { buttonLabel })} />
              </div>
            </div>)}
            <Button variant="outline" size="sm" disabled={section.cards.length >= MAX_CREATOR_CARDS}
              onClick={() => updateSection(index, (current) => ({ ...current, cards: [...current.cards, emptyCreatorCard()] }))}>Add post</Button>
          </div>}
        </div>})}
        <div className="flex flex-wrap items-center gap-2">
          <Button variant="outline"
            onClick={() => draftChange((current) => ({ ...current, sections: [...current.sections, emptyCreatorSection()] }))}>Add manual account</Button>
          <Button disabled={!dirty || (!csrfToken && !isFixture)} onClick={() => void mutate(false)}>Save</Button>
          <Button variant="secondary" disabled={isFixture || dirty || !preview?.valid || !!copiedTemplateId || !csrfToken} onClick={() => void mutate(true)}>Copy to Embed Studio</Button>
          {cleanHub && <CreatorHubTransferDialog hub={cleanHub} guildId={guildId} csrfToken={csrfToken}
            destinations={transferDestinations} dirty={dirty || busy || !preview?.valid} isFixture={isFixture}
            onOpenDestination={onOpenTransferDestination} onOpenStudio={onOpenTransferStudio} />}
          {copiedTemplateId && <Button variant="link" asChild><a href={buildDashboardPath({ guildId, tab: 'embeds', templateId: copiedTemplateId })}>Open Embed Studio</a></Button>}
          {refresh?.messageUrl && <><Button variant="outline" disabled={!canPublish || busy} onClick={() => void updateExisting()}>Update Discord message</Button>
            <Button variant="link" asChild><a href={refresh.messageUrl} target="_blank" rel="noreferrer">Open linked message</a></Button></>}
          {!isFixture && refresh?.messageUrl && !refresh.companionMessageUrl && companionPreview?.valid &&
            <Button variant="outline" disabled={!canPublish || busy || refresh.retirementPending} onClick={() => void publishCompanion()}>Publish additional profile cards</Button>}
          {refresh?.companionMessageUrl && <Button variant="link" asChild><a href={refresh.companionMessageUrl} target="_blank" rel="noreferrer">Open additional profile cards</a></Button>}
          {!isFixture && <Button variant="outline" disabled={!!refresh?.retirementPending} aria-expanded={showPublish} onClick={() => { if (!showPublish) { setDestinationState('loading'); setDestinations([]); } setShowPublish(!showPublish); }}>{refresh?.publicationId ? 'Replace Discord message' : 'Publish to Discord'}</Button>}
        </div>
        {refresh?.companionActivationPending && !isFixture && <p role="status" className="text-sm text-muted-foreground">The additional cards are live. Use Update Discord message to finish separating the original post.</p>}
        {refresh?.retirementPending && !isFixture && <div className="flex flex-wrap items-center gap-2">
          <p className="text-sm text-muted-foreground">The replacement is linked, but the previous message was not removed.</p>
          <Button variant="outline" disabled={busy || !csrfToken} onClick={() => void retryRetirement()}>Retry previous message removal</Button>
        </div>}
        {showPublish && <div className="space-y-3 rounded-lg border bg-card p-4">
          <p className="text-sm text-muted-foreground">{canPublish ? refresh?.publicationId ? 'The previous message is removed after Discord confirms the replacement.' : companionPreview?.valid ? 'Posts the featured Hub first, then the additional profile cards.' : 'Posts one message and links it to this Hub.' : 'Save a hub with a valid Discord preview first.'}</p>
          <DiscordChannelPicker label="Discord channel" choices={destinations} value={channelId}
            placeholder={destinationState === 'loading' ? 'Loading channels' : destinationState === 'failed' ? 'Channels unavailable' : destinations.length ? 'Choose a channel' : 'No writable channels'}
            unavailableLabel="Previously selected channel (unavailable)"
            onChange={setChannelId} />
          {destinationState === 'failed' && <p role="status" className="text-sm text-muted-foreground">Could not verify channels. Reopen publishing to try again.</p>}
          <div className="flex flex-wrap items-center gap-2">
            <Button disabled={!canPublish || busy || destinationState !== 'ready' || !destinations.some(channel => channel.id === channelId) || !!refresh?.retirementPending} onClick={() => void publish()}>{refresh?.publicationId ? 'Post replacement' : 'Send new message'}</Button>
          </div>
        </div>}
      </fieldset>
    </div>}
  </section>;
}

function profilePreviewIndex(id: string): number | undefined {
  const match = /^hub-(\d+)$/.exec(id);
  return match ? Number(match[1]) : undefined;
}

function getError(reason: unknown) {
  return reason instanceof Error ? reason.message : 'Creator Hub could not be loaded.';
}

function CreatorEditorialControls({ section, busy, onSectionChange, onOverride }: {
  section: CreatorSection; busy: boolean;
  onSectionChange: (change: (current: CreatorSection) => CreatorSection) => void;
  onOverride: (url: string, patch: Partial<Omit<CreatorCardOverride, 'url'>>) => void;
}) {
  const pins = section.pinnedCards ?? [];
  const cards = creatorEditorialCards(section);
  const editableUrls = new Set(cards.map(card => card.url));
  const retired = section.cardOverrides?.filter(entry => !editableUrls.has(entry.url)) ?? [];
  const atLimit = (section.cardOverrides?.length ?? 0) >= MAX_CREATOR_OVERRIDES;
  if (!cards.length && !retired.length) return null;
  return <details className="rounded-md border px-3 py-2">
    <summary className="cursor-pointer text-sm font-medium">Curate posts</summary>
    <div className="mt-3 space-y-3">
      <p className="text-sm text-muted-foreground">Pins stay above recent posts, even after they leave the feed. {pins.length}/{MAX_CREATOR_PINS} pinned.</p>
      {atLimit && <p className="text-sm text-muted-foreground">Post settings are full. Clear an existing customization to add another.</p>}
      <CreatorHubBatchEditor key={section.profileUrl} section={section} busy={busy} onChange={onSectionChange} />
      {cards.map((card, i) => {
        const pinIndex = pins.findIndex(pin => pin.url === card.url);
        const change = section.cardOverrides?.find(entry => entry.url === card.url);
        const fromFeed = section.cards.some(post => post.url === card.url);
        const movePin = (direction: -1 | 1) => onSectionChange(current =>
          ({ ...current, pinnedCards: moveCreatorItem(current.pinnedCards ?? [], pinIndex, direction) }));
        return <fieldset key={card.url} data-review-post={card.url} tabIndex={-1} className="min-w-0 space-y-3 rounded-md border p-3" disabled={busy}>
          <legend className="max-w-full truncate px-1 text-sm font-medium">{card.title}</legend>
          <div className="flex flex-wrap items-center gap-2">
            <span className="flex-1 text-sm text-muted-foreground">
              {pinIndex >= 0 ? (fromFeed ? 'Pinned' : 'Pinned · no longer in recent feed') : 'Recent'}
            </span>
            <Button size="sm" variant="outline" aria-label={(pinIndex >= 0 ? 'Unpin ' : 'Pin ') + card.title}
              disabled={pinIndex < 0 && pins.length >= MAX_CREATOR_PINS}
              onClick={() => onSectionChange(current => {
                const currentPins = current.pinnedCards ?? [];
                if (currentPins.some(pin => pin.url === card.url)) {
                  return { ...current, pinnedCards: currentPins.filter(pin => pin.url !== card.url) };
                }
                const fetched = current.cards.find(post => post.url === card.url);
                return fetched && currentPins.length < MAX_CREATOR_PINS
                  ? { ...current, pinnedCards: [...currentPins, fetched] } : current;
              })}>{pinIndex >= 0 ? 'Unpin' : 'Pin'}</Button>
            {pinIndex >= 0 && pins.length > 1 && <>
              <Button size="sm" variant="ghost" aria-label={'Move pinned ' + card.title + ' up'}
                disabled={pinIndex === 0} onClick={() => movePin(-1)}>Up</Button>
              <Button size="sm" variant="ghost" aria-label={'Move pinned ' + card.title + ' down'}
                disabled={pinIndex === pins.length - 1} onClick={() => movePin(1)}>Down</Button>
            </>}
          </div>
          <fieldset className="grid min-w-0 gap-2" disabled={atLimit && !change} aria-label="Display settings">
            <Field label={'Post ' + (i + 1) + ' title override'} placeholder={card.title} value={change?.title ?? ''} max={80}
              onChange={title => onOverride(card.url, { title })} />
            <Field label={'Post ' + (i + 1) + ' caption'} value={change?.description ?? ''} max={140}
              onChange={description => onOverride(card.url, { description })} />
            <Field label={'Post ' + (i + 1) + ' thumbnail URL override'} value={change?.imageUrl ?? ''} max={500}
              onChange={imageUrl => onOverride(card.url, { imageUrl })} />
            <div className="flex flex-wrap items-center gap-2">
              <label className="flex flex-1 cursor-pointer items-center gap-2 text-sm">
                <input
                  type="checkbox"
                  className="size-4 rounded border border-input accent-primary"
                  checked={change?.hidden ?? false}
                  onChange={event => onOverride(card.url, { hidden: event.target.checked })}
                />
                <span>Hide this post</span>
              </label>
              {change && <Button size="sm" variant="ghost"
                onClick={() => onOverride(card.url, { title: '', description: '', imageUrl: '', hidden: false })}>Reset display</Button>}
            </div>
          </fieldset>
        </fieldset>;
      })}
      {!!retired.length && <details className="rounded-md border px-3 py-2">
        <summary className="cursor-pointer text-sm font-medium">Past post settings ({retired.length})</summary>
        <ul className="mt-2 space-y-2">
          {retired.map(entry => <li key={entry.url} className="flex flex-wrap items-center gap-2">
            <a href={entry.url} target="_blank" rel="noreferrer" className="min-w-0 flex-1 break-all text-sm underline">{entry.title || entry.url}</a>
            <Button size="sm" variant="ghost" disabled={busy}
              onClick={() => onOverride(entry.url, { title: '', description: '', imageUrl: '', hidden: false })}>Clear settings</Button>
          </li>)}
        </ul>
      </details>}
    </div>
  </details>;
}

function CreatorSourceStatus({ section, refresh, dirty, canCheck, onCheck }: {
  section: CreatorSection; refresh: CreatorHubRefreshState | null; dirty: boolean;
  canCheck: boolean; onCheck: () => void;
}) {
  const profile = parseCreatorFeedSource(section.profileUrl);
  const health = profile && refresh?.sources?.find(source => source.sourceUrl === profile.url);
  if (!health) return <p className="text-sm text-muted-foreground">No feed check recorded for this profile yet.</p>;
  const { status, lastCheckedAt, lastSuccessAt } = health;
  const checkTime = lastCheckedAt && <time dateTime={lastCheckedAt}>{new Date(lastCheckedAt).toLocaleString()}</time>;
  if (status === 'current') return <p className="text-sm text-muted-foreground">
    {section.cards.length ? 'Feed checked' : 'Feed checked · no recent posts'}{checkTime && <> · {checkTime}</>}
  </p>;
  const title = status === 'not_connected' ? 'Provider not connected' : status === 'deferred' ? 'Check deferred' : 'Feed unavailable';
  const recovery = status === 'not_connected' ? 'Restore the provider connection before trying again.'
    : status === 'deferred' ? 'The previous check ran out of room for this profile.'
    : 'Check that the profile is still public, then try again.';
  return <div className="space-y-1 rounded-md border px-3 py-2">
    <p className="text-sm font-medium">{title}{checkTime && <span className="font-normal text-muted-foreground"> · Last checked {checkTime}</span>}</p>
    <p className="text-sm text-muted-foreground">
      {lastSuccessAt && <>Last successful check <time dateTime={lastSuccessAt}>{new Date(lastSuccessAt).toLocaleString()}</time>. </>}
      {section.cards.length > 0 && 'Saved feed posts kept. '}{recovery}
    </p>
    {!refresh?.enabled ? <p className="text-sm text-muted-foreground">Resume updates to check again.</p>
      : dirty ? <p className="text-sm text-muted-foreground">Save your changes to check again.</p>
        : canCheck && <Button size="sm" variant="outline" onClick={onCheck}>Check Hub feeds</Button>}
  </div>;
}
