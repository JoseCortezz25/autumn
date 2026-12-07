import { describe, expect, it } from 'vitest';
import { noteMessages } from '../messages';
import type { FormatState } from '../editor/formatting-transforms';
import { setLastTextColor } from '../editor/last-text-color';
import {
  TEXT_COLOR_BUTTON_ID,
  TEXT_COLOR_REMOVE_ID,
  highlightColorOfAction,
  isToolbarAction,
  selectionToolbarGroups,
  textColorOfAction
} from './selection-toolbar-layout';

const NO_FORMATS: FormatState = {
  bold: false,
  italic: false,
  strike: false,
  underline: false,
  code: false,
  link: false,
  heading: 0,
  quote: false,
  bullet: false,
  ordered: false,
  task: false,
  highlight: null,
  textColor: null
};

function textColorButton(formats: FormatState, isInlineOnly = false) {
  return selectionToolbarGroups(
    formats,
    noteMessages.formatting,
    true,
    isInlineOnly
  )
    .flat()
    .find(button => button.id === TEXT_COLOR_BUTTON_ID);
}

describe('text color toolbar button', () => {
  it('sits next to the highlight button, also in table cells', () => {
    const [inline] = selectionToolbarGroups(
      NO_FORMATS,
      noteMessages.formatting,
      true
    );
    const ids = inline?.map(button => button.id) ?? [];
    expect(ids.indexOf(TEXT_COLOR_BUTTON_ID)).toBe(
      ids.indexOf('highlight') + 1
    );
    expect(textColorButton(NO_FORMATS, true)).toBeDefined();
  });

  it('opens the 9 palette colors with copy from messages, no shortcut', () => {
    const button = textColorButton(NO_FORMATS);
    expect(button?.label).toBe('Text color');
    expect(button?.shortcut).toBe('');
    expect(button?.menu?.options.map(option => option.swatch)).toEqual([
      'text-yellow',
      'text-orange',
      'text-red',
      'text-pink',
      'text-purple',
      'text-blue',
      'text-teal',
      'text-green',
      'text-gray'
    ]);
    expect(button?.menu?.options[2]?.label).toBe('Red text');
  });

  it('marks the active color and offers Remove only when colored', () => {
    const button = textColorButton({ ...NO_FORMATS, textColor: 'red' });
    expect(button?.isActive).toBe(true);
    const options = button?.menu?.options ?? [];
    expect(options.find(option => option.isActive)?.id).toBe('text-color:red');
    expect(options[options.length - 1]?.id).toBe(TEXT_COLOR_REMOVE_ID);
    expect(
      textColorButton(NO_FORMATS)?.menu?.options.some(
        option => option.id === TEXT_COLOR_REMOVE_ID
      )
    ).toBe(false);
  });

  it('shows the color picked last under its glyph', () => {
    setLastTextColor('teal');
    expect(textColorButton(NO_FORMATS)?.accent).toBe('text-teal');
  });

  it('maps option ids back to colors, and never acts directly', () => {
    expect(textColorOfAction('text-color:blue')).toBe('blue');
    expect(textColorOfAction('text-color:magenta')).toBeNull();
    expect(textColorOfAction('highlight-color:blue')).toBeNull();
    expect(highlightColorOfAction('text-color:blue')).toBeNull();
    expect(isToolbarAction(TEXT_COLOR_BUTTON_ID)).toBe(false);
  });
});
