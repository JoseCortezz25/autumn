import { defineConfig } from 'vite';
import type { Plugin } from 'vite';
import react from '@vitejs/plugin-react';
// @ts-expect-error type error without @types/node package
import process from 'node:process';
import { fileURLToPath, URL } from 'node:url';
const host = process.env.TAURI_DEV_HOST;

/**
 * Production only: exposes Tauri's per-load style nonce to the app. Tauri
 * replaces `__TAURI_STYLE_NONCE__` in served HTML and adds the nonce to the
 * CSP `style-src`, which lets CodeMirror inject its base styles without
 * `'unsafe-inline'`. Dev builds skip it (`devCsp` allows inline styles and
 * Vite's own style tags carry no nonce).
 */
function styleNoncePlugin(): Plugin {
  return {
    name: 'notacion-style-nonce',
    apply: 'build',
    transformIndexHtml: () => [
      {
        tag: 'meta',
        attrs: {
          name: 'notacion-style-nonce',
          content: '__TAURI_STYLE_NONCE__'
        },
        injectTo: 'head'
      }
    ]
  };
}

// https://vite.dev/config/
export default defineConfig(() => ({
  plugins: [react(), styleNoncePlugin()],

  // Mirror `tsconfig.json` `compilerOptions.paths` (`"@/*": ["./src/*"]`).
  // The production bundle resolves tsconfig paths on its own, but the dev
  // server does not; without this alias `@/shared/...` fails at dev runtime.
  // The same alias is declared in `vitest.config.ts` for the test runtime.
  resolve: {
    alias: {
      '@': fileURLToPath(new URL('./src', import.meta.url))
    }
  },

  // Vite options tailored for Tauri development and only applied in `tauri dev` or `tauri build`
  //
  // 1. prevent Vite from obscuring rust errors
  clearScreen: false,
  // 2. tauri expects a fixed port, fail if that port is not available
  server: {
    port: 1420,
    strictPort: true,
    host: host || false,
    hmr: host
      ? {
          protocol: 'ws',
          host,
          port: 1421
        }
      : undefined,
    watch: {
      // 3. tell Vite to ignore watching `src-tauri`
      ignored: ['**/src-tauri/**']
    }
  }
}));
