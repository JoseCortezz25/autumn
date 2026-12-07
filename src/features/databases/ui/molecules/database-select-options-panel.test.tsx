// @vitest-environment happy-dom
import { act } from 'react';
import { createRoot } from 'react-dom/client';
import type { Root } from 'react-dom/client';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { MAX_SELECT_OPTIONS } from '../../model/select-options';
import type { SelectOptionView } from '../../model/select-options';
import { databaseMessages } from '../../messages';
import { DatabaseSelectOptionsPanel } from './database-select-options-panel';
import type { DatabaseSelectOptionsPanelProps } from './database-select-options-panel';

declare global {
  var IS_REACT_ACT_ENVIRONMENT: boolean;
}
globalThis.IS_REACT_ACT_ENVIRONMENT = true;

const messages = databaseMessages.optionsPanel;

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

function renderPanel(overrides: Partial<DatabaseSelectOptionsPanelProps> = {}) {
  const props: DatabaseSelectOptionsPanelProps = {
    columnName: 'Status',
    options: OPTIONS,
    onCreate: vi.fn(),
    onCreateMany: vi.fn(),
    onRename: vi.fn(),
    onRecolor: vi.fn(),
    onDelete: vi.fn(),
    onReject: vi.fn(),
    onBulkSkipped: vi.fn(),
    onClose: vi.fn(),
    ...overrides
  };
  if (!root) {
    const host = document.createElement('div');
    document.body.append(host);
    root = createRoot(host);
  }
  act(() => root?.render(<DatabaseSelectOptionsPanel {...props} />));
  return props;
}

function byLabel<T extends HTMLElement>(label: string): T {
  const match = document.querySelector<T>(`[aria-label="${label}"]`);
  if (!match) {
    throw new Error(`No element labelled "${label}".`);
  }
  return match;
}

function buttonByText(text: string): HTMLElement {
  const match = Array.from(
    document.querySelectorAll<HTMLElement>('button')
  ).find(button => button.textContent?.trim() === text);
  if (!match) {
    throw new Error(`No button "${text}".`);
  }
  return match;
}

function click(element: Element | null | undefined) {
  if (!element) {
    throw new Error('Nothing to click.');
  }
  act(() => (element as HTMLElement).click());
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

function paste(input: HTMLInputElement, text: string): Event {
  const event = new Event('paste', { bubbles: true, cancelable: true });
  Object.defineProperty(event, 'clipboardData', {
    value: { getData: () => text }
  });
  act(() => {
    input.dispatchEvent(event);
  });
  return event;
}

function nameField(name: string): HTMLInputElement {
  return byLabel<HTMLInputElement>(messages.optionName(name));
}

function addField(): HTMLInputElement {
  return byLabel<HTMLInputElement>(messages.newOptionLabel);
}

function colorButton(option: SelectOptionView): HTMLElement {
  return byLabel(
    messages.optionColor(
      option.name,
      databaseMessages.optionColors[option.color]
    )
  );
}

describe('DatabaseSelectOptionsPanel', () => {
  it('lists every option with its color and an editable name', () => {
    renderPanel();
    expect(
      Array.from(
        document.querySelectorAll<HTMLInputElement>(
          '.database-options-panel__list input'
        )
      ).map(input => input.value)
    ).toEqual(['Todo', 'In progress', 'Done']);
    expect(colorButton(OPTIONS[2]).getAttribute('data-color')).toBe('green');
  });

  it('adds one option with the next rotation color', () => {
    const props = renderPanel();
    typeInto(addField(), '  Blocked ');
    click(buttonByText(messages.addOption));
    expect(props.onCreate).toHaveBeenCalledWith('Blocked', 'green');
    expect(addField().value).toBe('');
  });

  it('refuses an empty or duplicate new name with a notice', () => {
    const props = renderPanel();
    click(buttonByText(messages.addOption));
    typeInto(addField(), 'DONE');
    click(buttonByText(messages.addOption));
    expect(props.onCreate).not.toHaveBeenCalled();
    expect(vi.mocked(props.onReject).mock.calls).toEqual([
      ['empty'],
      ['duplicate']
    ]);
  });

  it('disables adding at the option limit', () => {
    const options = Array.from({ length: MAX_SELECT_OPTIONS }, (_, index) => ({
      name: `Option ${index}`,
      color: 'gray' as const
    }));
    renderPanel({ options });
    expect(addField().disabled).toBe(true);
    expect(addField().placeholder).toBe(
      messages.limitReached(MAX_SELECT_OPTIONS)
    );
    expect(
      (buttonByText(messages.addOption) as HTMLButtonElement).disabled
    ).toBe(true);
  });

  it('turns a pasted list into several options and reports skipped parts', () => {
    const props = renderPanel();
    const event = paste(addField(), 'Not started, In progress,\nBlocked, ');
    expect(event.defaultPrevented).toBe(true);
    expect(props.onCreateMany).toHaveBeenCalledWith(['Not started', 'Blocked']);
    expect(props.onBulkSkipped).toHaveBeenCalledTimes(1);
  });

  it('pastes a single name as plain text', () => {
    const props = renderPanel();
    const event = paste(addField(), 'Blocked');
    expect(event.defaultPrevented).toBe(false);
    expect(props.onCreateMany).not.toHaveBeenCalled();
  });

  it('renames on Enter and refuses duplicates, restoring the name', () => {
    const props = renderPanel();
    const done = nameField('Done');
    act(() => done.focus());
    typeInto(done, ' Shipped ');
    press(done, 'Enter');
    expect(props.onRename).toHaveBeenCalledWith('Done', 'Shipped');

    const todo = nameField('Todo');
    act(() => todo.focus());
    typeInto(todo, 'in progress');
    press(todo, 'Enter');
    expect(props.onRename).toHaveBeenCalledTimes(1);
    expect(props.onReject).toHaveBeenCalledWith('duplicate');
    expect(todo.value).toBe('Todo');
    expect(document.activeElement).toBe(todo);
  });

  it('reverts an edited name with Escape without closing the panel', () => {
    const props = renderPanel();
    const todo = nameField('Todo');
    typeInto(todo, 'Later');
    press(todo, 'Escape');
    expect(todo.value).toBe('Todo');
    expect(props.onClose).not.toHaveBeenCalled();
    press(todo, 'Escape');
    expect(props.onClose).toHaveBeenCalledTimes(1);
  });

  it('opens the palette from the color swatch and recolors', () => {
    const props = renderPanel();
    click(colorButton(OPTIONS[1]));
    const menu = document.querySelector('[role="menu"]');
    const checked = menu?.querySelector('[aria-checked="true"]');
    expect(checked?.textContent).toBe(databaseMessages.optionColors.blue);
    expect(document.activeElement).toBe(checked);
    click(buttonByText(databaseMessages.optionColors.red));
    expect(props.onRecolor).toHaveBeenCalledWith('In progress', 'red');
  });

  it('closes the option menu with Escape, keeping the panel open', () => {
    const props = renderPanel();
    click(byLabel(databaseMessages.selectPicker.optionMenu('Todo')));
    const menu = document.querySelector('[role="menu"]');
    expect(document.activeElement).toBe(menu?.querySelector('input'));
    press(menu?.querySelector('input') as Element, 'Escape');
    expect(document.querySelector('[role="menu"]')).toBeNull();
    expect(props.onClose).not.toHaveBeenCalled();
    expect(document.activeElement).toBe(nameField('Todo'));
  });

  it('deletes from the menu and moves focus to the next row', () => {
    const props = renderPanel();
    click(byLabel(databaseMessages.selectPicker.optionMenu('In progress')));
    click(buttonByText(databaseMessages.selectPicker.deleteOption));
    expect(props.onDelete).toHaveBeenCalledWith('In progress');
    expect(document.querySelector('[role="menu"]')).toBeNull();
    expect(document.activeElement).toBe(nameField('Done'));
  });

  it('moves focus to the add field after deleting the last option', () => {
    const only: SelectOptionView[] = [{ name: 'Solo', color: 'red' }];
    renderPanel({ options: only });
    click(byLabel(databaseMessages.selectPicker.optionMenu('Solo')));
    click(buttonByText(databaseMessages.selectPicker.deleteOption));
    renderPanel({ options: [] });
    expect(document.activeElement).toBe(addField());
    expect(document.body.textContent).toContain(messages.empty);
  });
});
