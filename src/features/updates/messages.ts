export const updateMessages = {
  label: 'Updates',
  currentVersion: (version: string) => `Autumn v${version}`,
  checkAction: 'Check for updates',
  checking: 'Checking for updates…',
  upToDate: (version: string) => `Autumn v${version} is up to date.`,
  available: (version: string) => `Autumn v${version} is available.`,
  installAction: 'Install and restart',
  installing: 'Downloading update…',
  installingWithPercent: (percent: number) =>
    `Downloading update (${percent}%)…`,
  notConfigured:
    'Automatic updates are not configured in this build. Download releases from GitHub.',
  checkFailed: 'Could not check for updates. Try again later.',
  installFailed: 'Could not install the update. Try again later.',
  toastAvailable: (version: string) =>
    `Autumn v${version} is ready to install.`,
  toastUpdateAction: 'Update'
} as const;
