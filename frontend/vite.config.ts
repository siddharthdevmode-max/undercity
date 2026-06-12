// ============================================================
// VITE CONFIG — UNDERCITY FRONTEND
// ============================================================
// Dev:   npm run dev  → localhost:5173 with API proxy
// Build: npm run build → dist/ (served by nginx on VPS)
// Preview: npm run preview → localhost:4173 (test prod build)
//
// ENV VARS (set in frontend/.env):
//   VITE_API_URL        — API base URL (prod only, omit in dev)
//   VITE_BACKEND_PORT   — backend port for dev proxy (default: 5000)
//   VITE_SOURCEMAP      — "true" to emit source maps in build
//   VITE_FIREBASE_*     — Firebase config (required, see .env.example)
// ============================================================

import { defineConfig, loadEnv } from 'vite';
import react                     from '@vitejs/plugin-react';
import { resolve }               from 'path';

export default defineConfig(({ mode }) => {
  // Load env vars for this mode (dev/production/test)
  // so we can use them inside the config itself
  const env = loadEnv(mode, process.cwd(), '');

  // Backend port for dev proxy.
  // Match this to PORT in backend/.env (default: 5000).
  // If you run nginx locally (--profile nginx-dev), set to 80.
  const backendPort = parseInt(env['VITE_BACKEND_PORT'] ?? '5000', 10);
  const backendTarget = `http://localhost:${backendPort}`;

  return {
    plugins: [react()],

    // ── Path aliases ───────────────────────────────────────
    // Keeps imports clean: import { X } from '@components/X'
    // Must mirror tsconfig.app.json paths for TypeScript to agree
    resolve: {
      alias: {
        '@':           resolve(__dirname, './src'),
        '@components': resolve(__dirname, './src/components'),
        '@pages':      resolve(__dirname, './src/pages'),
        '@hooks':      resolve(__dirname, './src/hooks'),
        '@services':   resolve(__dirname, './src/services'),
        '@utils':      resolve(__dirname, './src/utils'),
        '@styles':     resolve(__dirname, './src/styles'),
        '@context':    resolve(__dirname, './src/context'),
      },
    },

    // ── Dev server ─────────────────────────────────────────
    server: {
      port:       5173,
      strictPort: true, // Fail fast if port is taken
      open:       false,

      proxy: {
        // /api/* → backend (Node.js)
        // In dev: backend runs directly on localhost:5000
        // To test via nginx: set VITE_BACKEND_PORT=80 in .env
        '/api': {
          target:       backendTarget,
          changeOrigin: true,
          configure: (proxy) => {
            proxy.on('error', (err) => {
              // Clear error when backend is not running
              // eslint-disable-next-line no-console
              console.error(
                `[Vite Proxy] /api → ${backendTarget} failed:`,
                err.message,
                `\n  Is the backend running? cd backend && npm run dev`
              );
            });
          },
        },

        // /socket.io/* → backend WebSocket
        '/socket.io': {
          target:       backendTarget,
          changeOrigin: true,
          ws:           true,
          configure: (proxy) => {
            proxy.on('error', (err) => {
              // eslint-disable-next-line no-console
              console.error(
                `[Vite Proxy] /socket.io → ${backendTarget} failed:`,
                err.message
              );
            });
          },
        },
      },
    },

    // ── Production build ───────────────────────────────────
    build: {
      target:                'es2020',
      sourcemap:             env['VITE_SOURCEMAP'] === 'true',
      chunkSizeWarningLimit: 500,
      cssCodeSplit:          true,
      assetsInlineLimit:     4096, // Inline assets < 4KB as base64

      rollupOptions: {
        output: {
          // ── Manual chunk splitting strategy ─────────────
          // Goal: fast initial load by splitting vendor code
          // from app code. Browser caches vendor chunks between
          // deploys (content hash only changes when deps change).
          manualChunks(id) {
            // Core React runtime — smallest, loads first
            if (
              id.includes('node_modules/react/') ||
              id.includes('node_modules/react-dom/') ||
              id.includes('node_modules/scheduler/')
            ) return 'vendor-react';

            // Router — needed on every page
            if (
              id.includes('node_modules/react-router-dom/') ||
              id.includes('node_modules/@remix-run/')
            ) return 'vendor-router';

            // Firebase — split by sub-package (auth is large)
            if (id.includes('node_modules/firebase/auth'))
              return 'vendor-firebase-auth';
            if (id.includes('node_modules/firebase/'))
              return 'vendor-firebase-core';

            // Socket.IO client
            if (
              id.includes('node_modules/socket.io-client/') ||
              id.includes('node_modules/engine.io-client/')
            ) return 'vendor-socket';

            // TanStack Query
            if (id.includes('node_modules/@tanstack/'))
              return 'vendor-query';

            // Sentry — large, always split out
            if (id.includes('node_modules/@sentry/'))
              return 'vendor-sentry';

            // Fingerprint
            if (id.includes('node_modules/@fingerprintjs/'))
              return 'vendor-fingerprint';

            // PostHog analytics
            if (id.includes('node_modules/posthog-js/'))
              return 'vendor-posthog';

            // ── Page chunks ───────────────────────────────
            // Public pages: no auth, load fast for SEO/LCP
            if (
              id.includes('/src/pages/Landing') ||
              id.includes('/src/pages/Legal')
            ) return 'pages-public';

            // Auth pages: separate so Login loads independently
            if (
              id.includes('/src/pages/Login')     ||
              id.includes('/src/pages/Register')  ||
              id.includes('/src/pages/Onboarding')
            ) return 'pages-auth';

            // Core game: what players see most often
            if (
              id.includes('/src/pages/Home')        ||
              id.includes('/src/pages/Crimes')      ||
              id.includes('/src/pages/Jail')        ||
              id.includes('/src/pages/Hospital')    ||
              id.includes('/src/pages/FederalJail') ||
              id.includes('/src/pages/Settings')
            ) return 'pages-game-core';

            // All other pages — grouped (small stubs)
            // NOTE: match /src/pages/ not just /pages/ to avoid
            // catching unrelated paths
            if (id.includes('/src/pages/')) return 'pages-stub';
          },

          // Hashed filenames for cache-busting
          chunkFileNames: 'assets/[name]-[hash].js',
          entryFileNames: 'assets/[name]-[hash].js',

          assetFileNames: (assetInfo) => {
            const name = assetInfo.name ?? '';
            if (/\.(png|jpe?g|svg|gif|webp|avif|ico)$/i.test(name)) {
              return 'assets/img/[name]-[hash].[ext]';
            }
            if (/\.(woff2?|ttf|eot)$/i.test(name)) {
              return 'assets/fonts/[name]-[hash].[ext]';
            }
            return 'assets/[name]-[hash].[ext]';
          },
        },
      },
    },

    // ── Preview server (npm run preview) ──────────────────
    // Tests the production build locally before deploying.
    // Uses same port convention as dev for proxy compatibility.
    preview: {
      port:       4173,
      strictPort: true,
    },
  };
});
