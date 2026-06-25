import { defineConfig, loadEnv } from 'vite';
import react from '@vitejs/plugin-react';
import { resolve } from 'path';

export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, process.cwd(), '');
  const backendPort = parseInt(env['VITE_BACKEND_PORT'] ?? '5000', 10);
  const backendTarget = `http://localhost:${backendPort}`;

  return {
    plugins: [react()],

    resolve: {
      alias: {
        '@': resolve(__dirname, './src'),
        '@components': resolve(__dirname, './src/components'),
        '@pages': resolve(__dirname, './src/pages'),
        '@hooks': resolve(__dirname, './src/hooks'),
        '@services': resolve(__dirname, './src/services'),
        '@utils': resolve(__dirname, './src/utils'),
        '@styles': resolve(__dirname, './src/styles'),
        '@context': resolve(__dirname, './src/context'),
      },
    },

    server: {
      port: 5173,
      strictPort: true,
      open: false,

      proxy: {
        '/api': {
          target: backendTarget,
          changeOrigin: true,
        },

        '/socket.io': {
          target: backendTarget,
          changeOrigin: true,
          ws: true,
        },
      },
    },

    build: {
      target: 'es2020',
      sourcemap: env['VITE_SOURCEMAP'] === 'true',
      chunkSizeWarningLimit: 500,
      cssCodeSplit: true,
      assetsInlineLimit: 4096,

      rollupOptions: {
        output: {
          manualChunks(id) {
            if (
              id.includes('node_modules/react/') ||
              id.includes('node_modules/react-dom/') ||
              id.includes('node_modules/scheduler/')
            ) return 'vendor-react';

            if (
              id.includes('node_modules/react-router-dom/') ||
              id.includes('node_modules/@remix-run/')
            ) return 'vendor-router';

            if (id.includes('node_modules/firebase/auth'))
              return 'vendor-firebase-auth';
            if (id.includes('node_modules/firebase/'))
              return 'vendor-firebase-core';

            if (
              id.includes('node_modules/socket.io-client/') ||
              id.includes('node_modules/engine.io-client/')
            ) return 'vendor-socket';

            if (id.includes('node_modules/@tanstack/'))
              return 'vendor-query';

            if (id.includes('node_modules/@sentry/'))
              return 'vendor-sentry';

            if (id.includes('node_modules/@fingerprintjs/'))
              return 'vendor-fingerprint';

            if (id.includes('node_modules/posthog-js/'))
              return 'vendor-posthog';

            if (
              id.includes('/src/pages/Landing') ||
              id.includes('/src/pages/Legal')
            ) return 'pages-public';

            if (
              id.includes('/src/pages/Login') ||
              id.includes('/src/pages/Register') ||
              id.includes('/src/pages/Onboarding')
            ) return 'pages-auth';

            if (
              id.includes('/src/pages/Home') ||
              id.includes('/src/pages/Crimes') ||
              id.includes('/src/pages/Jail') ||
              id.includes('/src/pages/Hospital') ||
              id.includes('/src/pages/FederalJail') ||
              id.includes('/src/pages/Settings')
            ) return 'pages-game-core';

            if (id.includes('/src/pages/')) return 'pages-stub';
          },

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

    preview: {
      port: 4173,
      strictPort: true,
    },
  };
});
