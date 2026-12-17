import type { Page } from '@playwright/test';
import { readGrantedCommands } from './capabilities';
import { CommandFailure, MockBackend } from './mock-backend';
import type { BackendSettings } from './mock-backend';
import { createSeedData } from './seed-data';

export type Platform = 'windows' | 'linux';

export interface TauriMockOptions {
  /** Decides the custom-scheme URL shape, as the webview does. */
  platform: Platform;
  settings?: Partial<BackendSettings>;
}

/** One IPC call the page made, in order. */
export interface RecordedCall {
  command: string;
  args: unknown;
}

const BINDING_NAME = '__AUTUMN_E2E_INVOKE__';
const EMIT_NAME = '__AUTUMN_E2E_EMIT__';
const MAIN_WINDOW_LABEL = 'main';
const EVENT_PLUGIN = 'plugin:event|';
const WINDOW_PLUGIN = 'plugin:window|';
const WEBVIEW_PLUGIN = 'plugin:webview|';

/** Structured results: a thrown value would cross the binding as an `Error`. */
type InvokeOutcome =
  { isOk: true; value: unknown } | { isOk: false; error: unknown };

interface BridgeConfig {
  bindingName: string;
  emitName: string;
  windowLabel: string;
  platform: Platform;
}

/**
 * Runs in the page before the app: the `window.__TAURI_INTERNALS__` surface
 * that `@tauri-apps/api` 2.x reads, forwarding every command to the test
 * process. Serialized by Playwright, so it cannot use anything outside it.
 */
function installBridge(config: BridgeConfig): void {
  type Callback = (payload: unknown) => void;
  interface Listener {
    eventId: number;
    handler: number;
  }
  type Invoke = (command: string, args: unknown) => Promise<InvokeOutcome>;

  const callbacks = new Map<number, Callback>();
  const listeners = new Map<string, Listener[]>();
  let nextCallbackId = 1;

  function transformCallback(callback?: Callback, once = false): number {
    const id = nextCallbackId++;
    callbacks.set(id, payload => {
      if (once) {
        callbacks.delete(id);
      }
      callback?.(payload);
    });
    return id;
  }

  function emit(event: string, payload: unknown): void {
    for (const { eventId, handler } of [...(listeners.get(event) ?? [])]) {
      callbacks.get(handler)?.({ event, id: eventId, payload });
    }
  }

  function unregisterListener(event: string, eventId: number): void {
    const current = listeners.get(event) ?? [];
    const removed = current.find(listener => listener.eventId === eventId);
    if (removed) {
      callbacks.delete(removed.handler);
    }
    listeners.set(
      event,
      current.filter(listener => listener !== removed)
    );
  }

  async function invoke(
    command: string,
    args: Record<string, unknown> = {}
  ): Promise<unknown> {
    const send = Reflect.get(window, config.bindingName) as Invoke;
    const outcome = await send(command, args);
    if (!outcome.isOk) {
      // Tauri rejects with the serialized error, not with an `Error`.
      throw outcome.error;
    }
    if (command === 'plugin:event|listen') {
      const event = String(args.event);
      const listener = {
        eventId: Number(outcome.value),
        handler: Number(args.handler)
      };
      listeners.set(event, [...(listeners.get(event) ?? []), listener]);
    }
    if (command === 'plugin:window|close') {
      // Like Tauri: closing asks the page first; its listener destroys the
      // window once the pending edits are saved.
      emit('tauri://close-requested', null);
    }
    return outcome.value;
  }

  Object.assign(window, {
    __TAURI_INTERNALS__: {
      invoke,
      transformCallback,
      unregisterCallback: (id: number) => callbacks.delete(id),
      convertFileSrc: (path: string, protocol = 'asset') =>
        config.platform === 'windows'
          ? `http://${protocol}.localhost/${encodeURIComponent(path)}`
          : `${protocol}://localhost/${encodeURIComponent(path)}`,
      metadata: {
        currentWindow: { label: config.windowLabel },
        currentWebview: {
          windowLabel: config.windowLabel,
          label: config.windowLabel
        }
      }
    },
    __TAURI_EVENT_PLUGIN_INTERNALS__: { unregisterListener },
    [config.emitName]: emit
  });
}

/** The native window of the mock: its state and the calls that change it. */
class MockWindow {
  private isMaximized = false;
  private isFullscreen = false;
  zoomLevel = 1;

  run(command: string, args: unknown): unknown {
    switch (command) {
      case 'is_maximized':
        return this.isMaximized;
      case 'is_fullscreen':
        return this.isFullscreen;
      case 'toggle_maximize':
      case 'internal_toggle_maximize':
        this.isMaximized = !this.isMaximized;
        return null;
      case 'set_fullscreen':
        this.isFullscreen =
          typeof args === 'object' &&
          args !== null &&
          'value' in args &&
          args.value === true;
        return null;
      case 'minimize':
      case 'close':
      case 'destroy':
      case 'start_dragging':
        return null;
      default:
        throw new Error(`The E2E mock has no window command ${command}`);
    }
  }

  runWebview(command: string, args: unknown): unknown {
    switch (command) {
      case 'set_webview_zoom':
        if (
          typeof args === 'object' &&
          args !== null &&
          'value' in args &&
          typeof args.value === 'number'
        ) {
          this.zoomLevel = args.value;
        }
        return null;
      default:
        throw new Error(`The E2E mock has no webview command ${command}`);
    }
  }
}

/** Test-side handle: what the page called and what is stored. */
export class TauriMock {
  readonly backend: MockBackend;
  readonly calls: RecordedCall[] = [];
  /**
   * Calls the mock or the ACL refused. The UI swallows many failed commands,
   * so the `app` fixture asserts that this stays empty.
   */
  readonly refusedCalls: string[] = [];

  private readonly page: Page;
  private readonly mockWindow = new MockWindow();
  private readonly grantedCommands = readGrantedCommands();
  private nextEventId = 1;

  constructor(page: Page, options: TauriMockOptions) {
    this.page = page;
    this.backend = new MockBackend(createSeedData(), options.settings);
  }

  /** Webview plugin calls so far, without the prefix (`set_webview_zoom`). */
  webviewCalls(): RecordedCall[] {
    return this.calls
      .filter(call => call.command.startsWith(WEBVIEW_PLUGIN))
      .map(call => ({
        command: call.command.slice(WEBVIEW_PLUGIN.length),
        args: call.args
      }));
  }

  /** Last scale factor set via `set_webview_zoom` (starts at `1`). */
  webviewZoom(): number {
    return this.mockWindow.zoomLevel;
  }

  /** Window plugin calls so far, without the prefix (`minimize`, `close`). */
  windowCalls(): RecordedCall[] {
    return this.calls
      .filter(call => call.command.startsWith(WINDOW_PLUGIN))
      .map(call => ({
        command: call.command.slice(WINDOW_PLUGIN.length),
        args: call.args
      }));
  }

  /** Sends a Tauri event to the page, as the Rust core or the OS would. */
  async emit(event: string, payload: unknown = null): Promise<void> {
    await this.page.evaluate(
      ([emitName, name, data]) => {
        const emit = Reflect.get(window, String(emitName)) as (
          event: string,
          payload: unknown
        ) => void;
        emit(String(name), data);
      },
      [EMIT_NAME, event, payload]
    );
  }

  handle(command: string, args: unknown): InvokeOutcome {
    this.calls.push({ command, args });
    try {
      if (!this.grantedCommands.has(command)) {
        throw new Error(`${command} not allowed by ACL`);
      }
      return { isOk: true, value: this.run(command, args) ?? null };
    } catch (error: unknown) {
      if (error instanceof CommandFailure) {
        return { isOk: false, error: error.dto };
      }
      const message = error instanceof Error ? error.message : String(error);
      this.refusedCalls.push(`${command}: ${message}`);
      return { isOk: false, error: message };
    }
  }

  private run(command: string, args: unknown): unknown {
    if (command.startsWith(WINDOW_PLUGIN)) {
      return this.mockWindow.run(command.slice(WINDOW_PLUGIN.length), args);
    }
    if (command.startsWith(WEBVIEW_PLUGIN)) {
      return this.mockWindow.runWebview(
        command.slice(WEBVIEW_PLUGIN.length),
        args
      );
    }
    if (command.startsWith(EVENT_PLUGIN)) {
      // `listen` resolves to the event id; `unlisten` to nothing.
      return command === `${EVENT_PLUGIN}listen` ? this.nextEventId++ : null;
    }
    return this.backend.run(command, args);
  }
}

/** Call before `page.goto`: every later navigation gets the same backend. */
export async function installTauriMock(
  page: Page,
  options: TauriMockOptions
): Promise<TauriMock> {
  const mock = new TauriMock(page, options);
  await page.exposeBinding(
    BINDING_NAME,
    (_source, command: string, args: unknown) => mock.handle(command, args)
  );
  await page.addInitScript(installBridge, {
    bindingName: BINDING_NAME,
    emitName: EMIT_NAME,
    windowLabel: MAIN_WINDOW_LABEL,
    platform: options.platform
  });
  return mock;
}
