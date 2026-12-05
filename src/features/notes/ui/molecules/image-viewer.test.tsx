import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { ImageViewer } from './image-viewer';
import { noteMessages } from '../../messages';

describe('ImageViewer', () => {
  it('renders an accessible preview with zoom controls', () => {
    const markup = renderToStaticMarkup(
      <ImageViewer
        image={{ src: 'autumn-image://image', alt: 'Diagram' }}
        labels={{ ...noteMessages.workspace.imageViewer, close: 'Close' }}
        onClose={() => undefined}
      />
    );
    expect(markup).toContain('alt="Diagram"');
    expect(markup).toContain('aria-label="Zoom in"');
    expect(markup).toContain('aria-label="Zoom out"');
    expect(markup).toContain('aria-label="Reset zoom (100%)"');
    expect(markup).toContain('100%');
  });
});
