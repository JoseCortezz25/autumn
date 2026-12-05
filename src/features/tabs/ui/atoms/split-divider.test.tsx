// @vitest-environment happy-dom
import { act } from 'react';
import { createRoot } from 'react-dom/client';
import { expect, it, vi } from 'vitest';
import { SplitDivider } from './split-divider';

globalThis.IS_REACT_ACT_ENVIRONMENT = true;
it('resizes a horizontal divider with vertical arrow keys', () => {
  const host = document.createElement('div');
  document.body.append(host);
  const root = createRoot(host);
  const change = vi.fn();
  act(() =>
    root.render(
      <SplitDivider
        label="Resize"
        ratio={0.5}
        minPaneWidth={0}
        controls="a b"
        orientation="horizontal"
        onRatioChange={change}
        onReset={vi.fn()}
      />
    )
  );
  vi.spyOn(host, 'getBoundingClientRect').mockReturnValue(
    new DOMRect(0, 0, 1000, 1000)
  );
  const divider = host.querySelector('[role="separator"]');
  expect(divider?.getAttribute('aria-orientation')).toBe('horizontal');
  divider?.dispatchEvent(
    new KeyboardEvent('keydown', { key: 'ArrowDown', bubbles: true })
  );
  expect(change).toHaveBeenCalledWith(0.52);
  act(() => root.unmount());
  host.remove();
});
