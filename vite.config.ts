import { defineConfig } from 'vitest/config';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';

/**
 * Strips Vite's duplicated hashed copy of `ort-wasm-simd-threaded-*.wasm` from `dist/assets/`
 * because `aciWorker.ts` explicitly loads the unhashed copy from `public/ort/` (`wasmPaths = '/ort/'`).
 */
function dedupeOrtWasmPlugin() {
  return {
    name: 'dedupe-ort-wasm',
    apply: 'build' as const,
    generateBundle(_options: unknown, bundle: Record<string, { type: string; fileName: string }>) {
      for (const [key, item] of Object.entries(bundle)) {
        if (item.type === 'asset' && /ort-wasm-simd-threaded-.*\.wasm$/i.test(item.fileName)) {
          delete bundle[key];
        }
      }
    },
  };
}

export default defineConfig({
  plugins: [react(), tailwindcss(), dedupeOrtWasmPlugin()],
  optimizeDeps: {
    exclude: ['onnxruntime-web', 'onnxruntime-web/wasm'],
  },
  server: {
    port: 5173,
    proxy: {
      '/api/chesscom': {
        target: 'https://api.chess.com',
        changeOrigin: true,
        rewrite: (path) => path.replace(/^\/api\/chesscom/, ''),
        headers: {
          'User-Agent': 'PawnLens/1.0 (local post-game chess review app)',
          Accept: 'application/json, text/plain',
        },
      },
    },
  },
  test: {
    environment: 'node',
    globals: true,
    include: ['src/**/*.test.ts'],
  },
});
