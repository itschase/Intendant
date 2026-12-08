import createEncoder, { type WebPModule } from '@jsquash/webp/codec/enc/webp_enc.js';
import wasm from '@jsquash/webp/codec/enc/webp_enc.wasm?module';
import { defaultOptions } from '@jsquash/webp/meta.js';

let encoder: Promise<WebPModule> | undefined;

export async function encodeAnnouncementWebp(rows: Uint8Array, width: number, height: number, rgbaRows = false): Promise<Uint8Array> {
  // Import a compiled module instead of compiling downloaded bytes at request time.
  const module = await (encoder ??= createEncoder({
    noInitialRun: true,
    instantiateWasm(imports: WebAssembly.Imports, finish: (instance: WebAssembly.Instance) => void) {
      const instance = new WebAssembly.Instance(wasm, imports);
      finish(instance);
      return instance.exports;
    },
  }).catch((error: unknown) => {
    encoder = undefined;
    throw error;
  }));
  const pixels = new Uint8Array(width * height * 4);
  const channels=rgbaRows?4:3;
  const stride = width * channels + 1;
  for (let y = 0; y < height; y++) {
    if (rgbaRows) {
      const row = y * stride + 1;
      pixels.set(rows.subarray(row, row + width * 4), y * width * 4);
      continue;
    }
    for (let x = 0; x < width; x++) {
      const rgb = y * stride + 1 + x * channels;
      const rgba = (y * width + x) * 4;
      pixels[rgba] = rows[rgb];
      pixels[rgba + 1] = rows[rgb + 1];
      pixels[rgba + 2] = rows[rgb + 2];
      pixels[rgba + 3] = 255;
    }
  }
  // Lossless compression effort only affects time/size. Exact preserves every
  // RGBA channel, including antialiased edges and fully transparent corners.
  const result=module.encode(pixels,width,height,{
    ...defaultOptions, method:0, quality:20, lossless:1, near_lossless:100, exact:1,
  });
  const limit=3*1024*1024; // Bound the encoded attachment size, independent of the raster size.
  if (!result || result.length < 16 || result.length > limit ||
      new TextDecoder().decode(result.subarray(0, 4)) !== 'RIFF' ||
      new TextDecoder().decode(result.subarray(8, 12)) !== 'WEBP' ||
      new TextDecoder().decode(result.subarray(12, 16)) !== 'VP8L') {
    throw new Error('The WebP encoder returned an invalid image.');
  }
  // The Emscripten heap belongs to the shared encoder, not this request.
  return Uint8Array.from(result);
}
