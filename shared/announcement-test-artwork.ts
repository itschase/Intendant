export const announcementTestArtworkMime = 'application/vnd.intendant.announcement-test-webp';
export const announcementTestMetadataMax = 450_000;
export const announcementTestWebpMax = 3 * 1024 * 1024;
export const announcementTestArtworkMax = 4 + announcementTestMetadataMax + announcementTestWebpMax;

export function packAnnouncementTestArtwork(metadata: unknown, artwork: Blob) {
  if (artwork.type !== 'image/webp' || artwork.size < 25 || artwork.size > announcementTestWebpMax) return;
  const json = new TextEncoder().encode(JSON.stringify(metadata));
  if (json.length > announcementTestMetadataMax) return;
  const header = new Uint8Array(4);
  new DataView(header.buffer).setUint32(0, json.length);
  return new Blob([header, json, artwork], { type: announcementTestArtworkMime });
}

export function unpackAnnouncementTestArtwork(bytes: Uint8Array) {
  if (bytes.length < 31 || bytes.length > announcementTestArtworkMax) return null;
  const length = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength).getUint32(0);
  if (length < 2 || length > announcementTestMetadataMax || bytes.length - 4 - length < 25 ||
    bytes.length - 4 - length > announcementTestWebpMax) return null;
  return { metadata: bytes.subarray(4, 4 + length), artwork: bytes.subarray(4 + length) };
}

/** Our encoder sends a single VP8L chunk. Inspect framing without decoding pixels on the server. */
export function isAnnouncementTestWebp(bytes: Uint8Array, width: number, height: number) {
  if (bytes.length < 26 || bytes.length > announcementTestWebpMax) return false;
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  if (view.getUint32(0) !== 0x52494646 || view.getUint32(4, true) !== bytes.length - 8 ||
    view.getUint32(8) !== 0x57454250 || view.getUint32(12) !== 0x5650384c || bytes[20] !== 0x2f) return false;
  const chunkLength = view.getUint32(16, true);
  if (chunkLength <= 5 || 20 + chunkLength + (chunkLength % 2) !== bytes.length) return false;
  const info = view.getUint32(21, true);
  return (info >>> 29) === 0 && (info & 0x3fff) + 1 === width && ((info >>> 14) & 0x3fff) + 1 === height;
}
