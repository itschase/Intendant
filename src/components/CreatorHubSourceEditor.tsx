import { socialPlatformColor } from '../../shared/social-platform-colors';
import { useId, useState } from 'react';
import { parseCreatorFeedSource } from '../../shared/creator-feed-sources';
import type { CreatorSection } from '../../shared/creator-hub';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';

export function CreatorHubSourceEditor({ section, otherProfiles, disabled, resolveProfile, onApply }: {
  section: CreatorSection; otherProfiles: ReadonlySet<string>; disabled: boolean;
  resolveProfile: (url: string) => Promise<CreatorSection>;
  onApply: (previous: CreatorSection, replacement: CreatorSection) => boolean;
}) {
  const id = useId();
  const [url, setUrl] = useState(section.profileUrl);
  const [loading, setLoading] = useState(false);
  const [message, setMessage] = useState('');
  const [preview, setPreview] = useState<{ previous: CreatorSection; next: CreatorSection }>();
  const current = parseCreatorFeedSource(section.profileUrl);
  const parsed = parseCreatorFeedSource(url);
  const sameProfile = !!parsed && parsed.url === current?.url;
  const canCheckSame = section.mode === 'links' && !!current?.automatic;
  const duplicate = !!parsed && !sameProfile && otherProfiles.has(parsed.url);
  const validPreview = !!preview && preview.previous === section &&
    (!otherProfiles.has(preview.next.profileUrl) || preview.next.profileUrl === current?.url);

  async function check() {
    if (!parsed || disabled || loading || duplicate || (sameProfile && !canCheckSame)) return;
    setPreview(undefined);
    setMessage('');
    setLoading(true);
    try {
      const next = await resolveProfile(parsed.url);
      if (parseCreatorFeedSource(next.profileUrl)?.url !== parsed.url) {
        setMessage('The returned profile did not match this link. Nothing changed.');
        return;
      }
      if (sameProfile && next.mode !== 'automatic') {
        setMessage('This profile is still available as a link only. Nothing changed.');
        return;
      }
      setPreview({ previous: section, next });
    } catch (reason) {
      setMessage(reason instanceof Error ? reason.message : 'Could not check this profile. Nothing changed.');
    } finally { setLoading(false); }
  }

  return <details className="rounded-md border px-3 py-2">
    <summary className="cursor-pointer text-sm font-medium">Change source</summary>
    <div className="mt-3 space-y-3">
      <div className="space-y-1.5">
        <Label htmlFor={id}>Replacement profile URL</Label>
        <Input id={id} value={url} maxLength={500} disabled={loading || disabled}
          onChange={event => { setUrl(event.target.value); setPreview(undefined); setMessage(''); }} />
      </div>
      {duplicate && <p className="text-sm text-destructive">This exact profile is already in the Hub.</p>}
      <div className="flex flex-wrap items-center gap-2">
        <Button size="sm" variant="outline" disabled={disabled || loading || !parsed || duplicate || (sameProfile && !canCheckSame)}
          onClick={() => void check()}>{loading ? 'Checking…' : sameProfile && canCheckSame ? 'Check for automatic posts' : 'Preview replacement'}</Button>
        {message && <p role="status" className="text-sm text-muted-foreground">{message}</p>}
      </div>
      {preview && !validPreview && <p className="text-sm text-muted-foreground">The draft changed. Check the profile again.</p>}
      {preview && validPreview && <div className="space-y-2 rounded-md border p-3">
        <p className="text-sm font-medium">{preview.next.platform} · {preview.next.displayName || preview.next.handle}</p>
        <p className="break-words text-xs text-muted-foreground">{preview.next.profileUrl}</p>
        {preview.next.mode === 'automatic'
          ? preview.next.cards.length ? <ul className="list-disc space-y-1 pl-5 text-sm">
            {preview.next.cards.map(card => <li key={card.url}>{card.title}</li>)}
          </ul> : <p className="text-sm text-muted-foreground">No recent posts returned.</p>
          : <p className="text-sm text-muted-foreground">Profile link only. No automatic posts.</p>}
        {preview.next.profileUrl !== current?.url &&
          <p className="text-sm text-muted-foreground">Keeps account order, custom colors and layout. Old posts, pins and profile-specific text and images are not copied.</p>}
        <div className="flex flex-wrap gap-2">
          <Button size="sm" disabled={disabled} onClick={() => {
            const replacement: CreatorSection = preview.next.profileUrl === current?.url
              ? { ...section, ...preview.next, accent: section.accent, ...(section.subtitle && { subtitle: section.subtitle }),
                ...(preview.next.mode === 'links' && { cards: section.cards }) }
              : { ...preview.next, accent: section.accent.toUpperCase() === socialPlatformColor(section.platform)
                ? socialPlatformColor(preview.next.platform) : section.accent, ...(section.layout && { layout: section.layout }), ...(section.postLimit !== undefined && { postLimit: section.postLimit }) };
            if (!onApply(preview.previous, replacement)) { setMessage('The draft changed. Check the profile again.'); return; }
            setPreview(undefined);
          }}>Use in draft</Button>
          <Button size="sm" variant="ghost" onClick={() => setPreview(undefined)}>Cancel preview</Button>
        </div>
      </div>}
    </div>
  </details>;
}
