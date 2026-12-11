import type { ReactionRoleEvent } from './reaction-role-events';
import type { CommunityEvent } from './community-events';
import type { StatsMinuteEnvelope } from './community-stats';
import type { ChannelAutomationEvent, StickyMessageEvent } from './sticky-message-events';

export const communityIntakePath = '/api/internal/community/events';
export const communityClockWindowMs = 5 * 60_000;
export const communityInboxRetentionMs = 7 * 24 * 60 * 60_000;

export const receiverPairingPath = '/api/internal/community/receiver';
const receiverPairingWindowMs = 90_000;

const encoder = new TextEncoder();

function importKey(value: BufferSource, usages: Array<'sign' | 'verify'>) {
  return crypto.subtle.importKey('raw', value, { name: 'HMAC', hash: 'SHA-256' }, false, usages);
}

function receiverChallenge(timestamp: string, nonce: string) {
  return encoder.encode(['intendant-receiver-v1', 'POST', receiverPairingPath, timestamp, nonce].join('\n'));
}

export async function signReceiverDiscovery(root: string, now: number) {
  const timestamp = String(now);
  const nonce = Array.from(crypto.getRandomValues(new Uint8Array(16)), n => n.toString(16).padStart(2, '0')).join('');
  const mac = await crypto.subtle.sign('HMAC', await importKey(encoder.encode(root), ['sign']), receiverChallenge(timestamp, nonce));
  return {
    'X-Intendant-Timestamp': timestamp,
    'X-Intendant-Nonce': nonce,
    'X-Intendant-Signature': Array.from(new Uint8Array(mac), n => n.toString(16).padStart(2, '0')).join(''),
  };
}

export async function verifyReceiverDiscovery(root: string, request: Request, now: number) {
  const timestamp = request.headers.get('X-Intendant-Timestamp') ?? '';
  const nonce = request.headers.get('X-Intendant-Nonce') ?? '';
  const signature = request.headers.get('X-Intendant-Signature') ?? '';
  if (!/^\d{13}$/.test(timestamp) || Math.abs(now - Number(timestamp)) > receiverPairingWindowMs ||
      !/^[a-f0-9]{32}$/.test(nonce) || !/^[a-f0-9]{64}$/.test(signature)) return false;
  const mac = Uint8Array.from(signature.match(/../g) ?? [], n => parseInt(n, 16));
  return crypto.subtle.verify('HMAC', await importKey(encoder.encode(root), ['verify']), mac, receiverChallenge(timestamp, nonce));
}

export async function deriveCommunityGuildKey(root: string, guildId: string) {
  if (root.length < 32 || !/^\d{17,20}$/.test(guildId)) throw new Error('Invalid community intake key scope');
  const key = await importKey(encoder.encode(root), ['sign']);
  return crypto.subtle.sign('HMAC', key, encoder.encode(`community-guild-v1:${guildId}`));
}

function signedBytes(guildId: string, timestamp: string, body: Uint8Array) {
  const prefix = encoder.encode(`intendant-community-v1\n${guildId}\n${timestamp}\n`);
  const bytes = new Uint8Array(prefix.length + body.length);
  bytes.set(prefix);
  bytes.set(body, prefix.length);
  return bytes;
}

export async function verifyCommunitySignature(key: ArrayBuffer, guildId: string, timestamp: string,
  body: Uint8Array, mac: Uint8Array<ArrayBuffer>) {
  return crypto.subtle.verify('HMAC', await importKey(key, ['verify']), mac, signedBytes(guildId, timestamp, body));
}

export interface AnnouncementWakeEnvelope {
  version: 1;
  type: 'announcement_wake';
  guildId: string;
  observedAt: number;
}

export function isAnnouncementWakeEnvelope(value: unknown): value is AnnouncementWakeEnvelope {
  if (!value || typeof value !== 'object') return false;
  const item = value as Record<string, unknown>;
  return item.version === 1
    && item.type === 'announcement_wake'
    && typeof item.guildId === 'string'
    && /^\d{17,20}$/.test(item.guildId)
    && typeof item.observedAt === 'number'
    && Number.isSafeInteger(item.observedAt)
    && item.observedAt >= 0;
}

export interface ReceiverCheckEnvelope {
  version: 1;
  type: 'receiver_check';
  guildId: string;
}

export async function signCommunityEvent(
  event: CommunityEvent | StatsMinuteEnvelope | ReactionRoleEvent | AnnouncementWakeEnvelope | ReceiverCheckEnvelope
    | StickyMessageEvent | ChannelAutomationEvent,
  key: ArrayBuffer,
  now: number,
) {
  if (key.byteLength !== 32) throw new Error('Invalid community guild key');
  const body = JSON.stringify(event);
  const timestamp = String(now);
  const signature = await crypto.subtle.sign('HMAC', await importKey(key, ['sign']),
    signedBytes(event.guildId, timestamp, encoder.encode(body)));
  return {
    body,
    headers: {
      'Content-Type': 'application/json',
      'X-Intendant-Guild': event.guildId,
      'X-Intendant-Timestamp': timestamp,
      'X-Intendant-Signature': Array.from(new Uint8Array(signature), (byte) => byte.toString(16).padStart(2, '0')).join(''),
    },
  };
}
