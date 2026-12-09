import fs from 'node:fs';
import path from 'node:path';
import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import { defineConfig, type Plugin } from 'vite';

/**
 * Dev-only fixture preview plugin.
 * Serves fixture.html (mounting src/fixture-main.tsx) at "/" during `npm run dev`
 * so the production index.html and src/main.tsx remain strictly free of fixture code.
 */
function fixtureEntryPlugin(): Plugin {
  return {
    name: 'intendant-fixture-entry',
    configureServer(server) {
      server.middlewares.use(async (req, res, next) => {
        const url = req.url?.split('?')[0] ?? '/';
        const acceptsHtml = req.headers.accept?.includes('text/html') ?? false;
        if (
          req.method === 'GET' &&
          acceptsHtml &&
          !url.startsWith('/src/') &&
          !url.startsWith('/@') &&
          !url.startsWith('/node_modules/') &&
          !url.includes('.')
        ) {
          try {
            const fixtureHtmlPath = path.resolve(import.meta.dirname, 'fixture.html');
            const rawHtml = fs.readFileSync(fixtureHtmlPath, 'utf-8');
            const html = await server.transformIndexHtml(req.url ?? '/', rawHtml);
            res.statusCode = 200;
            res.setHeader('Content-Type', 'text/html');
            res.end(html);
            return;
          } catch (err) {
            next(err);
            return;
          }
        }
        next();
      });
    },
  };
}

export default defineConfig({
  worker: { format: 'es' },
  plugins: [fixtureEntryPlugin(), react(), tailwindcss()],
  resolve: {
    alias: {
      '@': path.resolve(import.meta.dirname, './src'),
    },
  },
  server: {
    host: '0.0.0.0',
    port: 3000,
    allowedHosts: true,
  },
});
