import { describe, expect, it } from 'vitest';
import { decryptString, encryptString } from '../worker/lib/crypto';
import { verifyDiscordInteractionSignature } from '../worker/lib/discord-crypto';

async function generateSyntheticEd25519Keypair() {
  const keyPair = (await crypto.subtle.generateKey(
    { name: 'Ed25519' },
    true,
    ['sign', 'verify'],
  )) as CryptoKeyPair;

  const rawPublic = new Uint8Array(
    (await crypto.subtle.exportKey('raw', keyPair.publicKey)) as ArrayBuffer,
  );
  const publicKeyHex = Array.from(rawPublic, (b) =>
    b.toString(16).padStart(2, '0'),
  ).join('');

  return { keyPair, publicKeyHex };
}

async function signPayload(
  privateKey: CryptoKey,
  timestamp: string,
  rawBody: Uint8Array,
): Promise<string> {
  const tsBytes = new TextEncoder().encode(timestamp);
  const message = new Uint8Array(tsBytes.byteLength + rawBody.byteLength);
  message.set(tsBytes, 0);
  message.set(rawBody, tsBytes.byteLength);

  const sigBuffer = await crypto.subtle.sign('Ed25519', privateKey, message);
  return Array.from(new Uint8Array(sigBuffer), (b) =>
    b.toString(16).padStart(2, '0'),
  ).join('');
}

describe('Discord Ed25519 signature verification & token encryption', () => {
  it('accepts a valid raw-body Ed25519 signature within timestamp window', async () => {
    const { keyPair, publicKeyHex } = await generateSyntheticEd25519Keypair();
    const nowMs = 1_765_000_000_000;
    const timestamp = String(Math.floor(nowMs / 1000));
    const rawBody = new TextEncoder().encode('{"type":1}');
    const signatureHex = await signPayload(keyPair.privateKey, timestamp, rawBody);

    const result = await verifyDiscordInteractionSignature({
      publicKeyHex,
      signatureHex,
      timestampHeader: timestamp,
      rawBody,
      nowMs,
    });

    expect(result).toEqual({ valid: true });
  });

  it('rejects altered raw body bytes even if JSON content is equivalent', async () => {
    const { keyPair, publicKeyHex } = await generateSyntheticEd25519Keypair();
    const nowMs = 1_765_000_000_000;
    const timestamp = String(Math.floor(nowMs / 1000));
    const originalBody = new TextEncoder().encode('{"type":1}');
    const alteredWhitespaceBody = new TextEncoder().encode('{ "type": 1 }');
    const signatureHex = await signPayload(
      keyPair.privateKey,
      timestamp,
      originalBody,
    );

    const result = await verifyDiscordInteractionSignature({
      publicKeyHex,
      signatureHex,
      timestampHeader: timestamp,
      rawBody: alteredWhitespaceBody,
      nowMs,
    });

    expect(result).toEqual({ valid: false, reason: 'signature_mismatch' });
  });

  it('rejects stale timestamps, missing headers, and malformed signatures', async () => {
    const { keyPair, publicKeyHex } = await generateSyntheticEd25519Keypair();
    const nowMs = 1_765_000_000_000;
    const staleTimestamp = String(Math.floor(nowMs / 1000) - 600);
    const rawBody = new TextEncoder().encode('{"type":1}');
    const signatureHex = await signPayload(
      keyPair.privateKey,
      staleTimestamp,
      rawBody,
    );

    expect(
      await verifyDiscordInteractionSignature({
        publicKeyHex,
        signatureHex,
        timestampHeader: staleTimestamp,
        rawBody,
        nowMs,
      }),
    ).toEqual({ valid: false, reason: 'stale_timestamp' });

    expect(
      await verifyDiscordInteractionSignature({
        publicKeyHex,
        signatureHex: null,
        timestampHeader: staleTimestamp,
        rawBody,
        nowMs,
      }),
    ).toEqual({ valid: false, reason: 'missing_headers' });

    expect(
      await verifyDiscordInteractionSignature({
        publicKeyHex,
        signatureHex: 'not-hex',
        timestampHeader: String(Math.floor(nowMs / 1000)),
        rawBody,
        nowMs,
      }),
    ).toEqual({ valid: false, reason: 'malformed_signature' });
  });

  it('encrypts and decrypts OAuth tokens with AES-256-GCM', async () => {
    const rawKey = new Uint8Array(32);
    crypto.getRandomValues(rawKey);
    const base64Key = btoa(String.fromCharCode(...rawKey));

    const ciphertext = await encryptString('synthetic-discord-access-token', base64Key);
    expect(ciphertext).not.toContain('synthetic-discord-access-token');
    const decrypted = await decryptString(ciphertext, base64Key);
    expect(decrypted).toBe('synthetic-discord-access-token');
  });
});
