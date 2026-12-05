import { defineConfig } from 'vite';

export default defineConfig({
  build: {
    outDir: 'dist/gateway',
    ssr: 'scripts/community-gateway-host.ts',
    target: 'node22',
    rollupOptions: { output: { entryFileNames: 'intendant-community-gateway.mjs' } },
  },
});
