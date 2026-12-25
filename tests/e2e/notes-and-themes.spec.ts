import { SIDEBAR_COLLAPSED_STORAGE_KEY } from '@/app/sidebar-preference';
import { noteMessages } from '@/features/notes/messages';
import { themeMessages } from '@/features/theme/messages';
import { sharedMessages } from '@/shared/i18n/messages';
import { WINDOW_SIZES, expect, test } from './fixtures';
import type { AppPage } from './fixtures';
import { WINDOWS_ONLY } from './platforms';
import {
  expectFitsViewport,
  expectInside,
  readBackgroundAlpha,
  readContrast,
  readLayout
} from './layout';
import { MEETING_NOTE, WELCOME_NOTE, WIDE_TABLE_NOTE } from './seed-data';

const { sidebar: sidebarMessages, workspace: workspaceMessages } = noteMessages;
const NEW_TITLE = 'Cross-platform report';
/** WCAG 1.4.11: icons and control states. */
const MIN_CONTROL_CONTRAST = 3;

function themeButton(app: AppPage, current: string, next: string) {
  return app.page.getByRole('button', {
    name: themeMessages.cycle(current, next)
  });
}

test.describe('notes', () => {
  test('creates a note, edits it in Live and Raw, and keeps it after a reload', async ({
    app,
    page
  }) => {
    const rawMode = page.getByRole('button', {
      name: workspaceMessages.modeRaw('Ctrl+')
    });
    const liveMode = page.getByRole('button', {
      name: workspaceMessages.modeLive('Ctrl+')
    });
    const storedContent = () =>
      app.tauri.backend.findNoteByTitle(NEW_TITLE)?.content.trim();

    await app.sidebar
      .getByRole('button', {
        name: sidebarMessages.newNote,
        exact: true
      })
      .click();
    await expect(app.titleInput).toBeFocused();
    await page.keyboard.type(NEW_TITLE);
    await page.keyboard.press('Enter');
    await expect(app.editor).toBeFocused();
    await page.keyboard.type('Written in Live mode.');
    await expect(app.noteRow(NEW_TITLE)).toBeVisible();
    await expect.poll(storedContent).toBe('Written in Live mode.');

    await rawMode.click();
    // The single mode button now offers the way back.
    await expect(liveMode).toBeVisible();
    const source = page.locator('.cm-content');
    await expect(source).toContainText('Written in Live mode.');
    await source.click();
    await page.keyboard.press('Control+End');
    await page.keyboard.type('\n\n## Written in Raw mode');
    await expect(source).toContainText('## Written in Raw mode');

    await liveMode.click();
    await expect(rawMode).toBeVisible();
    // Live renders the Markdown instead of showing its marks.
    await expect(app.editor.getByRole('heading', { level: 2 })).toHaveText(
      'Written in Raw mode'
    );
    await expect
      .poll(storedContent)
      .toBe('Written in Live mode.\n\n## Written in Raw mode');

    await app.reload();
    await app.openNote(NEW_TITLE);
    await expect(app.editor).toContainText('Written in Live mode.');
    await expect(app.editor.getByRole('heading', { level: 2 })).toHaveText(
      'Written in Raw mode'
    );
  });

  test('filters the sidebar by title and content', async ({ app, page }) => {
    const rows = app.sidebar.locator('.note-item__title');
    const input = page.getByRole('searchbox', {
      name: sidebarMessages.searchLabel
    });
    await input.click();
    await expect(input).toBeFocused();

    // Only in the content of one note.
    await input.fill('QUARTERLY roadmap');
    await expect(rows).toHaveText([MEETING_NOTE.title]);

    await input.fill('no note says this');
    await expect(rows).toHaveCount(0);
    await expect(app.sidebar).toContainText(sidebarMessages.noResults);

    await input.fill('');
    await expect(app.noteRow(WELCOME_NOTE.title)).toBeVisible();
    await expect(app.noteRow(MEETING_NOTE.title)).toBeVisible();
  });

  test('remembers the collapsed sidebar across reloads', async ({
    app,
    page
  }) => {
    const { chrome } = sharedMessages;
    const storedValue = () =>
      page.evaluate(
        key => window.localStorage.getItem(key),
        SIDEBAR_COLLAPSED_STORAGE_KEY
      );
    const sidebarWidth = async () => {
      const { left, right } = await readLayout(app.sidebar);
      return right - left;
    };

    await page
      .getByRole('button', { name: chrome.hideSidebar('Ctrl+S') })
      .click();
    await expect.poll(storedValue).toBe('true');
    // The column closes; only its own padding can be left.
    await expect.poll(sidebarWidth).toBeLessThan(10);

    await app.reload();
    await expect(app.shell).toHaveClass(/app-shell--sidebar-collapsed/);
    await expect.poll(sidebarWidth).toBeLessThan(10);

    await page
      .getByRole('button', { name: chrome.showSidebar('Ctrl+S') })
      .click();
    await expect.poll(storedValue).toBe('false');
    await expect.poll(sidebarWidth).toBeGreaterThan(200);
  });

  for (const size of WINDOW_SIZES) {
    test(`scrolls a wide table inside its box at ${size.width}x${size.height}`, async ({
      app,
      page
    }) => {
      await page.setViewportSize(size);
      await app.openNote(WIDE_TABLE_NOTE.title);
      const table = app.editor.locator('.cm-lp-table');

      await expectInside(table, page.locator('.app-shell__main'), 'table box');
      await expectFitsViewport(app.shell, page, 'app shell');
      await expectFitsViewport(
        page.locator('.workspace__scroller'),
        page,
        'note page'
      );

      const layout = await readLayout(table);
      expect(layout.scrollWidth).toBeGreaterThan(layout.clientWidth);
      // The last column is out of sight until the table itself scrolls.
      const lastColumn = table.locator('tr').first().locator('th').last();
      expect((await readLayout(lastColumn)).left).toBeGreaterThan(layout.right);
      await table.hover();
      await page.mouse.wheel(layout.scrollWidth, 0);
      await expect
        .poll(async () => (await readLayout(lastColumn)).right)
        .toBeLessThanOrEqual(layout.right + 1);
      await expectFitsViewport(app.shell, page, 'app shell after scrolling');
    });
  }
});

test.describe('themes', () => {
  test.use({ settings: { theme: { theme: 'light' } } });

  test('switches between light and dark and keeps the choice', async ({
    app,
    page
  }) => {
    const { light, dark, system } = themeMessages;
    const root = page.locator('html');
    const title = app.titleInput;
    const textColor = () =>
      title.evaluate(element => getComputedStyle(element).color);
    await app.openNote(WELCOME_NOTE.title);
    await expect(root).toHaveAttribute('data-theme', 'light');
    const lightText = await textColor();
    expect(await readContrast(title)).toBeGreaterThanOrEqual(4.5);

    await themeButton(app, light, dark).click();
    await expect(root).toHaveAttribute('data-theme', 'dark');
    await expect.poll(textColor).not.toBe(lightText);
    await expect(root).toHaveCSS('color-scheme', 'dark');
    expect(app.tauri.backend.readSettings().theme).toEqual({ theme: 'dark' });

    await app.reload();
    await expect(root).toHaveAttribute('data-theme', 'dark');

    await themeButton(app, dark, system).click();
    await themeButton(app, system, light).click();
    await expect(root).toHaveAttribute('data-theme', 'light');
  });

  test('turns the window transparency off and on', async ({ app, page }) => {
    const root = page.locator('html');
    const settings = page.getByRole('dialog', {
      name: themeMessages.settings.title
    });
    const toggle = settings.getByRole('checkbox', {
      name: themeMessages.settings.transparencyToggle
    });
    const windowSurfaces = [
      app.titleBar,
      app.sidebar.locator('.sidebar'),
      page.locator('.app-shell__main')
    ];
    async function expectTranslucent(): Promise<void> {
      await expect(root).toHaveAttribute('data-transparency', 'on');
      await expect(settings).toHaveCSS('backdrop-filter', /blur/);
      await expect.poll(() => readBackgroundAlpha(settings)).toBeLessThan(1);
      for (const surface of [app.shell, ...windowSurfaces]) {
        await expect.poll(() => readBackgroundAlpha(surface)).toBeLessThan(1);
      }
    }

    await page
      .getByRole('button', { name: themeMessages.settings.open('Ctrl+,') })
      .click();
    await expectTranslucent();

    await toggle.uncheck();
    await expect(root).toHaveAttribute('data-transparency', 'off');
    await expect(settings).toHaveCSS('backdrop-filter', 'none');
    for (const surface of [settings, app.shell, ...windowSurfaces]) {
      await expect.poll(() => readBackgroundAlpha(surface)).toBe(1);
    }
    expect(app.tauri.backend.readSettings().transparency).toEqual({
      enabled: false,
      intensity: 'subtle'
    });

    await toggle.check();
    await expectTranslucent();

    let previous = await readBackgroundAlpha(app.shell);
    for (const level of ['balanced', 'strong'] as const) {
      await settings
        .getByRole('radio', {
          name: themeMessages.settings.transparencyIntensities[level]
        })
        .click();
      await expect
        .poll(() => readBackgroundAlpha(app.shell))
        .toBeLessThan(previous);
      previous = await readBackgroundAlpha(app.shell);
      expect(previous).toBeGreaterThan(0);
    }

    await toggle.uncheck();
    await app.reload();
    await expect(root).toHaveAttribute('data-transparency', 'off');
  });
});

// Forced colors are a Windows feature; WebKit does not implement them.
test(
  'keeps every control visible in Windows High Contrast',
  {
    tag: WINDOWS_ONLY
  },
  async ({ app, page }) => {
    await page.emulateMedia({ forcedColors: 'active' });
    await app.openNoteInTab(WELCOME_NOTE.title);
    expect(
      await page.evaluate(() => matchMedia('(forced-colors: active)').matches)
    ).toBe(true);

    const controls = page.locator(
      '.title-bar button, .app-rail button, .workspace__toolbar button, .app-shell__sidebar .note-item__main'
    );
    const visible = controls.filter({ visible: true });
    expect(await visible.count()).toBeGreaterThan(8);
    for (const control of await visible.all()) {
      const name =
        (await control.getAttribute('aria-label')) ??
        (await control.innerText());
      expect(await readContrast(control), name).toBeGreaterThanOrEqual(
        MIN_CONTROL_CONTRAST
      );
    }

    // Shadows are dropped in this mode, so focus needs a real outline.
    await page.keyboard.press('Tab');
    const focused = page.locator(':focus-visible');
    await expect(focused).not.toHaveCSS('outline-style', 'none');
  }
);
