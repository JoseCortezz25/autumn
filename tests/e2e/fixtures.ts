import { test as base, expect } from '@playwright/test';
import type { Locator, Page } from '@playwright/test';
import { noteMessages } from '@/features/notes/messages';
import type { BackendSettings } from './mock-backend';
import { installTauriMock } from './tauri-mock';
import type { Platform, TauriMock } from './tauri-mock';

export { expect };

export interface PlatformOptions {
  /** Set by each project in `playwright.config.ts`. */
  platform: Platform;
  /** Persisted preferences at startup; override with `test.use`. */
  settings: Partial<BackendSettings>;
}

interface AppFixtures {
  /** The app, loaded on Home with the seed notes listed. */
  app: AppPage;
}

/** Windows of the app: the initial size and the smallest the OS allows. */
export const WINDOW_SIZES = [
  { width: 1180, height: 760 },
  { width: 620, height: 480 }
] as const;

/** The running app and the flows several specs share. */
export class AppPage {
  readonly page: Page;
  readonly tauri: TauriMock;

  constructor(page: Page, tauri: TauriMock) {
    this.page = page;
    this.tauri = tauri;
  }

  get shell(): Locator {
    return this.page.locator('.app-shell');
  }

  get titleBar(): Locator {
    return this.page.locator('.title-bar');
  }

  get sidebar(): Locator {
    return this.page.locator('.app-shell__sidebar');
  }

  get toolbar(): Locator {
    return this.page.locator('.workspace__toolbar');
  }

  get titleInput(): Locator {
    return this.page.getByRole('textbox', {
      name: noteMessages.workspace.titleLabel
    });
  }

  /** The note body: the block editor in Live, CodeMirror in Raw. */
  get editor(): Locator {
    return this.page.locator('.workspace__body [contenteditable="true"]');
  }

  /** A note's row in the tree (not its copies in Pinned or Recent). */
  noteRow(title: string): Locator {
    return this.sidebar
      .locator('.sidebar__section:not(.sidebar__section--shortcuts)')
      .locator('.note-item__main')
      .filter({ hasText: title });
  }

  async load(): Promise<void> {
    await this.page.goto('/');
    await this.waitUntilReady();
  }

  async reload(): Promise<void> {
    await this.page.reload();
    await this.waitUntilReady();
  }

  async openNote(title: string): Promise<void> {
    await this.noteRow(title).click();
    await expect(this.titleInput).toHaveValue(title);
  }

  /** Double click: the note gets its own tab. */
  async openNoteInTab(title: string): Promise<void> {
    await this.noteRow(title).dblclick();
    await expect(this.titleInput).toHaveValue(title);
    await expect(
      this.titleBar.getByRole('tab', { name: title })
    ).toHaveAttribute('aria-selected', 'true');
  }

  private async waitUntilReady(): Promise<void> {
    // The sidebar can be collapsed, so only its content is awaited.
    await expect(this.sidebar.locator('.note-item__main')).not.toHaveCount(0);
  }
}

export const test = base.extend<PlatformOptions & AppFixtures>({
  platform: ['windows', { option: true }],
  settings: [{}, { option: true }],
  app: async ({ page, platform, settings }, use) => {
    const pageErrors: string[] = [];
    page.on('pageerror', error => pageErrors.push(error.message));
    const tauri = await installTauriMock(page, { platform, settings });
    const app = new AppPage(page, tauri);
    await app.load();

    await use(app);

    expect(tauri.refusedCalls, 'IPC calls the app may not make').toEqual([]);
    expect(pageErrors, 'uncaught errors in the page').toEqual([]);
  }
});
