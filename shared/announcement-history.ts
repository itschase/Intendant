// The cursor stays in component memory and an authenticated request header, not the URL.
export const announcementHistoryCursorHeader = 'X-Intendant-Announcement-History-After';
export type AnnouncementHistoryCursor = { queued_at: number; rule_id: string; event_key: string };

export function encodeAnnouncementHistoryCursor(row: AnnouncementHistoryCursor): string {
  return encodeURIComponent(JSON.stringify([row.queued_at, row.rule_id, row.event_key]));
}

export function parseAnnouncementHistoryCursor(input: string): AnnouncementHistoryCursor | null {
  if (!input || input.length > 4096) return null;
  try {
    const decoded: unknown = JSON.parse(decodeURIComponent(input));
    if (!Array.isArray(decoded) || decoded.length !== 3) return null;
    const [queued_at, rule_id, event_key] = decoded;
    if (!Number.isSafeInteger(queued_at) || queued_at < 0 ||
      typeof rule_id !== 'string' || !rule_id || rule_id.length > 256 ||
      typeof event_key !== 'string' || !event_key || event_key.length > 512) return null;
    return { queued_at, rule_id, event_key };
  } catch {
    return null;
  }
}

export const announcementReceiptLookupHeader = 'X-Intendant-Announcement-Receipt';
export const announcementReceiptLookupLimit = 100;
export type AnnouncementReceipt = { rule_id: string; channel_id: string; queued_at: number; discord_message_id: string };
