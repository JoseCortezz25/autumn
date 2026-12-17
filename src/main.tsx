import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { AppRoot } from './app/app-root';
import { QuickNoteOverlay } from './features/notes/ui/organisms/quick-note-overlay';
import { MeetingPopup } from './features/meetings/ui/organisms/meeting-popup';
import { CallPrompt } from './features/call-detection';
import './app/styles/tokens.css';
import './app/styles/global.css';

const container = document.getElementById('root');
if (!container) {
  throw new Error('Root element #root not found');
}

// The global-shortcut overlay, the floating meeting controls and the call
// prompt are second windows of this same bundle. Each renders only its own UI, never the main shell.
const windowRoute = new URLSearchParams(window.location.search).get('window');
if (!windowRoute && /Linux/.test(navigator.userAgent)) {
  document.documentElement.dataset.linuxMainWindow = 'true';
}
if (!windowRoute && /Windows NT/.test(navigator.userAgent)) {
  document.documentElement.dataset.windowsMainWindow = 'true';
}
const isQuickNoteWindow = windowRoute === 'quick-note';
const isMeetingPopupWindow = windowRoute === 'meeting-popup';
const isCallPromptWindow = windowRoute === 'call-prompt';
if (isQuickNoteWindow) {
  document.documentElement.dataset.window = 'quick-note';
}
if (isMeetingPopupWindow) {
  document.documentElement.dataset.window = 'meeting-popup';
}
if (isCallPromptWindow) {
  document.documentElement.dataset.window = 'call-prompt';
}

function renderRoute() {
  if (isQuickNoteWindow) {
    return <QuickNoteOverlay />;
  }
  if (isMeetingPopupWindow) {
    return <MeetingPopup />;
  }
  if (isCallPromptWindow) {
    return <CallPrompt />;
  }
  return <AppRoot />;
}

createRoot(container).render(<StrictMode>{renderRoute()}</StrictMode>);
