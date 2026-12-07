// @vitest-environment happy-dom
import { act } from 'react';
import { createRoot } from 'react-dom/client';
import type { Root } from 'react-dom/client';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { MAX_SELECT_OPTIONS } from '../../model/select-options';
import type { SelectOptionView } from '../../model/select-options';
import { databaseMessages } from '../../messages';
import { DatabaseSelectPicker } from './database-select-picker';
import type { DatabaseSelectPickerProps } from './database-select-picker';
import { DatabaseSelectCell } from './database-select-cell';
import type { DatabaseSelectOptionHandlers } from './database-select-cell';

declare global {
  var IS_REACT_ACT_ENVIRONMENT: boolean;
}
globalThis.IS_REACT_ACT_ENVIRONMENT = true;

const OPTIONS: SelectOptionView[] = [
  { name: 'Todo', color: 'default' },
  { name: 'In progress', color: 'blue' },
  { name: 'Done', color: 'green' }
];

let root: Root | null = null;

afterEach(() => {
  act(() => root?.unmount());
  root = null;
  document.body.innerHTML = '';
});

function mount(element: React.ReactElement) {
  if (!root) {
    const host = document.createElement('div');
    document.body.append(host);
    root = createRoot(host);
  }
  act(() => root?.render(element));
}

function renderPicker(overrides: Partial<DatabaseSelectPickerProps> = {}) {
  const props: DatabaseSelectPickerProps = {
    value: null,
    options: OPTIONS,
    newOptionColor: 'orange',
    onSelect: vi.fn(),
    onClear: vi.fn(),
    onCreate: vi.fn(),
    onRename: vi.fn(),
    onRecolor: vi.fn(),
    onDelete: vi.fn(),
    onReject: vi.fn(),
    onEditProperty: vi.fn(),
    ...overrides
  };
  mount(<DatabaseSelectPicker {...props} />);
  return props;
}

function field(): HTMLInputElement {
  const input = document.querySelector<HTMLInputElement>('[role="combobox"]');
  if (!input) {
    throw new Error('No picker field.');
  }
  return input;
}

function typeInto(input: HTMLInputElement, text: string) {
  const setter = Object.getOwnPropertyDescriptor(
    HTMLInputElement.prototype,
    'value'
  )?.set;
  act(() => {
    setter?.call(input, text);
    input.dispatchEvent(new Event('input', { bubbles: true }));
  });
}

function press(element: Element, key: string) {
  act(() => {
    element.dispatchEvent(
      new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true })
    );
  });
}

function click(element: Element | null | undefined) {
  if (!element) {
    throw new Error('Nothing to click.');
  }
  act(() => (element as HTMLElement).click());
}

function rowNames(): string[] {
  return Array.from(document.querySelectorAll('[role="option"]')).map(
    row =>
      row.getAttribute('aria-label') ??
      row.querySelector('.select-option-pill__name')?.textContent ??
      ''
  );
}

function activeRow(): Element | null {
  return document.querySelector('[role="option"][aria-selected="true"]');
}

function openOptionMenu(name: string) {
  click(
    document.querySelector(
      `[aria-label="${databaseMessages.selectPicker.optionMenu(name)}"]`
    )
  );
  const menu = document.querySelector('[role="menu"]');
  if (!menu) {
    throw new Error('No option menu.');
  }
  return menu;
}

describe('DatabaseSelectPicker', () => {
  it('lists every option as a colored pill and selects one on click', () => {
    const props = renderPicker();
    expect(rowNames()).toEqual(['Todo', 'In progress', 'Done']);
    const done = document.querySelectorAll('.select-option-pill')[2];
    expect(done?.getAttribute('data-color')).toBe('green');
    click(document.querySelectorAll('[role="option"]')[1]);
    expect(props.onSelect).toHaveBeenCalledWith('In progress');
  });

  it('filters options while typing and offers to create unknown text', () => {
    const props = renderPicker();
    typeInto(field(), 'do');
    expect(rowNames()).toEqual([
      'Todo',
      'Done',
      databaseMessages.selectPicker.createLabel('do')
    ]);
    typeInto(field(), 'done');
    expect(rowNames()).toEqual(['Done']);
    typeInto(field(), '  Blocked ');
    expect(rowNames()).toEqual([
      databaseMessages.selectPicker.createLabel('Blocked')
    ]);
    const createRow = document.querySelector('[role="option"]');
    expect(createRow?.textContent).toContain(
      databaseMessages.selectPicker.create
    );
    expect(
      createRow
        ?.querySelector('.select-option-pill')
        ?.getAttribute('data-color')
    ).toBe('orange');
    press(field(), 'Enter');
    expect(props.onCreate).toHaveBeenCalledWith('Blocked', 'orange');
    expect(field().value).toBe('');
  });

  it('moves the active row with the arrow keys and picks it with Enter', () => {
    const props = renderPicker();
    expect(activeRow()?.textContent).toBe('Todo');
    press(field(), 'ArrowDown');
    press(field(), 'ArrowDown');
    expect(activeRow()?.textContent).toBe('Done');
    expect(field().getAttribute('aria-activedescendant')).toBe(activeRow()?.id);
    press(field(), 'ArrowDown');
    expect(activeRow()?.textContent).toBe('Todo');
    press(field(), 'ArrowUp');
    expect(activeRow()?.textContent).toBe('Done');
    press(field(), 'Enter');
    expect(props.onSelect).toHaveBeenCalledWith('Done');
  });

  it('shows the current value as a pill that clears with × or Backspace', () => {
    const props = renderPicker({ value: 'Done' });
    const pill = document.querySelector(
      '.select-picker__field .select-option-pill'
    );
    expect(pill?.textContent).toBe('Done');
    click(
      document.querySelector(
        `[aria-label="${databaseMessages.selectPicker.clear('Done')}"]`
      )
    );
    expect(props.onClear).toHaveBeenCalledTimes(1);
    press(field(), 'Backspace');
    expect(props.onClear).toHaveBeenCalledTimes(2);
    typeInto(field(), 'x');
    press(field(), 'Backspace');
    expect(props.onClear).toHaveBeenCalledTimes(2);
  });

  it('renames an option from its menu, keeping the menu on the new name', () => {
    const props = renderPicker();
    const menu = openOptionMenu('Done');
    const name = menu.querySelector<HTMLInputElement>('input');
    expect(name?.value).toBe('Done');
    if (!name) {
      throw new Error('No name field.');
    }
    typeInto(name, '  Shipped ');
    press(name, 'Enter');
    expect(props.onRename).toHaveBeenCalledWith('Done', 'Shipped');
  });

  it('refuses a rename to a blank or existing name with a notice', () => {
    const props = renderPicker();
    const name =
      openOptionMenu('Done').querySelector<HTMLInputElement>('input');
    if (!name) {
      throw new Error('No name field.');
    }
    typeInto(name, 'Todo');
    press(name, 'Enter');
    typeInto(name, 'IN PROGRESS');
    press(name, 'Enter');
    typeInto(name, '   ');
    press(name, 'Enter');
    expect(props.onRename).not.toHaveBeenCalled();
    expect(vi.mocked(props.onReject).mock.calls).toEqual([
      ['duplicate'],
      ['duplicate'],
      ['empty']
    ]);
  });

  it('creates an option with a color picked on the Create row', () => {
    const props = renderPicker();
    typeInto(field(), 'Blocked');
    click(
      document.querySelector(
        `[aria-label="${databaseMessages.selectPicker.createColorMenu('Blocked')}"]`
      )
    );
    const menu = document.querySelector('[role="menu"]');
    expect(menu?.querySelector('input')).toBeNull();
    expect(menu?.querySelector('[role="menuitem"]')).toBeNull();
    click(
      Array.from(
        menu?.querySelectorAll<HTMLElement>('[role="menuitemradio"]') ?? []
      ).find(color => color.textContent === databaseMessages.optionColors.teal)
    );
    expect(document.querySelector('[role="menu"]')).toBeNull();
    expect(
      document
        .querySelector('[role="option"] .select-option-pill')
        ?.getAttribute('data-color')
    ).toBe('teal');
    expect(props.onCreate).not.toHaveBeenCalled();
    press(field(), 'Enter');
    expect(props.onCreate).toHaveBeenCalledWith('Blocked', 'teal');
  });

  it('refuses to create an option past the limit', () => {
    const options = Array.from({ length: MAX_SELECT_OPTIONS }, (_, index) => ({
      name: `Option ${index}`,
      color: 'gray' as const
    }));
    const props = renderPicker({ options });
    typeInto(field(), 'One more');
    press(field(), 'Enter');
    expect(props.onCreate).not.toHaveBeenCalled();
    expect(props.onReject).toHaveBeenCalledWith('limit');
  });

  it('recolors an option, checking its current color, and deletes it', () => {
    const props = renderPicker();
    const menu = openOptionMenu('In progress');
    const colors = Array.from(
      menu.querySelectorAll<HTMLElement>('[role="menuitemradio"]')
    );
    expect(colors.map(color => color.textContent)).toEqual(
      Object.values(databaseMessages.optionColors)
    );
    const checked = colors.filter(
      color => color.getAttribute('aria-checked') === 'true'
    );
    expect(checked.map(color => color.textContent)).toEqual([
      databaseMessages.optionColors.blue
    ]);
    click(
      colors.find(
        color => color.textContent === databaseMessages.optionColors.red
      )
    );
    expect(props.onRecolor).toHaveBeenCalledWith('In progress', 'red');
    expect(props.onSelect).not.toHaveBeenCalled();
    click(
      Array.from(menu.querySelectorAll('[role="menuitem"]')).find(
        item => item.textContent === databaseMessages.selectPicker.deleteOption
      )
    );
    expect(props.onDelete).toHaveBeenCalledWith('In progress');
    expect(document.querySelector('[role="menu"]')).toBeNull();
  });

  it('closes the option menu with Escape without leaving the picker', () => {
    renderPicker();
    const menu = openOptionMenu('Todo');
    const escape = new KeyboardEvent('keydown', {
      key: 'Escape',
      bubbles: true,
      cancelable: true
    });
    const outer = vi.fn();
    document.body.addEventListener('keydown', outer);
    act(() => {
      menu.querySelector('input')?.dispatchEvent(escape);
    });
    document.body.removeEventListener('keydown', outer);
    expect(document.querySelector('[role="menu"]')).toBeNull();
    expect(outer).not.toHaveBeenCalled();
  });

  it('opens the property editor from the footer', () => {
    const props = renderPicker();
    click(
      Array.from(document.querySelectorAll('button')).find(
        button =>
          button.textContent === databaseMessages.selectPicker.editProperty
      )
    );
    expect(props.onEditProperty).toHaveBeenCalledTimes(1);
  });
});

describe('DatabaseSelectCell', () => {
  function renderCell(value: string | null = 'Done') {
    const onChange = vi.fn();
    const handlers: DatabaseSelectOptionHandlers = {
      onCreateOption: vi.fn(),
      onRenameOption: vi.fn(),
      onRecolorOption: vi.fn(),
      onDeleteOption: vi.fn(),
      onRejectOptionName: vi.fn(),
      onEditProperty: vi.fn()
    };
    mount(
      <DatabaseSelectCell
        value={value}
        options={OPTIONS}
        newOptionColor="pink"
        ariaLabel="Status"
        onChange={onChange}
        handlers={handlers}
      />
    );
    const trigger = document.querySelector<HTMLButtonElement>(
      '.database-select-cell'
    );
    if (!trigger) {
      throw new Error('No cell trigger.');
    }
    return { onChange, handlers, trigger };
  }

  it('shows the value as a pill, or nothing when empty', () => {
    const { trigger } = renderCell();
    expect(trigger.querySelector('.select-option-pill')?.textContent).toBe(
      'Done'
    );
    expect(
      trigger.querySelector('.select-option-pill')?.getAttribute('data-color')
    ).toBe('green');
    act(() => root?.unmount());
    root = null;
    const empty = renderCell(null).trigger;
    expect(empty.querySelector('.select-option-pill')).toBeNull();
    const unknown = renderCell('Gone').trigger;
    expect(unknown.querySelector('.select-option-pill')).toBeNull();
  });

  it('opens the picker, closes it on Escape, and closes after a pick', () => {
    const { trigger, onChange } = renderCell();
    click(trigger);
    expect(trigger.getAttribute('aria-expanded')).toBe('true');
    expect(document.querySelector('[role="dialog"]')).not.toBeNull();
    press(field(), 'Escape');
    expect(document.querySelector('[role="dialog"]')).toBeNull();

    click(trigger);
    click(document.querySelectorAll('[role="option"]')[0]);
    expect(onChange).toHaveBeenCalledWith('Todo');
    expect(document.querySelector('[role="dialog"]')).toBeNull();
  });

  it('keeps the picker open when the value is cleared and does not rewrite the same value', () => {
    const { trigger, onChange } = renderCell();
    click(trigger);
    press(field(), 'Backspace');
    expect(onChange).toHaveBeenCalledWith(null);
    expect(document.querySelector('[role="dialog"]')).not.toBeNull();
    click(
      Array.from(document.querySelectorAll('[role="option"]')).find(
        row => row.textContent === 'Done'
      )
    );
    expect(onChange).toHaveBeenCalledTimes(1);
  });

  it('creates an option with the next color and forwards option edits', () => {
    const { trigger, handlers } = renderCell();
    click(trigger);
    typeInto(field(), 'Blocked');
    press(field(), 'Enter');
    expect(handlers.onCreateOption).toHaveBeenCalledWith('Blocked', 'pink');
    expect(document.querySelector('[role="dialog"]')).toBeNull();

    click(trigger);
    click(
      Array.from(document.querySelectorAll('button')).find(
        button =>
          button.textContent === databaseMessages.selectPicker.editProperty
      )
    );
    expect(handlers.onEditProperty).toHaveBeenCalledTimes(1);
    expect(document.querySelector('[role="dialog"]')).toBeNull();
  });
});
