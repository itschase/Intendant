const textEncoder = new TextEncoder();

export const MAX_INTERACTION_TIMESTAMP_DRIFT_SECONDS = 300;

export function hexToBytes(hex: string): Uint8Array | null {
  if (!/^[0-9a-fA-F]+$/.test(hex) || hex.length % 2 !== 0) {
    return null;
  }
  const bytes = new Uint8Array(hex.length / 2);
  for (let i = 0; i < bytes.length; i += 1) {
    bytes[i] = parseInt(hex.slice(i * 2, i * 2 + 2), 16);
  }
  return bytes;
}

export interface VerifyDiscordRequestOptions {
  publicKeyHex: string;
  signatureHex: string | null;
  timestampHeader: string | null;
  rawBody: Uint8Array;
  nowMs?: number;
  maxDriftSeconds?: number;
}

export interface VerifyDiscordRequestResult {
  valid: boolean;
  reason?: 'missing_headers' | 'malformed_signature' | 'malformed_timestamp' | 'stale_timestamp' | 'invalid_public_key' | 'signature_mismatch';
}

/**
 * Verifies Discord Ed25519 request signature over timestamp + exact raw request body bytes
 * before JSON parsing or any domain/database work.
 */
export async function verifyDiscordInteractionSignature(
  options: VerifyDiscordRequestOptions,
): Promise<VerifyDiscordRequestResult> {
  const {
    publicKeyHex,
    signatureHex,
    timestampHeader,
    rawBody,
    nowMs = Date.now(),
    maxDriftSeconds = MAX_INTERACTION_TIMESTAMP_DRIFT_SECONDS,
  } = options;

  if (!signatureHex || !timestampHeader) {
    return { valid: false, reason: 'missing_headers' };
  }

  if (!/^\d{9,13}$/.test(timestampHeader.trim())) {
    return { valid: false, reason: 'malformed_timestamp' };
  }

  const timestampSeconds = Number(timestampHeader.trim());
  const nowSeconds = Math.floor(nowMs / 1000);
  if (!Number.isFinite(timestampSeconds) || Math.abs(nowSeconds - timestampSeconds) > maxDriftSeconds) {
    return { valid: false, reason: 'stale_timestamp' };
  }

  const signatureBytes = hexToBytes(signatureHex.trim());
  if (!signatureBytes || signatureBytes.byteLength !== 64) {
    return { valid: false, reason: 'malformed_signature' };
  }

  const publicKeyBytes = hexToBytes(publicKeyHex.trim());
  if (!publicKeyBytes || publicKeyBytes.byteLength !== 32) {
    return { valid: false, reason: 'invalid_public_key' };
  }

  try {
    const key = await crypto.subtle.importKey(
      'raw',
      new Uint8Array(publicKeyBytes),
      { name: 'Ed25519' },
      false,
      ['verify'],
    );
    const timestampBytes = textEncoder.encode(timestampHeader);
    const signedPayload = new Uint8Array(timestampBytes.byteLength + rawBody.byteLength);
    signedPayload.set(timestampBytes, 0);
    signedPayload.set(rawBody, timestampBytes.byteLength);

    const verified = await crypto.subtle.verify(
      'Ed25519',
      key,
      new Uint8Array(signatureBytes),
      signedPayload,
    );

    if (!verified) {
      return { valid: false, reason: 'signature_mismatch' };
    }
    return { valid: true };
  } catch {
    return { valid: false, reason: 'signature_mismatch' };
  }
}
