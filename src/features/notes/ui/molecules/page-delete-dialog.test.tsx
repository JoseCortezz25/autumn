// @vitest-environment happy-dom
import { act } from 'react';
import { createRoot } from 'react-dom/client';
import type { Root } from 'react-dom/client';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { noteMessages } from '../../messages';
import { sharedMessages } from '@/shared/i18n/messages';
import { PageDeleteDialog } from './page-delete-dialog';
import type { PageDeleteDialogProps } from './page-delete-dialog';

declare global {
  var IS_REACT_ACT_ENVIRONMENT: boolean;
}
globalThis.IS_REACT_ACT_ENVIRONMENT = true;

const LABELS = noteMessages.pageDeleteDialog;

let root: Root | null = null;
let host: HTMLElement | null = null;

afterEach(() => {
  act(() => root?.unmount());
  host?.remove();
  root = null;
  host = null;
});

function render(overrides: Partial<PageDeleteDialogProps> = {}) {
  const props: PageDeleteDialogProps = {
    isOpen: true,
    pageTitles: ['Plan'],
    descendantCount: 0,
    labels: LABELS,
    onConfirm: vi.fn(),
    onCancel: vi.fn(),
    ...overrides
  };
  host = document.createElement('div');
  document.body.append(host);
  const currentRoot = createRoot(host);
  root = currentRoot;
  act(() => currentRoot.render(<PageDeleteDialog {...props} />));
  const text = () => host?.textContent ?? '';
  const button = (label: string) =>
    [...(host?.querySelectorAll('button') ?? [])].find(
      element => element.textContent === label
    );
  return { props, text, button };
}

describe('PageDeleteDialog', () => {
  it('names the page and says the deletion is permanent', () => {
    const { text } = render();
    expect(text()).toContain('Delete «Plan»?');
    expect(text()).toContain('permanently deleted');
    expect(text()).toContain('no trash');
    expect(text()).not.toContain('sub-page');
  });

  it('counts the sub-pages deleted with it', () => {
    expect(render({ descendantCount: 1 }).text()).toContain(
      '1 sub-page will also be deleted.'
    );
    act(() => root?.unmount());
    host?.remove();
    expect(render({ descendantCount: 3 }).text()).toContain(
      '3 sub-pages will also be deleted.'
    );
  });

  it('counts the pages when an edit removed several', () => {
    const { text } = render({ pageTitles: ['Plan', 'Notes'] });
    expect(text()).toContain(LABELS.titleMany(2));
    expect(text()).toContain('These pages will be permanently deleted.');
  });

  it('confirms or cancels', () => {
    const { props, button } = render();
    act(() => button(LABELS.confirm)?.click());
    expect(props.onConfirm).toHaveBeenCalledOnce();
    act(() => button(sharedMessages.actions.cancel)?.click());
    expect(props.onCancel).toHaveBeenCalledOnce();
  });
});
