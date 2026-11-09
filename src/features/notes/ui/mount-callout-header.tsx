import { createRoot } from 'react-dom/client';
import { CalloutHeader } from './molecules/callout-header';
import type { CalloutHeaderLabels } from './molecules/callout-header';
import type { CalloutMarker } from '../model/callout';

export interface MountCalloutHeaderOptions {
  marker: CalloutMarker;
  labels: CalloutHeaderLabels;
  onChange: (marker: CalloutMarker) => void;
  /** Called when the header background is clicked; moves the caret to the body. */
  onActivate?: () => void;
}

/**
 * Mounts the callout header into a DOM node owned by a CodeMirror widget.
 * Returns the unmount function, called when the widget is destroyed.
 */
export function mountCalloutHeader(
  host: HTMLElement,
  options: MountCalloutHeaderOptions
): () => void {
  const root = createRoot(host);
  root.render(
    <CalloutHeader
      marker={options.marker}
      labels={options.labels}
      onChange={options.onChange}
      onActivate={options.onActivate}
    />
  );
  return () => {
    // Unmounting during a CodeMirror DOM update would re-enter React rendering.
    queueMicrotask(() => root.unmount());
  };
}
