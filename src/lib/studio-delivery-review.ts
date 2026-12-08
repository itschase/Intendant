import type { DeliveryDiagnosticPublication } from '../../shared/delivery-diagnostics';
import { STUDIO_RECORD_ID } from '../../shared/studio-receipts';

const LIMIT = 20;
const MAX_AGE_MS = 30 * 24 * 60 * 60 * 1000;
const MAX_STORED_CHARACTERS = 16_000;

export const DELIVERY_REVIEW_STATES = [
  { value: 'pending', title: 'Check later', label: 'Check pending' },
  { value: 'not-found', title: 'No message found', label: 'Operator did not find a message' },
  { value: 'found', title: 'Found in Discord', label: 'Operator found a message' },
] as const;

export type DeliveryReviewState = typeof DELIVERY_REVIEW_STATES[number]['value'];
export type DeliveryReviewStorage = {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  removeItem(key: string): void;
};
export type DeliveryReviewNote = {
  publicationId: string;
  evidence: string;
  state: DeliveryReviewState;
  notedAt: number;
};

export function createDeliveryReviewNote(
  publicationId: string, evidence: string, state: DeliveryReviewState, notedAt = Date.now(),
): DeliveryReviewNote {
  return { publicationId, evidence, state, notedAt };
}

const allowedStatuses = new Set(['pending', 'sent', 'edited', 'deleted', 'failed', 'ambiguous', 'rate_limited', 'blocked_permissions']);
const isDiscordId = (value?: string) => typeof value === 'string' && /^\d{17,20}$/.test(value);
export function deliveryReviewKey(accountId: string | undefined, guildId: string): string | null {
  return isDiscordId(accountId) && isDiscordId(guildId) ? 'intendant:delivery-review:v1:' + accountId + ':' + guildId : null;
}

// The snapshot has no unique retry generation. This compares observed evidence, not
// an attestation of delivery and not proof that a retry has not happened.
export function observedDeliveryEvidence(record: DeliveryDiagnosticPublication): string | null {
  if (!STUDIO_RECORD_ID.test(record.id) || !isDiscordId(record.channelId)
    || (record.threadId !== null && !isDiscordId(record.threadId))
    || (record.discordMessageId !== null && !isDiscordId(record.discordMessageId))
    || typeof record.isTest !== 'boolean' || !allowedStatuses.has(record.status)
    || typeof record.createdAt !== 'string' || record.createdAt.length > 40 || !Number.isFinite(Date.parse(record.createdAt))) return null;
  return JSON.stringify([record.status, record.channelId, record.threadId, record.discordMessageId, record.isTest, record.createdAt]);
}

function isStoredEvidence(value: unknown, id: string): value is string {
  if (typeof value !== 'string' || value.length > 180) return false;
  try {
    const json = JSON.parse(value) as unknown;
    if (!Array.isArray(json) || json.length !== 6) return false;
    return value === observedDeliveryEvidence({
      id, channelName: '', status: json[0], channelId: json[1], threadId: json[2],
      discordMessageId: json[3], isTest: json[4], createdAt: json[5],
    });
  } catch { return false; }
}

function isReviewNote(raw: unknown, now: number): raw is DeliveryReviewNote {
  if (!raw || typeof raw !== 'object') return false;
  const item = raw as Record<string, unknown>;
  return typeof item.publicationId === 'string' && STUDIO_RECORD_ID.test(item.publicationId)
    && isStoredEvidence(item.evidence, item.publicationId)
    && DELIVERY_REVIEW_STATES.some(option => option.value === item.state)
    && typeof item.notedAt === 'number' && Number.isSafeInteger(item.notedAt)
    && item.notedAt <= now && now - item.notedAt <= MAX_AGE_MS;
}

export function readDeliveryReviews(storage: DeliveryReviewStorage | null, key: string | null, now = Date.now()): {
  notes: DeliveryReviewNote[];
  storageAvailable: boolean;
} {
  if (!storage || !key) return { notes: [], storageAvailable: false };
  let raw: string | null;
  try { raw = storage.getItem(key); }
  catch { return { notes: [], storageAvailable: false }; }
  if (!raw || raw.length > MAX_STORED_CHARACTERS) return { notes: [], storageAvailable: true };
  try {
    const values = JSON.parse(raw) as unknown;
    if (!Array.isArray(values)) return { notes: [], storageAvailable: true };
    const byId = new Map<string, DeliveryReviewNote>();
    for (const item of values.filter(value => isReviewNote(value, now)).sort((a, b) => b.notedAt - a.notedAt)) {
      if (!byId.has(item.publicationId)) byId.set(item.publicationId, {
        publicationId: item.publicationId, evidence: item.evidence, state: item.state, notedAt: item.notedAt,
      });
      if (byId.size === LIMIT) break;
    }
    return { notes: [...byId.values()], storageAvailable: true };
  } catch { return { notes: [], storageAvailable: true }; }
}

export function updateDeliveryReview(
  storage: DeliveryReviewStorage | null, key: string | null, current: readonly DeliveryReviewNote[],
  publicationId: string, note: DeliveryReviewNote | null,
): { notes: DeliveryReviewNote[]; storageAvailable: boolean } {
  const latest = readDeliveryReviews(storage, key);
  const from = latest.storageAvailable ? latest.notes : current;
  const notes = [...(note ? [note] : []), ...from.filter(item => item.publicationId !== publicationId)].slice(0, LIMIT);
  if (!storage || !key) return { notes, storageAvailable: false };
  try {
    if (notes.length) storage.setItem(key, JSON.stringify(notes));
    else storage.removeItem(key);
    return { notes, storageAvailable: true };
  } catch { return { notes, storageAvailable: false }; }
}
