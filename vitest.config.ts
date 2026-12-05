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
    },
    load(id) {
      if (id !== '\0intendant-test-webp') return;
      const bytes = readFileSync(path.resolve(import.meta.dirname, 'node_modules/@jsquash/webp/codec/enc/webp_enc.wasm'));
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
    include: ['tests/**/*.test.{ts,tsx}'],
    testTimeout: 20000,
  },
});
