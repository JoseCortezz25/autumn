import { sharedMessages } from '@/shared/i18n/messages';
import { expect, test } from './fixtures';

const { zoom } = sharedMessages.chrome;

test.describe('app zoom controls', () => {
  test('zooms in, zooms out, shows the indicator and title-bar badge, and resets with Ctrl+0', async ({
    app,
    page
  }) => {
    const zoomIndicator = page.getByRole('group', { name: zoom.region });
    await expect(zoomIndicator).toHaveCount(0);

    // Zoom in with Ctrl+= (US-QWERTY) and Ctrl++ (ISO / numpad)
    await page.keyboard.press('Control+=');
    await expect(zoomIndicator).toBeVisible();
    await expect(zoomIndicator.getByRole('status')).toHaveText('110%');
    await expect.poll(() => app.tauri.webviewZoom()).toBe(1.1);

    await page.keyboard.press('Control++');
    await expect(zoomIndicator.getByRole('status')).toHaveText('125%');
    await expect.poll(() => app.tauri.webviewZoom()).toBe(1.25);

    // Title-bar badge appears while zoomed away from 100%
    const titleBarBadge = app.titleBar.getByRole('button', {
      name: zoom.resetZoomWithLevel(125, 'Ctrl+0')
    });
    await expect(titleBarBadge).toBeVisible();
    await expect(titleBarBadge).toHaveText('125%');

    // Zoom out with Ctrl+-
    await page.keyboard.press('Control+-');
    await expect(zoomIndicator.getByRole('status')).toHaveText('110%');
    await expect.poll(() => app.tauri.webviewZoom()).toBe(1.1);

    // Reset with Ctrl+0
    await page.keyboard.press('Control+0');
    await expect(zoomIndicator.getByRole('status')).toHaveText('100%');
    await expect.poll(() => app.tauri.webviewZoom()).toBe(1);
    await expect(titleBarBadge).toHaveCount(0);
  });

  test('persists zoom level across reloads and resets via the title-bar badge', async ({
    app,
    page
  }) => {
    await page.keyboard.press('Control+=');
    await expect.poll(() => app.tauri.webviewZoom()).toBe(1.1);

    await page.reload();
    await expect(app.titleBar).toBeVisible();
    await expect.poll(() => app.tauri.webviewZoom()).toBe(1.1);

    const titleBarBadge = app.titleBar.getByRole('button', {
      name: zoom.resetZoomWithLevel(110, 'Ctrl+0')
    });
    await expect(titleBarBadge).toBeVisible();
    await titleBarBadge.click();

    await expect.poll(() => app.tauri.webviewZoom()).toBe(1);
    await expect(titleBarBadge).toHaveCount(0);
  });
});
