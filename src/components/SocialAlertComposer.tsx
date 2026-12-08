import { socialPlatformColor } from '../../shared/social-platform-colors';
import { DiscordPayloadPreview } from '@/components/DiscordPayloadPreview';
import { PaletteLibrary } from '@/components/PaletteLibrary';
import { useEffect, useId, useRef, useState } from 'react';
import type { SocialAlertMessage, SocialProviderId, TemplateSampleVariables, YouTubeUploadList } from '../../shared/types';
import { buildSocialAlertDraft, socialAlertPreviewVars, socialMessagePreset, withYouTubeAlertThumbnail } from '../../shared/social-alert-message';
import { validateAndRenderEmbedDraft } from '../../shared/embed-validation';
import { EmbedPreview } from '@/components/EmbedPreview';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Checkbox } from '@/components/ui/checkbox';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Textarea } from '@/components/ui/textarea';
import { cn } from '@/lib/utils';

interface ComposerProps {
  paletteScope?: { guildId: string; fixture: boolean };
  provider: SocialProviderId;
  value: SocialAlertMessage;
  onChange: (next: SocialAlertMessage) => void;
  ruleId?: string;
  sourceName?: string;
  sourceHandle?: string;
  sourceAvatarUrl?: string | null;
  senderName?: string;
  senderAvatarUrl?: string | null;
  previewRoles?: Array<{ id: string; name: string }>;
  previewVariables?: TemplateSampleVariables;
  onLoadUploads?: (ruleId: string) => Promise<YouTubeUploadList>;
}

const TOKENS = [
  ['Creator', '{{author.name}}'],
  ['Provider', '{{source.name}}'],
  ['Handle', '{{source.handle}}'],
  ['Title', '{{event.title}}'],
  ['Summary', '{{event.summary}}'],
  ['Link', '{{event.url}}'],
] as const;

export function SocialAlertComposer({
  provider, value, onChange, paletteScope, ruleId, sourceName, sourceHandle, sourceAvatarUrl,
  senderName = 'Intendant', senderAvatarUrl, previewRoles = [], previewVariables, onLoadUploads,
}: ComposerProps) {
  const id = useId();
  const [panel, setPanel] = useState<'compose' | 'preview'>('compose');
  const [uploads, setUploads] = useState<YouTubeUploadList['videos']>([]);
  const [uploadState, setUploadState] = useState<'initial' | 'loaded' | 'unavailable'>('initial');
  const [selection, setSelection] = useState('');
  const load = useRef(onLoadUploads);
  const pending = useRef<Promise<YouTubeUploadList> | null>(null);
  const intro = useRef<HTMLTextAreaElement>(null);
  const heading = useRef<HTMLInputElement>(null);
  const body = useRef<HTMLTextAreaElement>(null);
  const insertTarget = useRef<'introText' | 'title' | 'body'>('body');
  const canLoad = !previewVariables && provider === 'youtube' && Boolean(ruleId && onLoadUploads);

  useEffect(() => {
    if (!canLoad || !ruleId || !load.current) return;
    let active = true;
    const request = pending.current ??= load.current(ruleId);
    void request.then((data) => {
      if (!active) return;
      setUploads(data.videos);
      setSelection(data.videos[0]?.id ?? '');
      setUploadState('loaded');
    }, () => { if (active) setUploadState('unavailable'); });
    return () => { active = false; };
  }, [canLoad, ruleId]);

  const video = uploads.find((item) => item.id === selection);
  const templateSample = socialAlertPreviewVars(provider);
  const sample: TemplateSampleVariables = {
    ...templateSample,
    'source.name': provider === 'youtube' ? 'YouTube' : provider.charAt(0).toUpperCase() + provider.slice(1),
    'source.handle': sourceHandle || '@examplecreator',
    'author.name': sourceName || templateSample['author.name'],
    'author.avatar_url': sourceAvatarUrl ?? '',
    'event.summary': sourceName ? 'New update from ' + sourceName : 'A preview of the latest update.',
  };
  const variables: TemplateSampleVariables = previewVariables ?? (video ? {
    ...sample,
    'author.name': video.authorName || sample['author.name'],
    'event.title': video.title,
    'event.summary': 'Upload by ' + video.authorName,
    'event.category': 'YouTube Upload',
    'event.type': 'upload',
    'event.url': video.url,
    'media.thumbnail_url': video.thumbnailUrl,
    'media.image_url': '',
    'timestamp.iso': video.publishedAt,
  } : sample);
  const draft = buildSocialAlertDraft(value);
  const validation = validateAndRenderEmbedDraft({
    messageMode: 'components_v2',
    draft: provider === 'youtube' ? withYouTubeAlertThumbnail(draft, variables['media.thumbnail_url']) : draft,
    variables,
  });
  const set = (patch: Partial<SocialAlertMessage>) => onChange({ ...value, ...patch });

  function insertVariable(token: string) {
    const field = insertTarget.current;
    const input = field === 'title' ? heading.current : field === 'introText' ? intro.current : body.current;
    const original = value[field] ?? '';
    const start = input?.selectionStart ?? original.length;
    const end = input?.selectionEnd ?? start;
    const updated = original.slice(0, start) + token + original.slice(end);
    if (updated.length > (field === 'title' ? 250 : field === 'introText' ? 500 : 3000)) return;
    set({ [field]: updated });
    requestAnimationFrame(() => {
      input?.focus();
      input?.setSelectionRange(start + token.length, start + token.length);
    });
  }

  return (
    <section aria-label="Alert message editor" className="min-w-0 rounded-md border border-border">
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-border px-3 py-3 sm:px-4">
        <p className="font-medium">Alert message</p>
        <div role="group" aria-label="Editor view" className="flex gap-1 lg:hidden">
          <Button size="sm" type="button" variant={panel === 'compose' ? 'secondary' : 'ghost'}
            aria-pressed={panel === 'compose'} aria-controls={id + '-compose'} onClick={() => setPanel('compose')}>Compose</Button>
          <Button size="sm" type="button" variant={panel === 'preview' ? 'secondary' : 'ghost'}
            aria-pressed={panel === 'preview'} aria-controls={id + '-preview'} onClick={() => setPanel('preview')}>Preview</Button>
        </div>
      </div>
      <div className="grid min-w-0 lg:grid-cols-2">
        <div id={id + '-compose'} className={cn('min-w-0 space-y-4 p-3 sm:p-4 lg:block', panel !== 'compose' && 'hidden')}>
          <div className="grid gap-3 sm:grid-cols-[minmax(0,1fr)_auto] sm:items-end">
            <div className="min-w-0 space-y-1.5">
              <Label htmlFor={id + '-layout'}>Layout preset</Label>
              <Select value={value.layout} onValueChange={(layout) => set({ layout: layout === 'compact' ? 'compact' : 'card' })}>
                <SelectTrigger id={id + '-layout'} className="w-full"><SelectValue /></SelectTrigger>
                <SelectContent position="popper" align="start">
                  <SelectItem value="card">Alert card</SelectItem>
                  <SelectItem value="compact">Compact update</SelectItem>
                </SelectContent>
              </Select>
            </div>
            <Button className="justify-self-start" type="button" variant="outline"
              onClick={() => onChange(socialMessagePreset(provider, value.layout))}>Reset to preset</Button>
          </div>
          <div className="min-w-0 space-y-1.5">
            <div className="flex flex-wrap items-baseline justify-between gap-1">
              <Label htmlFor={id + '-intro'}>Text above the alert <span className="text-xs font-normal text-muted-foreground">(optional)</span></Label>
              <span className="text-xs text-muted-foreground tabular-nums">{(value.introText ?? '').length}/500</span>
            </div>
            <Textarea ref={intro} id={id + '-intro'} aria-describedby={id + '-intro-hint'} value={value.introText ?? ''}
              maxLength={500} rows={2} placeholder="Add a short note…" onFocus={() => { insertTarget.current = 'introText'; }}
              onChange={(event) => set({ introText: event.target.value })} />
            <p id={id + '-intro-hint'} className="text-xs text-muted-foreground text-pretty">This note appears before any role mentions and the alert itself.</p>
          </div>
          <div className="min-w-0 space-y-1.5">
            <Label htmlFor={id + '-heading'}>Heading <span className="text-xs font-normal text-muted-foreground">(optional)</span></Label>
            <Input ref={heading} id={id + '-heading'} value={value.title} maxLength={250} onFocus={() => { insertTarget.current = 'title'; }}
              onChange={(event) => set({ title: event.target.value })} />
          </div>
          <div className="min-w-0 space-y-1.5">
            <div className="flex justify-between gap-2">
              <Label htmlFor={id + '-body'}>Message text</Label>
              <span className="text-xs text-muted-foreground tabular-nums">{value.body.length}/3000</span>
            </div>
            <Textarea ref={body} id={id + '-body'} aria-describedby={id + '-variables'} value={value.body} maxLength={3000}
              rows={5} onFocus={() => { insertTarget.current = 'body'; }} onChange={(event) => set({ body: event.target.value })} />
            <p id={id + '-variables'} className="text-xs text-muted-foreground text-pretty">Insert a variable in the last field you edited.</p>
            <div role="group" aria-label="Insert variable" className="flex flex-wrap gap-1.5">
              {TOKENS.map(([label, token]) => <Button key={token} type="button" variant="outline" size="xs" title={token}
                onClick={() => insertVariable(token)}>{label}</Button>)}
            </div>
          </div>
          <div className="grid items-start gap-3 sm:grid-cols-[minmax(0,1fr)_6rem]">
            <div className="min-w-0 space-y-1.5">
              <Label htmlFor={id + '-link'}>Link button label</Label>
              <Input id={id + '-link'} maxLength={80} value={value.linkLabel} onChange={(event) => set({ linkLabel: event.target.value })} />
            </div>
            {value.layout === 'card' ? (
              <div className="min-w-0 space-y-1.5">
                <Label htmlFor={id + '-accent'}>Card accent</Label>
                <Input id={id + '-accent'} type="color" className="block w-full cursor-pointer px-2 py-1" value={value.accentColor}
                  onChange={(event) => set({ accentColor: event.target.value })} />
                <Button type="button" size="xs" variant="ghost" onClick={() => set({ accentColor: socialPlatformColor(provider) })}>Use platform color</Button>
              </div>
            ) : null}
          </div>
          {value.layout === 'card' && paletteScope && <PaletteLibrary {...paletteScope}
            onApply={colors => set({ accentColor: colors.accent })} />}
          {provider === 'youtube' ? (
            <label className="flex items-center gap-2 text-sm">
              <Checkbox checked={value.showThumbnail ?? value.layout === 'card'} onCheckedChange={(checked) => set({ showThumbnail: checked === true })} />
              Show video thumbnail
            </label>
          ) : null}
        </div>
        <div id={id + '-preview'} className={cn('min-w-0 space-y-3 bg-muted/20 p-3 sm:p-4 lg:block lg:border-l lg:border-border', panel !== 'preview' && 'hidden')}>
          <div className="flex flex-wrap items-center justify-between gap-2">
            <p className="text-sm font-medium">Discord preview</p>
            <Badge variant="outline">{previewVariables ? 'Sent event' : video ? 'Public upload' : 'Example data'}</Badge>
          </div>
          {uploads.length ? (
            <div className="min-w-0 space-y-1.5">
              <Label htmlFor={id + '-source'}>Preview video</Label>
              <Select value={selection} onValueChange={setSelection}>
                <SelectTrigger id={id + '-source'} className="w-full"><SelectValue /></SelectTrigger>
                <SelectContent position="popper" align="start" className="max-w-[min(28rem,calc(100vw-3rem))]">
                  {uploads.map((item) => <SelectItem key={item.id} value={item.id} className="whitespace-normal">{item.title}</SelectItem>)}
                </SelectContent>
              </Select>
            </div>
          ) : !previewVariables ? (
            <p className="text-xs text-muted-foreground" role="status">
              {canLoad && uploadState === 'initial' ? 'Looking up recent uploads. Example shown for now.'
                : uploadState === 'unavailable' ? 'Could not load recent uploads. Previewing with an example.'
                  : canLoad ? 'No recent public upload available. Previewing with an example.'
                  : 'Example only. Live alerts use the actual event.'}
            </p>
          ) : null}
          <EmbedPreview messageMode="components_v2" validation={validation} senderName={senderName} senderAvatarUrl={senderAvatarUrl}
            previewWidth="desktop" onPreviewWidthChange={() => {}} socialComposer previewSocialRoles={previewRoles} />
          <DiscordPayloadPreview validation={validation} />
        </div>
      </div>
    </section>
  );
}

