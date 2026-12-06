import path from 'node:path';
import { readFileSync } from 'node:fs';
import { defineConfig } from 'vitest/config';

export default defineConfig({
  // Vite's Node runner does not have workerd's CompiledWasm loader.
  plugins: [{
    name: 'vitest-compiled-webp',
    enforce: 'pre',
    resolveId(specifier) {
      if (specifier === '@jsquash/webp/codec/enc/webp_enc.wasm?module') return '\0intendant-test-webp';
      if (specifier === '@jsquash/webp/codec/dec/webp_dec.wasm?module') return '\0intendant-test-webp-dec';
    },
    load(id) {
      const file=id==='\0intendant-test-webp'?'enc/webp_enc.wasm':id==='\0intendant-test-webp-dec'?'dec/webp_dec.wasm':null;
      if(!file)return;
      const bytes = readFileSync(path.resolve(import.meta.dirname, 'node_modules/@jsquash/webp/codec',file));
      return 'export default new WebAssembly.Module(Uint8Array.from(atob(' + JSON.stringify(bytes.toString('base64')) + '), x => x.charCodeAt(0)));';
    },
  }],
  resolve: {
    alias: {
      '@': path.resolve(import.meta.dirname, './src'),
    },
  },
  test: {
    environment: 'node',
    setupFiles: ['tests/setup-browser-test.ts'],
    include: ['tests/**/*.test.{ts,tsx}'],
    testTimeout: 20000,
  },
});
