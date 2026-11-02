import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { AppRoot } from './app/app-root';
import { QuickNoteOverlay } from './features/notes/ui/organisms/quick-note-overlay';
import './app/styles/tokens.css';
import './app/styles/global.css';

const container = document.getElementById('root');
if (!container) {
  throw new Error('Root element #root not found');
}

// The global-shortcut overlay is a second window of this same bundle. It
// renders only the overlay, never the main shell.
const isQuickNoteWindow =
  new URLSearchParams(window.location.search).get('window') === 'quick-note';
if (isQuickNoteWindow) {
  document.documentElement.dataset.window = 'quick-note';
}

createRoot(container).render(
  <StrictMode>
    {isQuickNoteWindow ? <QuickNoteOverlay /> : <AppRoot />}
  </StrictMode>
);
