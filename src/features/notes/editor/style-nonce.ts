/**
 * CSP nonce for the `<style>` element CodeMirror injects. The production
 * build adds `<meta name="notacion-style-nonce" content="__TAURI_STYLE_NONCE__">`
 * (see `vite.config.ts`); Tauri replaces the token with a per-load nonce and
 * adds it to `style-src`, so the strict CSP needs no `'unsafe-inline'`.
 * In development the meta tag is absent and `devCsp` allows inline styles.
 */
const NONCE_META_NAME = 'notacion-style-nonce';
const UNREPLACED_TOKEN_PREFIX = '__TAURI_';

export function readStyleNonce(): string | null {
  if (typeof document === 'undefined') {
    return null;
  }
  const content = document
    .querySelector<HTMLMetaElement>(`meta[name="${NONCE_META_NAME}"]`)
    ?.getAttribute('content');
  if (!content || content.startsWith(UNREPLACED_TOKEN_PREFIX)) {
    return null;
  }
  return content;
}
