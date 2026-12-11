/**
 * Content-free planning for a reviewed mirror route. The caller must build
 * endpoint access evidence from live Discord checks, never from request JSON.
 */
const snowflake = (value: unknown): value is string => typeof value === 'string' && /^[1-9]\d{16,19}$/.test(value);

type Endpoint = { guildId: string; channelId: string };
type Route = {
  source: Endpoint;
  destination: Endpoint;
  active: boolean;
  crossServerConsent: boolean;
  networkLinkActive: boolean;
};
type MirrorEvent = Endpoint & {
  messageId: string;
  action: 'create' | 'edit' | 'delete';
  origin: 'human' | 'bot' | 'webhook' | 'unknown';
};
type Receipt = {
  source: Endpoint & { messageId: string };
  destination: Endpoint & { messageId: string };
};
type Access = {
  sourceReadable: boolean;
  destinationWritable: boolean;
  audience: 'verified-equivalent-or-narrower' | 'wider' | 'unverified';
};
type MirrorPlan =
  | { action: 'skip'; reason: 'out_of_scope' | 'access_unverified' | 'link_unapproved' | 'receipt_missing' | 'already_created' }
  | { action: 'create'; suppressMentions: true }
  | { action: 'edit'; messageId: string; suppressMentions: true }
  | { action: 'delete'; messageId: string };

const matches = (a: Endpoint, b: Endpoint) => a.guildId === b.guildId && a.channelId === b.channelId;
const valid = (a: Endpoint) => snowflake(a.guildId) && snowflake(a.channelId);

/** Do not forward message text, attachment bytes, or a cross-server role mention from this function. */
export function planMirrorDelivery(route: Route, event: MirrorEvent, access: Access, receipt?: Receipt): MirrorPlan {
  if (!route.active || !valid(route.source) || !valid(route.destination)
    || !snowflake(event.messageId) || matches(route.source, route.destination)
    || !matches(event, route.source) || event.origin !== 'human'
    || (event.action !== 'create' && event.action !== 'edit' && event.action !== 'delete')) return { action: 'skip', reason: 'out_of_scope' };
  if (!access.sourceReadable || !access.destinationWritable || access.audience !== 'verified-equivalent-or-narrower') {
    return { action: 'skip', reason: 'access_unverified' };
  }
  if (route.source.guildId !== route.destination.guildId && (!route.crossServerConsent || !route.networkLinkActive)) {
    return { action: 'skip', reason: 'link_unapproved' };
  }
  if (event.action === 'create') {
    // Existing receipts must be reconciled before re-posting, even if malformed or stale.
    return receipt ? { action: 'skip', reason: 'already_created' } : { action: 'create', suppressMentions: true };
  }
  if (!receipt || !matches(receipt.source, event) || !matches(receipt.destination, route.destination)
    || receipt.source.messageId !== event.messageId || !snowflake(receipt.destination.messageId)
    || receipt.destination.messageId === event.messageId) return { action: 'skip', reason: 'receipt_missing' };
  return event.action === 'edit'
    ? { action: 'edit', messageId: receipt.destination.messageId, suppressMentions: true }
    : { action: 'delete', messageId: receipt.destination.messageId };
}
