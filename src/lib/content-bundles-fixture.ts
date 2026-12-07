import type { ContentBundle } from '../../shared/content-bundles';

// Shared only between fixture workspaces within a browser session.
const buckets = new Map<string, ContentBundle[]>();

export function readFixtureContentBundles(guildId: string): ContentBundle[] {
  return buckets.get(guildId) ?? [];
}

export function writeFixtureContentBundles(guildId: string, bundles: ContentBundle[]): void {
  buckets.set(guildId, bundles);
}
