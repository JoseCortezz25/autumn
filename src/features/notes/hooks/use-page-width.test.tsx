// @vitest-environment happy-dom
import { act } from 'react';
import { createRoot } from 'react-dom/client';
import { expect, it } from 'vitest';
import { usePageWidth } from './use-page-width';

globalThis.IS_REACT_ACT_ENVIRONMENT = true;

function Page({ id }: { id: string }) {
  const { isFullWidth, toggleFullWidth } = usePageWidth(id);
  return (
    <button aria-pressed={isFullWidth} onClick={toggleFullWidth}>
      {id}
    </button>
  );
}

it('synchronizes the same note between panels without changing another note', () => {
  const host = document.createElement('div');
  document.body.append(host);
  const root = createRoot(host);
  act(() =>
    root.render(
      <>
        <Page id="width-a" />
        <Page id="width-a" />
        <Page id="width-b" />
      </>
    )
  );
  const buttons = host.querySelectorAll('button');
  expect(buttons[0].getAttribute('aria-pressed')).toBe('false');
  act(() => buttons[0].click());
  expect(buttons[0].getAttribute('aria-pressed')).toBe('true');
  expect(buttons[1].getAttribute('aria-pressed')).toBe('true');
  expect(buttons[2].getAttribute('aria-pressed')).toBe('false');
  act(() => buttons[1].click());
  expect(buttons[0].getAttribute('aria-pressed')).toBe('false');
  act(() => root.unmount());
  host.remove();
});
