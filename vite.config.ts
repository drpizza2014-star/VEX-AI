import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import fs from 'fs';
import path from 'path';
import {defineConfig, loadEnv} from 'vite';
import {VitePWA} from 'vite-plugin-pwa';
import {APP_VERSION, APP_VERSION_CODE} from './src/config/appVersion.ts';
import {resolveProductionAppUrl} from './src/config/appUrlConfig.ts';

export default defineConfig(({mode}) => {
  const env = loadEnv(mode, process.cwd(), '');
  const productionAppUrl = resolveProductionAppUrl([
    process.env.VITE_APP_URL,
    env.VITE_APP_URL,
    process.env.VITE_PUBLIC_APP_URL,
    env.VITE_PUBLIC_APP_URL,
    process.env.RENDER_EXTERNAL_URL,
    env.RENDER_EXTERNAL_URL,
    process.env.APP_URL,
    env.APP_URL,
  ]);

  return {
    base: './',
    plugins: [
      react(),
      tailwindcss(),
      VitePWA({
        registerType: 'autoUpdate',
        useCredentials: true,
        includeAssets: [
          'icon.svg',
          'apple-touch-icon.png',
          'pwa-192x192.png',
          'pwa-512x512.png',
          'pwa-maskable-512x512.png',
        ],
        manifest: {
          id: '/',
          name: 'VEX AI',
          short_name: 'VEX AI',
          description: 'Minimal, futuristic mobile AI assistant.',
          theme_color: '#09090B',
          background_color: '#09090B',
          display: 'standalone',
          orientation: 'any',
          start_url: `${productionAppUrl}/`,
          scope: '/',
          icons: [
            {
              src: '/pwa-192x192.png',
              sizes: '192x192',
              type: 'image/png',
              purpose: 'any',
            },
            {
              src: '/pwa-512x512.png',
              sizes: '512x512',
              type: 'image/png',
              purpose: 'any',
            },
            {
              src: '/pwa-maskable-512x512.png',
              sizes: '512x512',
              type: 'image/png',
              purpose: 'maskable',
            },
          ],
        },
        workbox: {
          cleanupOutdatedCaches: true,
          skipWaiting: true,
          clientsClaim: true,
          globPatterns: ['**/*.{js,css,html,ico,png,svg,woff,woff2}'],
          navigateFallbackDenylist: [
            /^\/api\//,
            /^\/downloads\//,
            /^\/\.well-known\//,
            /^\/health$/,
            /^\/__\//,
          ],
          runtimeCaching: [
            {
              urlPattern: /^https:\/\/fonts\.googleapis\.com\/.*/i,
              handler: 'CacheFirst',
              options: {
                cacheName: 'google-fonts-cache',
                expiration: {
                  maxEntries: 10,
                  maxAgeSeconds: 60 * 60 * 24 * 365,
                },
                cacheableResponse: {
                  statuses: [0, 200],
                },
              },
            },
            {
              urlPattern: /^https:\/\/fonts\.gstatic\.com\/.*/i,
              handler: 'CacheFirst',
              options: {
                cacheName: 'gstatic-fonts-cache',
                expiration: {
                  maxEntries: 10,
                  maxAgeSeconds: 60 * 60 * 24 * 365,
                },
                cacheableResponse: {
                  statuses: [0, 200],
                },
              },
            },
          ],
        },
        devOptions: {
          enabled: false,
          type: 'classic',
        },
      }),
      // Inject single-source production URL into index.html and keep capacitor.config.json allowNavigation synced
      {
        name: 'sync-production-app-url',
        transformIndexHtml(html: string): string {
          return html
            .replace(/__CRUST_PRODUCTION_APP_URL__/g, productionAppUrl)
            .replace(/__CRUST_APP_VERSION__/g, APP_VERSION)
            .replace(/__CRUST_APP_VERSION_CODE__/g, String(APP_VERSION_CODE));
        },
        buildStart(): void {
          try {
            const capPath = path.resolve(import.meta.dirname, 'capacitor.config.json');
            if (!fs.existsSync(capPath)) return;
            const capRaw = fs.readFileSync(capPath, 'utf8');
            const capJson = JSON.parse(capRaw) as {
              server?: { allowNavigation?: string[] };
              [key: string]: unknown;
            };
            const targetHost = new URL(productionAppUrl).hostname;
            const currentNav = capJson.server?.allowNavigation ?? [];
            if (currentNav.length !== 1 || currentNav[0] !== targetHost) {
              const nextCap = {
                ...capJson,
                server: {
                  ...(capJson.server ?? {}),
                  allowNavigation: [targetHost],
                },
              };
              fs.writeFileSync(capPath, `${JSON.stringify(nextCap, null, 2)}\n`, 'utf8');
            }
          } catch {
            // Non-fatal if capacitor.config.json is absent or read-only
          }
        },
      },
      // Copies src/assets into dist/ so root-relative URLs like
      // "/src/assets/images/..." (e.g. generate_image output) still resolve
      // in production builds. Do not remove.
      {
        name: 'copy-unbundled-src-assets',
        apply: 'build',
        closeBundle(error?: Error): void {
          if (error) {
            return;
          }
          const distDir = path.resolve(import.meta.dirname, 'dist');
          const srcAssets = path.resolve(import.meta.dirname, 'src/assets');
          const distAssets = path.resolve(distDir, 'src/assets');
          if (fs.existsSync(distDir) && fs.existsSync(srcAssets)) {
            fs.cpSync(srcAssets, distAssets, {recursive: true, force: true});
          }
        },
      },
    ],
    resolve: {
      alias: {
        '@': path.resolve(import.meta.dirname, '.'),
      },
    },
    server: {
      // HMR is disabled in AI Studio via DISABLE_HMR env var.
      // Do not modify—file watching is disabled to prevent flickering during agent edits.
      hmr: process.env.DISABLE_HMR !== 'true',
      // Disable file watching when DISABLE_HMR is true to save CPU during agent edits.
      watch: process.env.DISABLE_HMR === 'true' ? null : {},
    },
  };
});
