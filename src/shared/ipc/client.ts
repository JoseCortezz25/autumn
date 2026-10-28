import { convertFileSrc, invoke } from '@tauri-apps/api/core';
import type { InvokeArgs, InvokeOptions } from '@tauri-apps/api/core';
import { listen } from '@tauri-apps/api/event';
import type { UnlistenFn } from '@tauri-apps/api/event';
import { toAppError } from './app-error';

export type { UnlistenFn };

/** Typed command call. Rejections are always normalized into `AppError`. */
export async function ipcInvoke<T>(
  command: string,
  args?: InvokeArgs,
  options?: InvokeOptions
): Promise<T> {
  try {
    return await invoke<T>(command, args, options);
  } catch (error: unknown) {
    throw toAppError(error);
  }
}

/** Subscribes to a Tauri event; the caller owns the returned `unlisten`. */
export function ipcListen<TPayload>(
  event: string,
  handler: (payload: TPayload) => void
): Promise<UnlistenFn> {
  return listen<TPayload>(event, message => handler(message.payload));
}

/** Webview-loadable URL for a custom URI scheme resource (platform aware). */
export function toCustomSchemeUrl(scheme: string, path: string): string {
  return convertFileSrc(path, scheme);
}
