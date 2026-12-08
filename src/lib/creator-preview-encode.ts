import createEncoder, { type WebPModule } from '@jsquash/webp/codec/enc/webp_enc.js';
import wasmUrl from '@jsquash/webp/codec/enc/webp_enc.wasm?url';
import { defaultOptions } from '@jsquash/webp/meta.js';

let encoder: Promise<WebPModule> | undefined;

export async function encodeCreatorPreview(image: ImageData): Promise<Uint8Array<ArrayBuffer>> {
  const module = await (encoder ??= createEncoder({ noInitialRun: true, locateFile: () => wasmUrl }).catch((error: unknown) => {
    encoder = undefined;
    throw error;
  }));
  const bytes = module.encode(new Uint8Array(image.data.buffer, image.data.byteOffset, image.data.byteLength),
    image.width, image.height, { ...defaultOptions, method: 3, quality: 65, lossless: 1, near_lossless: 100, exact: 1 });
  if (!bytes || String.fromCharCode(...bytes.subarray(12, 16)) !== 'VP8L') throw new Error('Could not encode lossless WebP.');
  return Uint8Array.from(bytes);
}
