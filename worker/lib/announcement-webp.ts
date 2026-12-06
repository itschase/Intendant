import createEncoder, { type WebPModule } from '@jsquash/webp/codec/enc/webp_enc.js';
import wasm from '@jsquash/webp/codec/enc/webp_enc.wasm?module';
import { defaultOptions } from '@jsquash/webp/meta.js';

let encoder: Promise<WebPModule> | undefined;

export async function encodeAnnouncementWebp(rows: Uint8Array, width: number, height: number, rgbaRows = false, photographic = false): Promise<Uint8Array> {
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
    for (let x = 0; x < width; x++) {
      const rgb = y * stride + 1 + x * channels;
      const rgba = (y * width + x) * 4;
      pixels[rgba] = rows[rgb];
      pixels[rgba + 1] = rows[rgb + 1];
      pixels[rgba + 2] = rows[rgb + 2];
      pixels[rgba + 3] = rgbaRows?rows[rgb+3]:255;
    }
  }
  const result = module.encode(pixels, width, height, {
    ...defaultOptions, method:0, quality:photographic?93:60, lossless:photographic?0:1,
    // Sharp YUV protects saturated edges on small cards, but approximately
    // doubles encode time at 720×320. Keep it off larger production canvases.
    use_sharp_yuv:photographic&&width*height<=115_200?1:0,
    filter_strength:photographic?25:0, alpha_quality:100, thread_level:0,
  });
  if (!result || result.length < 16 || result.length > 512 * 1024 ||
      new TextDecoder().decode(result.subarray(0, 4)) !== 'RIFF' ||
      new TextDecoder().decode(result.subarray(8, 12)) !== 'WEBP') {
    throw new Error('The WebP encoder returned an invalid image.');
  }
  // The Emscripten heap belongs to the shared encoder, not this request.
  return Uint8Array.from(result);
}
