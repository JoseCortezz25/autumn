import type { TocEntry } from './live-preview-plan';

/**
 * The card of a rendered `[TOC]` line, shared by the Live editors (the
 * CodeMirror widget and the block editor's table of contents node): a
 * `nav` titled "Contents" with one button per heading, nested by level, or
 * the empty message. Entry text is plain text, never markup.
 */
export function createTableOfContentsCard(
  entries: ReadonlyArray<TocEntry>,
  title: string,
  emptyLabel: string,
  /** Jumps to the heading of entry `index` (in document order). */
  onJump: (index: number) => void
): HTMLElement {
  // The outer box pads the card vertically (block widgets avoid margins,
  // which CodeMirror's height measurement does not see).
  const wrapper = document.createElement('div');
  wrapper.className = 'cm-lp-toc';
  const card = document.createElement('nav');
  card.className = 'cm-lp-toc-card';
  card.setAttribute('aria-label', title);
  wrapper.append(card);
  const heading = document.createElement('div');
  heading.className = 'cm-lp-toc-title';
  heading.textContent = title;
  card.append(heading);
  if (entries.length === 0) {
    const empty = document.createElement('p');
    empty.className = 'cm-lp-toc-empty';
    empty.textContent = emptyLabel;
    card.append(empty);
    return wrapper;
  }
  const list = document.createElement('ul');
  list.className = 'cm-lp-toc-list';
  entries.forEach((entry, index) => {
    const item = document.createElement('li');
    item.className = `cm-lp-toc-item cm-lp-toc-depth-${Math.min(entry.depth, 5)}`;
    const button = document.createElement('button');
    button.type = 'button';
    button.className = 'cm-lp-toc-entry';
    const number = document.createElement('span');
    number.className = 'cm-lp-toc-number';
    number.textContent = entry.number;
    const text = document.createElement('span');
    text.className = 'cm-lp-toc-text';
    // Text only: heading Markdown/HTML is never interpreted as markup.
    text.textContent = entry.text;
    button.append(number, text);
    button.addEventListener('mousedown', event => {
      if (event.button === 0) {
        event.preventDefault();
      }
    });
    button.addEventListener('click', event => {
      event.preventDefault();
      onJump(index);
    });
    item.append(button);
    list.append(item);
  });
  card.append(list);
  return wrapper;
}
