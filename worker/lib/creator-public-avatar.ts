import type { CreatorFeedSource } from '../../shared/creator-feed-sources';
import type { Env } from '../types';
import type { FetchLike } from './discord-api';
import { refreshInstagramPublicAvatar, storeCreatorPublicAvatar } from './creator-instagram-public-avatar';
import { fetchFacebookPublicAvatar } from './creator-facebook-public-avatar';

export async function refreshPublicCreatorAvatar(env: Env, guildId: string, source: CreatorFeedSource,
  origin: string, fetcher: FetchLike): Promise<string | null> {
  if (source.platform === 'Instagram') return refreshInstagramPublicAvatar(env, guildId, source.handle, origin, fetcher);
  if (source.platform !== 'Facebook') return null;
  const signal = AbortSignal.timeout(6500);
  try {
    const profile = new URL(source.url);
    const id = profile.searchParams.get('id');
    if (!id) return null;
    const photo = await fetchFacebookPublicAvatar(profile, fetcher, signal);
    return photo ? storeCreatorPublicAvatar(env, guildId, 'facebook:' + id, origin, fetcher, photo, signal, 'Facebook public profile photo') : null;
  } catch { return null; }
}
