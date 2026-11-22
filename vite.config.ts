import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import fs from 'fs';
import path from 'path';
import {defineConfig} from 'vite';

export default defineConfig(() => {
  return {
    plugins: [
      react(),
      tailwindcss(),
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
            fs.cpSync(srcAssets, distAssets, {recursive: true, force: true});
          }
          const srcWasm = path.resolve(
            __dirname,
            'node_modules/@mlightcad/libredwg-web/wasm/libredwg-web.wasm'
          );
          if (fs.existsSync(distDir) && fs.existsSync(srcWasm)) {
            const distWasmDir = path.resolve(distDir, 'wasm');
            fs.mkdirSync(distWasmDir, {recursive: true});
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
