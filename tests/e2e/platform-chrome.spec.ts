import { sharedMessages } from '@/shared/i18n/messages';
import { tabMessages } from '@/features/tabs/messages';
import { themeMessages } from '@/features/theme/messages';
import { WINDOW_SIZES, expect, test } from './fixtures';
import { LINUX_ONLY, WINDOWS_ONLY } from './platforms';
import type { AppPage } from './fixtures';
import { expectFitsViewport, expectInside, readLayout } from './layout';
import { MEETING_NOTE, WELCOME_NOTE, WIDE_TABLE_NOTE } from './seed-data';

const { chrome } = sharedMessages;
const MAIN_WINDOW = { label: 'main' };
const MAC_KEY_SYMBOLS = /[⌘⌥⇧⌃]/;
const LINUX_WINDOW_CONTROLS = [
  chrome.minimizeWindow,
  chrome.maximizeWindow,
  chrome.closeWindow
];
const LINUX_TAB_CONTROLS = [
  chrome.fullscreen,
  chrome.splitHorizontal,
  chrome.splitVertical
];

function titleBarButton(app: AppPage, name: string) {
  return app.titleBar.getByRole('button', { name, exact: true });
}

async function openTwoTabs(app: AppPage): Promise<void> {
  await app.openNoteInTab(WELCOME_NOTE.title);
  await app.openNoteInTab(WIDE_TABLE_NOTE.title);
}

/** Commands from `first` on, once the window was destroyed. */
async function commandsUntilDestroyed(
  app: AppPage,
  first: string
): Promise<string[]> {
  await expect
    .poll(() => app.tauri.windowCalls().map(call => call.command))
    .toContain('destroy');
  const commands = app.tauri.calls.map(call => call.command);
  return commands.slice(commands.indexOf(first));
}

test.describe('Linux client-side decorations', { tag: LINUX_ONLY }, () => {
  test('marks the main window and drags it from the title bar', async ({
    app,
    page
  }) => {
    await expect(page.locator('html')).toHaveAttribute(
      'data-linux-main-window',
      'true'
    );
    await expect(app.titleBar).toHaveAttribute('data-tauri-drag-region', '');
  });

  test('minimizes and maximizes the native window', async ({ app }) => {
    await titleBarButton(app, chrome.minimizeWindow).click();
    await titleBarButton(app, chrome.maximizeWindow).click();

    await expect
      .poll(() => app.tauri.windowCalls())
      .toEqual([
        { command: 'minimize', args: MAIN_WINDOW },
        { command: 'toggle_maximize', args: MAIN_WINDOW }
      ]);
  });

  test('enters and leaves full screen', async ({ app }) => {
    await openTwoTabs(app);
    const fullscreen = titleBarButton(app, chrome.fullscreen);
    const changes = () =>
      app.tauri
        .windowCalls()
        .filter(call => call.command === 'set_fullscreen')
        .map(call => call.args);

    await fullscreen.click();
    await expect.poll(changes).toEqual([{ ...MAIN_WINDOW, value: true }]);

    await fullscreen.click();
    await expect.poll(changes).toEqual([
      { ...MAIN_WINDOW, value: true },
      { ...MAIN_WINDOW, value: false }
    ]);
  });

  test('splits two notes top and bottom, then side by side', async ({
    app,
    page
  }) => {
    await openTwoTabs(app);
    const horizontal = titleBarButton(app, chrome.splitHorizontal);
    const vertical = titleBarButton(app, chrome.splitVertical);
    const panes = page.locator('.app-shell__pane');

    await horizontal.click();
    await expect(panes).toHaveCount(2);
    await expect(horizontal).toHaveAttribute('aria-pressed', 'true');
    const [top, bottom] = [
      await readLayout(panes.first()),
      await readLayout(panes.last())
    ];
    expect(bottom.top).toBeGreaterThanOrEqual(top.bottom);
    expect(bottom.left).toBeCloseTo(top.left, 0);

    await vertical.click();
    await expect(vertical).toHaveAttribute('aria-pressed', 'true');
    await expect(horizontal).toHaveAttribute('aria-pressed', 'false');
    const [left, right] = [
      await readLayout(panes.first()),
      await readLayout(panes.last())
    ];
    expect(right.left).toBeGreaterThanOrEqual(left.right);
    expect(right.top).toBeCloseTo(left.top, 0);

    await vertical.click();
    await expect(panes).toHaveCount(1);
  });

  test('explains why one note cannot be split', async ({ app, page }) => {
    await app.openNoteInTab(WELCOME_NOTE.title);

    for (const name of [chrome.splitHorizontal, chrome.splitVertical]) {
      const button = titleBarButton(
        app,
        `${name}: ${tabMessages.splitUnavailable}`
      );
      await expect(button).toHaveAttribute('aria-disabled', 'true');
      // `aria-disabled` buttons still get clicks; Playwright waits otherwise.
      await button.click({ force: true });
    }
    await expect(page.locator('.app-shell__pane')).toHaveCount(1);
  });

  test('saves the open note before the close button closes the window', async ({
    app
  }) => {
    await app.openNote(WELCOME_NOTE.title);
    await app.titleInput.fill('Renamed while closing');

    await titleBarButton(app, chrome.closeWindow).click();

    const commands = await commandsUntilDestroyed(app, 'update_note');
    expect(commands).toContain('plugin:window|close');
    expect(commands.at(-1)).toBe('plugin:window|destroy');
    expect(app.tauri.backend.findNoteByTitle('Renamed while closing')?.id).toBe(
      WELCOME_NOTE.id
    );
  });
});

test.describe('Windows native decorations', { tag: WINDOWS_ONLY }, () => {
  test('renders none of the Linux window controls', async ({ app, page }) => {
    await openTwoTabs(app);

    await expect(page.locator('html')).not.toHaveAttribute(
      'data-linux-main-window'
    );
    await expect(app.titleBar).not.toHaveAttribute('data-tauri-drag-region');
    await expect(page.locator('.title-bar__window-controls')).toHaveCount(0);
    for (const name of [...LINUX_WINDOW_CONTROLS, ...LINUX_TAB_CONTROLS]) {
      await expect(titleBarButton(app, name)).toHaveCount(0);
    }
  });

  test('splits two notes with its single split button', async ({
    app,
    page
  }) => {
    await openTwoTabs(app);
    const panes = page.locator('.app-shell__pane');

    await titleBarButton(app, tabMessages.splitView).click();
    await expect(panes).toHaveCount(2);
    const left = await readLayout(panes.first());
    const right = await readLayout(panes.last());
    expect(right.left).toBeGreaterThanOrEqual(left.right);

    // The split tab has a button with the same name.
    await app.titleBar
      .locator('.title-bar__split')
      .and(titleBarButton(app, tabMessages.closeSplit))
      .click();
    await expect(panes).toHaveCount(1);
  });

  test('saves the open note before the native close button closes the window', async ({
    app
  }) => {
    await app.openNote(WELCOME_NOTE.title);
    // The title is still focused: only the close request commits it.
    await app.titleInput.fill('Renamed while closing');

    await app.tauri.emit('tauri://close-requested');

    expect(await commandsUntilDestroyed(app, 'update_note')).toContain(
      'plugin:window|destroy'
    );
    expect(app.tauri.backend.findNoteByTitle('Renamed while closing')?.id).toBe(
      WELCOME_NOTE.id
    );
  });
});

test('single clicks in the sidebar replace only the preview tab', async ({
  app
}) => {
  const tabs = app.titleBar.getByRole('tab');
  const tab = (title: string) => app.titleBar.getByRole('tab', { name: title });
  const tabTitles = app.titleBar.locator('.tab-strip__title');
  await app.openNoteInTab(WELCOME_NOTE.title);
  await expect(tabs).toHaveCount(1);

  // A click next to a kept tab opens the preview tab.
  await app.openNote(WIDE_TABLE_NOTE.title);
  await expect(tabTitles).toHaveText([
    WELCOME_NOTE.title,
    WIDE_TABLE_NOTE.title
  ]);
  await expect(tab(WIDE_TABLE_NOTE.title)).toHaveAccessibleDescription(
    `${tabMessages.previewHint} ${tabMessages.reorderHint}`
  );
  await expect(tabTitles.last()).toHaveCSS('font-style', 'italic');
  await expect(tabTitles.first()).toHaveCSS('font-style', 'normal');

  // The next click replaces that preview tab only.
  await app.openNote(MEETING_NOTE.title);
  await expect(tabTitles).toHaveText([WELCOME_NOTE.title, MEETING_NOTE.title]);

  // Once kept, both tabs survive another click.
  await tab(MEETING_NOTE.title).dblclick();
  await expect(tabTitles.last()).toHaveCSS('font-style', 'normal');
  await app.openNote(WIDE_TABLE_NOTE.title);
  await expect(tabTitles).toHaveText([
    WELCOME_NOTE.title,
    MEETING_NOTE.title,
    WIDE_TABLE_NOTE.title
  ]);
});

test('shows Ctrl shortcuts and answers to them', async ({ app, page }) => {
  const hideSidebar = titleBarButton(app, chrome.hideSidebar('Ctrl+S'));
  const showSidebar = titleBarButton(app, chrome.showSidebar('Ctrl+S'));
  await expect(hideSidebar).toHaveAttribute(
    'aria-keyshortcuts',
    /^Control\+S\b/
  );
  await page.keyboard.press('Control+s');
  await expect(showSidebar).toBeVisible();
  await page.keyboard.press('Control+s');
  await expect(hideSidebar).toBeVisible();

  await app.openNote(WELCOME_NOTE.title);
  const labels = await page
    .locator('[aria-label], [title], kbd')
    .evaluateAll(elements =>
      elements.map(element =>
        [
          element.getAttribute('aria-label'),
          element.getAttribute('title'),
          element.textContent
        ].join(' ')
      )
    );
  expect(labels.filter(label => MAC_KEY_SYMBOLS.test(label))).toEqual([]);

  // Settings opens with its own shortcut and lists all of them.
  await page.keyboard.press('Control+,');
  const settings = page.getByRole('dialog', {
    name: themeMessages.settings.title
  });
  await settings
    .getByRole('tab', { name: themeMessages.settings.sections.shortcuts })
    .click();
  const keys = await settings.locator('kbd').allTextContents();
  expect(keys).toContain('Ctrl+N');
  expect(keys.filter(key => MAC_KEY_SYMBOLS.test(key))).toEqual([]);
});

for (const size of WINDOW_SIZES) {
  test(`fits a ${size.width}x${size.height} window`, async ({ app, page }) => {
    await page.setViewportSize(size);
    await openTwoTabs(app);

    async function expectNoClipping(): Promise<void> {
      await expectFitsViewport(app.shell, page, 'app shell');
      await expectFitsViewport(app.titleBar, page, 'title bar');
      await expectFitsViewport(
        page.locator('.app-shell__main'),
        page,
        'main pane'
      );
      await expectInside(
        app.titleBar.locator(':scope > button, .title-bar__window-controls'),
        app.titleBar,
        'title bar controls'
      );
      await expectInside(
        app.toolbar,
        page.locator('.workspace'),
        'note toolbar'
      );
      await expectInside(
        app.toolbar.getByRole('button'),
        app.toolbar,
        'note toolbar buttons'
      );
      await expectInside(
        app.toolbar.getByRole('radio'),
        app.toolbar,
        'editing mode options'
      );
    }

    await expectFitsViewport(app.sidebar, page, 'sidebar');
    await expect(async () => {
      const sidebar = await readLayout(app.sidebar);
      const main = await readLayout(page.locator('.app-shell__main'));
      expect(main.left).toBeGreaterThanOrEqual(sidebar.right - 1);
    }).toPass({ timeout: 5_000 });
    await expectNoClipping();

    await titleBarButton(app, chrome.hideSidebar('Ctrl+S')).click();
    await expect(app.shell).toHaveClass(/app-shell--sidebar-collapsed/);
    await expectNoClipping();
  });
}
