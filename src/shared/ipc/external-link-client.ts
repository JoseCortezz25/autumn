import { openUrl } from '@tauri-apps/plugin-opener';
import { toAppError } from './app-error';

const EXTERNAL_PROTOCOLS = ['http:', 'https:', 'mailto:'];

export function isExternalUrl(href: string): boolean {
  try {
    return EXTERNAL_PROTOCOLS.includes(new URL(href).protocol);
  } catch {
    return false;
  }
}

/** Opens an http(s)/mailto link in the system browser (never inside the webview). */
export async function openExternalUrl(href: string): Promise<void> {
  if (!isExternalUrl(href)) {
    return;
  }
  try {
    await openUrl(href);
  } catch (error: unknown) {
    throw toAppError(error);
  }
}
