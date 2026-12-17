import { defineConfig } from 'vite';

// Dev-only: proxies /api/* to the local backend, stripping the /api prefix,
// so frontend code can call the same /api/... paths in dev and prod (prod
// does the equivalent stripping in nginx, see CLAUDE.md).
export default defineConfig({
  server: {
    proxy: {
      '/api': {
        // Override to run a second dev stack beside the one on the VPS
        // (port 6101 there is the live backend): VITE_API_TARGET=http://localhost:6111
        target: process.env.VITE_API_TARGET || 'http://localhost:6101',
        changeOrigin: true,
        rewrite: (path) => path.replace(/^\/api/, ''),
      },
    },
  },
});
