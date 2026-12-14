import { defineConfig } from '@playwright/test';
import type { PlatformOptions } from './tests/e2e/fixtures';
import { LINUX_ONLY, WINDOWS_ONLY } from './tests/e2e/platforms';

/** Never 1420: `pnpm tauri dev` owns it, and both can run at the same time. */
const E2E_PORT = 1425;
const E2E_URL = `http://localhost:${E2E_PORT}`;

/** Initial size of the main window (`src-tauri/tauri.conf.json`). */
const WINDOW_SIZE = { width: 1180, height: 760 };

const WINDOWS_WEBVIEW2_USER_AGENT =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36 Edg/131.0.0.0';
const LINUX_WEBKITGTK_USER_AGENT =
  'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Safari/605.1.15';

const isCi = Boolean(process.env.CI);

export default defineConfig<PlatformOptions>({
  testDir: './tests/e2e',
  fullyParallel: true,
  forbidOnly: isCi,
  retries: isCi ? 1 : 0,
  reporter: [['list'], ['html', { open: 'never' }]],
  use: {
    baseURL: E2E_URL,
    viewport: WINDOW_SIZE,
    screenshot: 'only-on-failure',
    trace: 'retain-on-failure'
  },
  projects: [
    {
      // WebView2 is Chromium (Blink).
      name: 'windows',
      grepInvert: new RegExp(LINUX_ONLY),
      use: {
        browserName: 'chromium',
        userAgent: WINDOWS_WEBVIEW2_USER_AGENT,
        platform: 'windows'
      }
    },
    {
      // WebKitGTK is WebKit.
      name: 'linux',
      grepInvert: new RegExp(WINDOWS_ONLY),
      use: {
        browserName: 'webkit',
        userAgent: LINUX_WEBKITGTK_USER_AGENT,
        platform: 'linux'
      }
    }
  ],
  webServer: {
    command: `pnpm exec vite --port ${E2E_PORT} --strictPort`,
    url: E2E_URL,
    reuseExistingServer: !isCi,
    timeout: 120_000
  }
});
