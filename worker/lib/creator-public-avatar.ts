import type { CreatorFeedSource } from '../../shared/creator-feed-sources';
import type { Env } from '../types';
import type { FetchLike } from './discord-api';
import { refreshInstagramPublicAvatar, storeCreatorPublicAvatar } from './creator-instagram-public-avatar';
import { fetchNativePublicAvatar } from './creator-native-public-avatars';
import { fetchFacebookPublicAvatar } from './creator-facebook-public-avatar';

export async function refreshPublicCreatorAvatar(env: Env, guildId: string, source: CreatorFeedSource,
  origin: string, fetcher: FetchLike): Promise<string | null> {
  if (source.platform === 'Instagram') return refreshInstagramPublicAvatar(env, guildId, source.handle, origin, fetcher);
  if (source.platform !== 'Facebook' && source.platform !== 'X' && source.platform !== 'Snapchat') return null;
  const signal = AbortSignal.timeout(6500);
  try {
    const profile = new URL(source.url);
    const id = source.platform === 'Facebook' ? profile.searchParams.get('id') : source.handle;
    if (!id) return null;
    const photo = source.platform === 'Facebook' ? await fetchFacebookPublicAvatar(profile, fetcher, signal)
      : await fetchNativePublicAvatar(source.platform, profile, fetcher, signal);
    return photo ? storeCreatorPublicAvatar(env, guildId, source.platform.toLowerCase() + ':' + id, origin, fetcher, photo, signal, source.platform + ' public profile photo') : null;
  } catch { return null; }
}
