import createEncoder, { type WebPModule } from '@jsquash/webp/codec/enc/webp_enc.js';
import wasm from '@jsquash/webp/codec/enc/webp_enc.wasm?module';
import { encodeAnnouncementWebpWithModule } from './announcement-webp-core';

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
  return encodeAnnouncementWebpWithModule(module, rows, width, height, rgbaRows);
}
