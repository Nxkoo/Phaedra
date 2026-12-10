import { defineConfig, type Plugin } from 'vite';
import tailwindcss from '@tailwindcss/vite';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

/** Vendors the Scalar API reference into dist/dashboard/docs so /docs works offline, without a CDN. */
function apiReference(): Plugin {
  // A prebuilt browser bundle, not an importable module: copy it verbatim.
  const bundle = fileURLToPath(
    new URL('./node_modules/@scalar/api-reference/dist/browser/standalone.js', import.meta.url),
  );
  return {
    name: 'phaedra-api-reference',
    apply: 'build',
    generateBundle() {
      this.emitFile({ type: 'asset', fileName: 'docs/scalar.js', source: readFileSync(bundle) });
    },
  };
}

const gateway = { target: 'http://127.0.0.1:8787', changeOrigin: true };

export default defineConfig({
  plugins: [tailwindcss(), apiReference()],
  root: 'ui',
  base: '/',
  build: { outDir: '../dist/dashboard', emptyOutDir: true },
  server: {
    host: '127.0.0.1',
    port: 5173,
    strictPort: true,
    proxy: {
      '/gateway': gateway,
      '/v1': gateway,
      '/health': gateway,
      '/docs': gateway,
      '/openapi.json': gateway,
    },
  },
});
