import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import fs from 'fs';
import path from 'path';
import { defineConfig } from 'vite';
import { VitePWA } from 'vite-plugin-pwa';

export default defineConfig(() => {
  return {
    plugins: [
      react(),
      tailwindcss(),
      VitePWA({
        registerType: 'autoUpdate',
        includeAssets: [
          'icon.svg',
          'apple-touch-icon.png',
          'pwa-192x192.png',
          'pwa-512x512.png',
          'pwa-maskable-512x512.png',
          'sw-share-target.js',
        ],
        manifest: {
          id: '/',
          name: 'ScaleMeter — Blueprint & HVAC Studio',
          short_name: 'ScaleMeter',
          description:
            'Precision PDF, DWG/DXF, and image blueprint measurement studio with scale calibration, HVAC ductwork takeoff, and offline field export.',
          theme_color: '#0B0F14',
          background_color: '#0B0F14',
          display: 'standalone',
          orientation: 'any',
          start_url: '/',
          scope: '/',
          categories: ['productivity', 'utilities'],
          icons: [
            {
              src: '/pwa-192x192.png',
              sizes: '192x192',
              type: 'image/png',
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
            {
              src: '/icon.svg',
              sizes: 'any',
              type: 'image/svg+xml',
              purpose: 'any',
            },
          ],
          file_handlers: [
            {
              action: '/',
              accept: {
                'application/pdf': ['.pdf'],
                'application/acad': ['.dwg'],
                'application/dxf': ['.dxf'],
                'image/png': ['.png'],
                'image/jpeg': ['.jpg', '.jpeg'],
                'image/webp': ['.webp'],
              },
            },
          ],
          share_target: {
            action: '/?share-target=1',
            method: 'POST',
            enctype: 'multipart/form-data',
            params: {
              title: 'title',
              text: 'text',
              url: 'url',
              files: [
                {
                  name: 'blueprint',
                  accept: [
                    '.pdf',
                    '.dwg',
                    '.dxf',
                    'application/pdf',
                    'application/acad',
                    'application/x-acad',
                    'application/dwg',
                    'application/dxf',
                    'application/octet-stream',
                    'image/*',
                  ],
                },
              ],
            },
          },
          shortcuts: [
            {
              name: 'Open Sample Plan',
              short_name: 'Sample Plan',
              description: 'Launch interactive mechanical & architectural sample plan',
              url: '/?shortcut=sample',
              icons: [{ src: '/pwa-192x192.png', sizes: '192x192', type: 'image/png' }],
            },
            {
              name: 'Projects Library',
              short_name: 'Projects',
              description: 'Browse saved PDF, DWG, and field blueprints',
              url: '/',
              icons: [{ src: '/pwa-192x192.png', sizes: '192x192', type: 'image/png' }],
            },
          ],
        },
        workbox: {
          importScripts: ['/sw-share-target.js'],
          globPatterns: ['**/*.{js,css,html,ico,png,svg,wasm,woff2}'],
          maximumFileSizeToCacheInBytes: 12 * 1024 * 1024,
          cleanupOutdatedCaches: true,
          clientsClaim: true,
          skipWaiting: true,
          navigateFallback: '/index.html',
          navigateFallbackDenylist: [/^\/api\//],
          runtimeCaching: [
            {
              urlPattern: /^https:\/\/fonts\.(googleapis|gstatic)\.com\/.*/i,
              handler: 'StaleWhileRevalidate',
              options: {
                cacheName: 'google-fonts',
                expiration: {
                  maxEntries: 16,
                  maxAgeSeconds: 60 * 60 * 24 * 365,
                },
                cacheableResponse: { statuses: [0, 200] },
              },
            },
          ],
        },
        devOptions: {
          enabled: true,
          type: 'classic',
          navigateFallback: 'index.html',
        },
      }),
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
          const distDir = path.resolve(__dirname, 'dist');
          const srcAssets = path.resolve(__dirname, 'src/assets');
          const distAssets = path.resolve(distDir, 'src/assets');
          if (fs.existsSync(distDir) && fs.existsSync(srcAssets)) {
            fs.cpSync(srcAssets, distAssets, { recursive: true, force: true });
          }
          const srcWasm = path.resolve(
            __dirname,
            'node_modules/@mlightcad/libredwg-web/wasm/libredwg-web.wasm'
          );
          if (fs.existsSync(distDir) && fs.existsSync(srcWasm)) {
            const distWasmDir = path.resolve(distDir, 'wasm');
            fs.mkdirSync(distWasmDir, { recursive: true });
            fs.copyFileSync(srcWasm, path.resolve(distWasmDir, 'libredwg-web.wasm'));
          }
        },
      },
      {
        name: 'serve-libredwg-wasm-dev',
        apply: 'serve',
        configureServer(server) {
          const wasmPath = path.resolve(
            __dirname,
            'node_modules/@mlightcad/libredwg-web/wasm/libredwg-web.wasm'
          );
          server.middlewares.use('/wasm/libredwg-web.wasm', (_req, res, next) => {
            if (!fs.existsSync(wasmPath)) {
              next();
              return;
            }
            res.setHeader('Content-Type', 'application/wasm');
            res.setHeader('Cache-Control', 'public, max-age=3600');
            fs.createReadStream(wasmPath).pipe(res);
          });
        },
      },
    ],
    resolve: {
      alias: {
        '@': path.resolve(__dirname, '.'),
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
