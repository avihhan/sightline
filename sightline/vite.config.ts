import fs from 'fs';
import react from '@vitejs/plugin-react';
import path from 'path';
import { defineConfig, type Plugin } from 'vite';

function sightlineAppUrl(): Plugin {
  return {
    name: 'sightline-app-url',
    configureServer(server) {
      const httpServer = server.httpServer;
      if (!httpServer) return;
      const publish = (attempt = 0) => {
        const locals = server.resolvedUrls?.local ?? [];
        const preferred =
          locals.find((entry) => {
            try {
              return new URL(entry).hostname === 'localhost';
            } catch {
              return false;
            }
          }) ?? locals[0];
        // Vite assigns resolvedUrls after listening listeners return.
        if (!preferred) {
          if (attempt < 20) setTimeout(() => publish(attempt + 1), 50);
          return;
        }
        const dataDir = process.env.SIGHTLINE_DATA ? path.resolve(process.env.SIGHTLINE_DATA) : path.resolve(__dirname, 'data');
        fs.mkdirSync(dataDir, { recursive: true });
        fs.writeFileSync(path.join(dataDir, 'app-url'), preferred.replace(/\/$/, ''));
      };
      if (httpServer.listening) publish();
      else httpServer.once('listening', () => publish());
    },
  };
}

export default defineConfig({
  plugins: [react(), sightlineAppUrl()],
  resolve: {
    alias: {
      '@shared': path.resolve(__dirname, 'shared'),
    },
  },
  server: {
    port: 5173,
    proxy: {
      '/api': {
        target: 'http://127.0.0.1:8787',
        timeout: 0,
      },
      '/screenshots': {
        target: 'http://127.0.0.1:8787',
      },
    },
  },
});
