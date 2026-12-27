// @vitest-environment happy-dom
import { act } from 'react';
import { createRoot } from 'react-dom/client';
import type { Root } from 'react-dom/client';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type {
  ColumnDto,
  DatabaseDto,
  DatabaseRowDto,
  DatabaseRowsDto,
  DatabaseViewDto
} from '../../api/database.contracts';
import type {
  DatabaseActions,
  ViewChange
} from '../../hooks/use-database-actions';
import { EMPTY_VIEW } from '../../model/database-view';
import { databaseMessages } from '../../messages';
import { DatabaseTable } from './database-table';

declare global {
  var IS_REACT_ACT_ENVIRONMENT: boolean;
}
globalThis.IS_REACT_ACT_ENVIRONMENT = true;

const STATUS: ColumnDto = {
  id: 'status',
  name: 'Status',
  type: 'select',
  options: ['Todo', 'Done']
};
const LINK: ColumnDto = { id: 'link', name: 'Website', type: 'url' };
const CREATED: ColumnDto = {
  id: 'created',
  name: 'Created',
  type: 'created_time'
};

function database(
  columns: ColumnDto[],
  view: DatabaseViewDto = EMPTY_VIEW
): DatabaseDto {
  return {
    id: 'db',
    hostNoteId: 'host',
    name: 'Tasks',
    columns,
    schemaVersion: 1,
    view,
    viewVersion: 1,
    createdAt: 0,
    updatedAt: 0
  };
}

function row(
  id: string,
  title: string,
  properties: Record<string, unknown> = {},
  createdAt = 1
): DatabaseRowDto {
  return {
    id,
    title,
    groupId: null,
    version: 1,
    createdAt,
    updatedAt: createdAt,
    parentId: 'host',
    databaseId: 'db',
    properties,
    invalidColumnIds: [],
    content: '',
    pinnedAt: null,
    icon: null,
    iconColor: null
  };
}

function fakeActions(
  overrides: Partial<DatabaseActions> = {}
): DatabaseActions {
  return {
    notice: null,
    dismissNotice: vi.fn(),
    reportNotice: vi.fn(),
    resolveDatabase: value => value,
    setCell: vi.fn(async () => true),
    addRow: vi.fn(async () => null),
    renameRow: vi.fn(async () => true),
    unlinkRow: vi.fn(async () => true),
    moveRow: vi.fn(async () => true),
    reorderRow: vi.fn(async () => true),
    duplicateRows: vi.fn(async () => []),
    deleteRows: vi.fn(async () => true),
    unlinkRows: vi.fn(async () => true),
    moveRows: vi.fn(async () => true),
    setFavorite: vi.fn(async () => true),
    addColumn: vi.fn(async () => null),
    renameColumn: vi.fn(async () => true),
    changeColumnType: vi.fn(async () => true),
    addOptions: vi.fn(async () => true),
    createOption: vi.fn(async () => true),
    renameOption: vi.fn(async () => true),
    recolorOption: vi.fn(async () => true),
    deleteOption: vi.fn(async () => true),
    deleteColumn: vi.fn(async () => true),
    reorderColumns: vi.fn(async () => true),
    updateView: vi.fn(async () => true),
    renameDatabase: vi.fn(async () => true),
    deleteDatabase: vi.fn(async () => true),
    openLink: vi.fn(),
    ...overrides
  };
}

let root: Root | null = null;
let host: HTMLElement | null = null;

afterEach(() => {
  act(() => root?.unmount());
  host?.remove();
  root = null;
  host = null;
  document.body.innerHTML = '';
});

function render(
  snapshot: DatabaseRowsDto,
  actions: DatabaseActions,
  options: {
    moveTargets?: ReadonlyArray<{ id: string; name: string }>;
    onOpenNote?: (noteId: string) => void;
  } = {}
) {
  const element = (
    <DatabaseTable
      snapshot={snapshot}
      moveTargets={options.moveTargets ?? []}
      actions={actions}
      onOpenNote={options.onOpenNote ?? vi.fn()}
    />
  );
  if (!root) {
    host = document.createElement('div');
    document.body.append(host);
    root = createRoot(host);
  }
  act(() => root?.render(element));
}

async function flush() {
  await act(async () => {
    await Promise.resolve();
  });
}

function click(element: Element | null | undefined) {
  if (!element) {
    throw new Error('Nothing to click.');
  }
  act(() => {
    (element as HTMLElement).click();
  });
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

function press(element: Element, key: string, options: KeyboardEventInit = {}) {
  act(() => {
    element.dispatchEvent(
      new KeyboardEvent('keydown', { key, bubbles: true, ...options })
    );
  });
}

function buttonByText(text: string, scope: ParentNode = document): HTMLElement {
  const match = Array.from(
    scope.querySelectorAll<HTMLElement>('button, [role^="menuitem"]')
  ).find(element => element.textContent?.trim() === text);
  if (!match) {
    throw new Error(`No button "${text}".`);
  }
  return match;
}

function byLabel<T extends HTMLElement>(label: string): T {
  const match = document.querySelector<T>(`[aria-label="${label}"]`);
  if (!match) {
    throw new Error(`No element labelled "${label}".`);
  }
  return match;
}

/** Runs the view change the table asked for, from `view`. */
function appliedView(
  actions: DatabaseActions,
  current: DatabaseDto,
  call = 0
): DatabaseViewDto {
  const change = vi.mocked(actions.updateView).mock.calls[call]?.[1] as
    ViewChange | undefined;
  if (!change) {
    throw new Error('No view update was requested.');
  }
  return change(current.view, current);
}

const messages = databaseMessages;

describe('DatabaseTable layout', () => {
  it('shows the Notion-like header, "Aa Name", "Add property" and "New page" without an empty-state text', () => {
    render({ database: database([STATUS]), rows: [] }, fakeActions());
    const headers = Array.from(document.querySelectorAll('th')).map(
      cell => cell.textContent
    );
    expect(headers[0]).toBe(messages.titleColumn);
    expect(headers[headers.length - 1]).toBe(messages.addProperty);
    expect(document.body.textContent).not.toContain('no rows yet');
    expect(buttonByText(messages.newPage)).toBeTruthy();
    expect(byLabel(messages.newRowLabel).textContent).toBe(messages.newRow);
    expect(byLabel(messages.viewSettings.open)).toBeTruthy();
    expect(
      byLabel<HTMLInputElement>(messages.databaseActions.rename).placeholder
    ).toBe(messages.titlePlaceholder);
  });

  it('shows computed times read-only and opens URL cells outside the app', () => {
    const actions = fakeActions();
    render(
      {
        database: database([LINK, CREATED]),
        rows: [
          row(
            'r1',
            'Site',
            { link: 'https://example.com' },
            Date.UTC(2026, 0, 2)
          )
        ]
      },
      actions
    );
    const readOnly = document.querySelector('.database-cell--read-only');
    expect(readOnly?.querySelector('input')).toBeNull();
    expect(readOnly?.textContent).toContain('2026');
    click(byLabel(messages.openLink));
    expect(actions.openLink).toHaveBeenCalledWith('https://example.com');
  });
});

describe('new row with an inline title', () => {
  const created = row('new', 'Untitled', {}, 5);

  async function startNewRow(actions: DatabaseActions) {
    render({ database: database([STATUS]), rows: [] }, actions);
    click(buttonByText(messages.newPage));
    await flush();
    render({ database: database([STATUS]), rows: [created] }, actions);
    return byLabel<HTMLInputElement>(messages.rowTitleLabel);
  }

  it('creates the row at once and focuses an empty title input; Enter saves the name', async () => {
    const actions = fakeActions({ addRow: vi.fn(async () => created) });
    const input = await startNewRow(actions);
    expect(actions.addRow).toHaveBeenCalledWith('db');
    expect(input.value).toBe('');
    expect(input.placeholder).toBe(messages.untitledRow);
    expect(document.activeElement).toBe(input);
    typeInto(input, '  Plan launch ');
    press(input, 'Enter');
    expect(actions.renameRow).toHaveBeenCalledTimes(1);
    expect(vi.mocked(actions.renameRow).mock.calls[0]?.[1]).toBe('Plan launch');
    expect(byLabel(messages.rowTitleFieldLabel('Untitled'))).toBeTruthy();
  });

  it('saves the typed name on blur', async () => {
    const actions = fakeActions({ addRow: vi.fn(async () => created) });
    const input = await startNewRow(actions);
    typeInto(input, 'Write spec');
    act(() => input.blur());
    expect(vi.mocked(actions.renameRow).mock.calls[0]?.[1]).toBe('Write spec');
  });

  it('leaves the row untitled on Escape', async () => {
    const actions = fakeActions({ addRow: vi.fn(async () => created) });
    const input = await startNewRow(actions);
    typeInto(input, 'Discarded');
    press(input, 'Escape');
    expect(actions.renameRow).not.toHaveBeenCalled();
    expect(
      document.querySelector(`[aria-label="${messages.rowTitleLabel}"]`)
    ).toBeNull();
    expect(byLabel(messages.rowTitleFieldLabel('Untitled'))).toBeTruthy();
  });

  it('the header "New" button does the same', async () => {
    const actions = fakeActions({ addRow: vi.fn(async () => created) });
    render({ database: database([STATUS]), rows: [] }, actions);
    click(byLabel(messages.newRowLabel));
    await flush();
    expect(actions.addRow).toHaveBeenCalledWith('db');
  });
});

describe('row title edited in place', () => {
  const NOTES: ColumnDto = { id: 'notes', name: 'Notes', type: 'text' };

  function renderRows(
    actions = fakeActions(),
    onOpenNote: (noteId: string) => void = vi.fn()
  ) {
    render(
      {
        database: database([NOTES, CREATED, STATUS]),
        rows: [row('a', 'Alpha', { notes: 'first' }), row('b', 'Beta')]
      },
      actions,
      { onOpenNote }
    );
    return actions;
  }

  function titleField(title: string) {
    return byLabel<HTMLInputElement>(messages.rowTitleFieldLabel(title));
  }

  it('a click on the title edits it and does not open the page', () => {
    const onOpenNote = vi.fn();
    renderRows(fakeActions(), onOpenNote);
    const field = titleField('Beta');
    expect(field.tagName).toBe('INPUT');
    expect(field.value).toBe('Beta');
    act(() => field.focus());
    click(field);
    expect(onOpenNote).not.toHaveBeenCalled();
    expect(document.activeElement).toBe(field);
  });

  it('a double click on the title opens the page', () => {
    const onOpenNote = vi.fn();
    renderRows(fakeActions(), onOpenNote);
    act(() => {
      titleField('Beta').dispatchEvent(
        new MouseEvent('dblclick', { bubbles: true })
      );
    });
    expect(onOpenNote).toHaveBeenCalledWith('b');
  });

  it('Enter renames the row through the note rename', () => {
    const actions = renderRows();
    const field = titleField('Beta');
    act(() => field.focus());
    typeInto(field, '  Beta two ');
    press(field, 'Enter');
    expect(actions.renameRow).toHaveBeenCalledTimes(1);
    expect(vi.mocked(actions.renameRow).mock.calls[0]?.[0].id).toBe('b');
    expect(vi.mocked(actions.renameRow).mock.calls[0]?.[1]).toBe('Beta two');
  });

  it('blur renames the row', () => {
    const actions = renderRows();
    const field = titleField('Alpha');
    act(() => field.focus());
    typeInto(field, 'Alpha two');
    act(() => field.blur());
    expect(vi.mocked(actions.renameRow).mock.calls[0]?.[1]).toBe('Alpha two');
  });

  it('Escape reverts the title without renaming', () => {
    const actions = renderRows();
    const field = titleField('Beta');
    act(() => field.focus());
    typeInto(field, 'Discarded');
    press(field, 'Escape');
    expect(actions.renameRow).not.toHaveBeenCalled();
    expect(field.value).toBe('Beta');
  });

  it('an empty title keeps the current one and does not rename', () => {
    const actions = renderRows();
    const field = titleField('Beta');
    act(() => field.focus());
    typeInto(field, '   ');
    press(field, 'Enter');
    expect(actions.renameRow).not.toHaveBeenCalled();
    expect(field.value).toBe('Beta');
  });

  it('shows the Untitled placeholder for a row without a title', () => {
    render(
      { database: database([STATUS]), rows: [row('u', '')] },
      fakeActions()
    );
    const field = titleField(messages.untitledRow);
    expect(field.value).toBe('');
    expect(field.placeholder).toBe(messages.untitledRow);
  });

  it('Tab moves to the next editable cell, skipping read-only ones, then to the next row', () => {
    const actions = renderRows();
    const title = titleField('Alpha');
    act(() => title.focus());
    typeInto(title, 'Alpha two');
    press(title, 'Tab');
    const notes = rowElement('a').querySelector<HTMLInputElement>(
      `[aria-label="${messages.cellLabel(NOTES.name)}"]`
    );
    expect(document.activeElement).toBe(notes);
    expect(vi.mocked(actions.renameRow).mock.calls[0]?.[1]).toBe('Alpha two');

    if (!notes) {
      throw new Error('No notes cell.');
    }
    press(notes, 'Tab');
    // The computed "Created" cell is skipped; the select cell takes focus.
    const status = document.activeElement as HTMLElement;
    expect(status.closest('td')?.dataset['cellKey']).toBe(STATUS.id);

    act(() => notes.focus());
    press(notes, 'Tab', { shiftKey: true });
    expect(document.activeElement).toBe(title);

    // The last text field of a row wraps to the next row's title.
    render(
      {
        database: database([NOTES]),
        rows: [row('a', 'Alpha', { notes: 'first' }), row('b', 'Beta')]
      },
      actions
    );
    const lastNotes = rowElement('a').querySelector<HTMLInputElement>(
      `[aria-label="${messages.cellLabel(NOTES.name)}"]`
    );
    if (!lastNotes) {
      throw new Error('No notes cell.');
    }
    act(() => lastNotes.focus());
    press(lastNotes, 'Tab');
    expect(document.activeElement).toBe(titleField('Beta'));
  });

  it('the OPEN pill and the row menu "Open" still open the page', () => {
    const onOpenNote = vi.fn();
    renderRows(fakeActions(), onOpenNote);
    click(byLabel(messages.openPillLabel('Alpha')));
    expect(onOpenNote).toHaveBeenCalledWith('a');
  });
});

describe('add property', () => {
  it('creates the column with the typed name and type, then opens its property menu', async () => {
    const before = database([STATUS]);
    const email: ColumnDto = { id: 'mail', name: 'Contact', type: 'email' };
    const after = { ...before, columns: [STATUS, email], schemaVersion: 2 };
    const actions = fakeActions({ addColumn: vi.fn(async () => after) });
    render({ database: before, rows: [] }, actions);

    click(buttonByText(messages.addProperty));
    const name = byLabel<HTMLInputElement>(messages.newProperty.nameLabel);
    expect(document.activeElement).toBe(name);
    expect(name.placeholder).toBe(messages.newProperty.namePlaceholder);
    const typeButtons = document.querySelectorAll(
      '.database-add-property__type'
    );
    expect(typeButtons).toHaveLength(10);

    typeInto(name, 'Contact');
    click(buttonByText('Email'));
    await flush();
    expect(actions.addColumn).toHaveBeenCalledWith(
      before,
      { name: 'Contact', type: 'email', options: undefined },
      undefined
    );
    render({ database: after, rows: [] }, actions);
    const nameField = byLabel<HTMLInputElement>(messages.propertyName);
    expect(nameField.value).toBe('Contact');
    expect(document.activeElement).toBe(nameField);
  });

  it("uses the type's label when the name is empty and filters types by search", async () => {
    const actions = fakeActions();
    render({ database: database([]), rows: [] }, actions);
    click(buttonByText(messages.addProperty));
    typeInto(
      byLabel<HTMLInputElement>(messages.newProperty.searchLabel),
      'pho'
    );
    expect(
      document.querySelectorAll('.database-add-property__type')
    ).toHaveLength(1);
    click(buttonByText('Phone'));
    await flush();
    expect(vi.mocked(actions.addColumn).mock.calls[0]?.[1]).toEqual({
      name: 'Phone',
      type: 'phone',
      options: undefined
    });
  });
});

describe('property menu', () => {
  function openMenu(
    actions: DatabaseActions,
    current = database([STATUS, LINK])
  ) {
    render({ database: current, rows: [] }, actions);
    click(byLabel(messages.propertyMenu('Website')));
  }

  it('lists the actions in Notion order and hides "Edit property" for non-select types', () => {
    openMenu(fakeActions());
    const labels = Array.from(
      document.querySelectorAll('[role="menu"] [role^="menuitem"]')
    ).map(item => item.textContent?.trim());
    expect(labels).toEqual([
      messages.propertyActions.changeType,
      messages.propertyActions.sortAscending,
      messages.propertyActions.sortDescending,
      messages.propertyActions.hide,
      messages.propertyActions.insertLeft,
      messages.propertyActions.insertRight,
      messages.propertyActions.duplicate,
      messages.propertyActions.delete
    ]);
    expect(document.activeElement).toBe(byLabel(messages.propertyName));
  });

  it('renames from the name field on Enter', () => {
    const actions = fakeActions();
    openMenu(actions);
    const field = byLabel<HTMLInputElement>(messages.propertyName);
    typeInto(field, 'Homepage');
    press(field, 'Enter');
    expect(actions.renameColumn).toHaveBeenCalledWith(
      expect.objectContaining({ id: 'db' }),
      LINK,
      'Homepage'
    );
  });

  it('inserts, duplicates and deletes next to the column', async () => {
    const actions = fakeActions();
    openMenu(actions);
    click(buttonByText(messages.propertyActions.insertLeft));
    await flush();
    expect(actions.addColumn).toHaveBeenLastCalledWith(
      expect.objectContaining({ id: 'db' }),
      { name: 'Text', type: 'text' },
      1
    );
    click(byLabel(messages.propertyMenu('Website')));
    click(buttonByText(messages.propertyActions.duplicate));
    await flush();
    expect(actions.addColumn).toHaveBeenLastCalledWith(
      expect.objectContaining({ id: 'db' }),
      { name: 'Website copy', type: 'url', options: undefined },
      2
    );
    click(byLabel(messages.propertyMenu('Website')));
    click(buttonByText(messages.propertyActions.delete));
    expect(actions.deleteColumn).toHaveBeenCalledWith(
      expect.objectContaining({ id: 'db' }),
      LINK
    );
  });

  it('changes the type from the submenu, with the current type checked', () => {
    const actions = fakeActions();
    openMenu(actions);
    click(buttonByText(messages.propertyActions.changeType));
    const current = Array.from(
      document.querySelectorAll('[role="menuitemradio"]')
    ).find(item => item.textContent?.trim() === 'URL');
    expect(current?.getAttribute('aria-checked')).toBe('true');
    click(buttonByText('Email'));
    expect(actions.changeColumnType).toHaveBeenCalledWith(
      expect.objectContaining({ id: 'db' }),
      LINK,
      'email',
      undefined
    );
  });

  it('sorts and hides through the view', () => {
    const current = database([STATUS, LINK]);
    const actions = fakeActions();
    openMenu(actions, current);
    click(buttonByText(messages.propertyActions.sortDescending));
    expect(appliedView(actions, current).sort).toEqual({
      key: 'link',
      direction: 'descending'
    });
    click(byLabel(messages.propertyMenu('Website')));
    click(buttonByText(messages.propertyActions.hide));
    expect(appliedView(actions, current, 1).hiddenColumnIds).toEqual(['link']);
  });

  it('offers "Edit property" for select columns', () => {
    render({ database: database([STATUS]), rows: [] }, fakeActions());
    click(byLabel(messages.propertyMenu('Status')));
    click(buttonByText(messages.propertyActions.edit));
    expect(byLabel(messages.optionsPanel.dialog('Status'))).toBeTruthy();
  });

  it('wires the option list of "Edit property" to the option actions', () => {
    const colored: ColumnDto = { ...STATUS, optionColors: { Done: 'green' } };
    const current = database([colored]);
    const actions = fakeActions();
    render({ database: current, rows: [] }, actions);
    click(byLabel(messages.propertyMenu('Status')));
    click(buttonByText(messages.propertyActions.edit));
    const doneColor = byLabel(
      messages.optionsPanel.optionColor('Done', messages.optionColors.green)
    );
    expect(doneColor.getAttribute('data-color')).toBe('green');

    const add = byLabel<HTMLInputElement>(messages.optionsPanel.newOptionLabel);
    typeInto(add, 'Blocked');
    click(buttonByText(messages.optionsPanel.addOption));
    expect(actions.createOption).toHaveBeenCalledWith(
      current,
      colored,
      'Blocked',
      'yellow'
    );

    typeInto(add, 'done');
    click(buttonByText(messages.optionsPanel.addOption));
    expect(actions.createOption).toHaveBeenCalledTimes(1);
    expect(actions.reportNotice).toHaveBeenCalledWith(
      messages.optionNameProblems.duplicate
    );

    click(doneColor);
    click(buttonByText(messages.optionColors.purple));
    expect(actions.recolorOption).toHaveBeenCalledWith(
      current,
      colored,
      'Done',
      'purple'
    );
    click(buttonByText(messages.selectPicker.deleteOption));
    expect(actions.deleteOption).toHaveBeenCalledWith(current, colored, 'Done');

    click(buttonByText(messages.optionsPanel.done));
    expect(() => byLabel(messages.optionsPanel.dialog('Status'))).toThrow();
  });
});

describe('view: sort, hide and show', () => {
  it('orders rows by the view sort and marks the sorted header', () => {
    const sorted = database([STATUS], {
      hiddenColumnIds: [],
      sort: { key: 'title', direction: 'descending' },
      columnWidths: {}
    });
    render(
      {
        database: sorted,
        rows: [row('a', 'Alpha', {}, 1), row('b', 'Beta', {}, 2)]
      },
      fakeActions()
    );
    const titles = Array.from(
      document.querySelectorAll<HTMLInputElement>('.database-row-title')
    ).map(field => field.value);
    expect(titles).toEqual(['Beta', 'Alpha']);
    expect(document.querySelector('th')?.getAttribute('aria-sort')).toBe(
      'descending'
    );
  });

  it('keeps the manual (backend) order without a sort', () => {
    render(
      {
        database: database([STATUS]),
        rows: [row('b', 'Beta', {}, 1), row('a', 'Alpha', {}, 2)]
      },
      fakeActions()
    );
    const titles = Array.from(
      document.querySelectorAll<HTMLInputElement>('.database-row-title')
    ).map(field => field.value);
    expect(titles).toEqual(['Beta', 'Alpha']);
  });

  it('leaves hidden columns out of the table', () => {
    render(
      {
        database: database([STATUS, LINK], {
          hiddenColumnIds: ['status'],
          sort: null,
          columnWidths: {}
        }),
        rows: [row('a', 'Alpha', { status: 'Todo' })]
      },
      fakeActions()
    );
    const headers = Array.from(document.querySelectorAll('th')).map(
      cell => cell.textContent
    );
    expect(headers).toEqual([
      messages.titleColumn,
      'Website',
      messages.addProperty
    ]);
  });

  it('hides and shows properties from Property visibility; the title stays shown', () => {
    const current = database([STATUS, LINK], {
      hiddenColumnIds: ['status'],
      sort: null,
      columnWidths: {}
    });
    const actions = fakeActions();
    render({ database: current, rows: [] }, actions);
    click(byLabel(messages.viewSettings.open));
    click(buttonByText(`${messages.viewSettings.propertyVisibility}2`));
    const titleToggle = byLabel<HTMLButtonElement>(
      messages.viewSettings.titleAlwaysShown(messages.titleColumn)
    );
    expect(titleToggle.disabled).toBe(true);
    click(byLabel(messages.viewSettings.hideProperty('Website')));
    expect(appliedView(actions, current).hiddenColumnIds).toEqual([
      'status',
      'link'
    ]);
    click(byLabel(messages.viewSettings.showProperty('Status')));
    expect(appliedView(actions, current, 1).hiddenColumnIds).toEqual([]);
    click(buttonByText(messages.viewSettings.showAll));
    expect(appliedView(actions, current, 2).hiddenColumnIds).toEqual([]);
    click(buttonByText(messages.viewSettings.hideAll));
    expect(appliedView(actions, current, 3).hiddenColumnIds).toEqual([
      'status',
      'link'
    ]);
  });

  it('reorders properties with Alt+Arrow on the drag handle', () => {
    const actions = fakeActions();
    render({ database: database([STATUS, LINK]), rows: [] }, actions);
    click(byLabel(messages.viewSettings.open));
    click(buttonByText(`${messages.viewSettings.propertyVisibility}3`));
    press(
      byLabel(messages.viewSettings.reorderProperty('Website')),
      'ArrowUp',
      {
        altKey: true
      }
    );
    expect(actions.reorderColumns).toHaveBeenCalledWith(
      expect.objectContaining({ id: 'db' }),
      ['link', 'status']
    );
  });

  it('sets and clears the sort from the Sort page', () => {
    const current = database([STATUS, LINK]);
    const actions = fakeActions();
    render({ database: current, rows: [] }, actions);
    click(byLabel(messages.viewSettings.open));
    click(
      buttonByText(
        `${messages.viewSettings.sort}${messages.viewSettings.sortSummaryNone}`
      )
    );
    const select = document.querySelector<HTMLSelectElement>(
      '.database-sort select'
    );
    if (!select) {
      throw new Error('No sort select.');
    }
    act(() => {
      select.value = 'status';
      select.dispatchEvent(new Event('change', { bubbles: true }));
    });
    expect(appliedView(actions, current).sort).toEqual({
      key: 'status',
      direction: 'ascending'
    });
  });

  it('opens a property menu from Edit properties', () => {
    const actions = fakeActions();
    render({ database: database([STATUS, LINK]), rows: [] }, actions);
    click(byLabel(messages.viewSettings.open));
    click(buttonByText(messages.viewSettings.editProperties));
    click(buttonByText('Website'));
    expect(byLabel<HTMLInputElement>(messages.propertyName).value).toBe(
      'Website'
    );
    click(buttonByText(messages.propertyActions.hide));
    expect(actions.updateView).toHaveBeenCalledTimes(1);
  });
});

function pointer(
  element: Element,
  type: string,
  clientX: number,
  pointerId = 1
) {
  act(() => {
    element.dispatchEvent(
      new PointerEvent(type, {
        bubbles: true,
        cancelable: true,
        clientX,
        pointerId,
        button: 0
      })
    );
  });
}

function columnWidths(): string[] {
  return Array.from(
    document.querySelectorAll<HTMLTableColElement>('.database-table col')
  ).map(col => col.style.width);
}

describe('column resize', () => {
  it('resizes live while dragging and writes the view once on pointer up', async () => {
    const current = database([STATUS, LINK]);
    const actions = fakeActions();
    render({ database: current, rows: [] }, actions);
    expect(columnWidths()).toEqual(['280px', '200px', '200px', '']);
    const handle = byLabel(messages.resizeColumn('Status'));
    expect(handle.getAttribute('role')).toBe('separator');

    pointer(handle, 'pointerdown', 500);
    pointer(handle, 'pointermove', 540);
    pointer(handle, 'pointermove', 580);
    expect(columnWidths()[1]).toBe('280px');
    expect(actions.updateView).not.toHaveBeenCalled();
    // Never narrower than the minimum.
    pointer(handle, 'pointermove', 0);
    expect(columnWidths()[1]).toBe('100px');
    pointer(handle, 'pointermove', 560);
    pointer(handle, 'pointerup', 560);
    await flush();

    expect(actions.updateView).toHaveBeenCalledTimes(1);
    expect(appliedView(actions, current).columnWidths).toEqual({
      status: 260
    });
    expect(appliedView(actions, current).hiddenColumnIds).toEqual([]);
  });

  it('resizes the title column under its own key', () => {
    const current = database([STATUS]);
    const actions = fakeActions();
    render({ database: current, rows: [] }, actions);
    const handle = byLabel(messages.resizeColumn(messages.titleColumn));
    pointer(handle, 'pointerdown', 100);
    pointer(handle, 'pointermove', 140);
    pointer(handle, 'pointerup', 140);
    expect(appliedView(actions, current).columnWidths).toEqual({ title: 320 });
  });

  it('shows stored widths and resets a column on double-click', () => {
    const current = database([STATUS, LINK], {
      hiddenColumnIds: [],
      sort: null,
      columnWidths: { title: 320, link: 150 }
    });
    const actions = fakeActions();
    render({ database: current, rows: [] }, actions);
    expect(columnWidths()).toEqual(['320px', '200px', '150px', '']);

    const handle = byLabel(messages.resizeColumn('Website'));
    act(() => {
      handle.dispatchEvent(new MouseEvent('dblclick', { bubbles: true }));
    });
    expect(actions.updateView).toHaveBeenCalledTimes(1);
    expect(appliedView(actions, current).columnWidths).toEqual({ title: 320 });

    // A column at its default width has nothing to reset.
    act(() => {
      byLabel(messages.resizeColumn('Status')).dispatchEvent(
        new MouseEvent('dblclick', { bubbles: true })
      );
    });
    expect(actions.updateView).toHaveBeenCalledTimes(1);
  });

  it('places one grip per column boundary over the whole table, not only the header', () => {
    render(
      { database: database([STATUS, LINK]), rows: [row('r1', 'Task')] },
      fakeActions()
    );
    const grip = byLabel(messages.resizeColumn('Status'));
    expect(grip.closest('thead')).toBeNull();
    expect(grip.closest('.database-table__resize-layer')).toBeTruthy();
    const slots = Array.from(
      document.querySelectorAll<HTMLElement>('.database-table__resize-slot')
    ).map(slot => slot.style.left);
    expect(slots).toEqual(['280px', '480px', '680px']);
  });

  it('gives the block its full table width so the note editor can widen it', () => {
    const current = database([STATUS, LINK]);
    render({ database: current, rows: [row('r1', 'Task')] }, fakeActions());
    const block = document.querySelector<HTMLElement>('.database-block');
    const tableWidth = () =>
      block?.style.getPropertyValue('--database-table-width');
    // Title 280 + two columns of 200 + the "Add property" column (160).
    expect(tableWidth()).toBe('840px');
    expect(
      document.querySelector<HTMLElement>('.database-table')?.style.width
    ).toBe('840px');

    // The width follows a live resize, so the block grows while dragging.
    const handle = byLabel(messages.resizeColumn('Status'));
    pointer(handle, 'pointerdown', 500);
    pointer(handle, 'pointermove', 600);
    expect(tableWidth()).toBe('940px');
    pointer(handle, 'pointerup', 600);
  });

  it('writes nothing for a click without a drag', () => {
    const actions = fakeActions();
    render({ database: database([STATUS]), rows: [] }, actions);
    const handle = byLabel(messages.resizeColumn('Status'));
    pointer(handle, 'pointerdown', 300);
    pointer(handle, 'pointerup', 300);
    expect(actions.updateView).not.toHaveBeenCalled();
  });
});

describe('select cells', () => {
  function pickerField(): HTMLInputElement {
    return byLabel<HTMLInputElement>(messages.selectPicker.searchLabel);
  }

  it('shows the value as a colored pill and sets another option from the picker', () => {
    const colored: ColumnDto = {
      ...STATUS,
      optionColors: { Todo: 'default', Done: 'green' }
    };
    const task = row('r1', 'Task', { status: 'Done' });
    const actions = fakeActions();
    render({ database: database([colored]), rows: [task] }, actions);
    const cell = byLabel(messages.cellLabel('Status'));
    expect(cell.querySelector('.select-option-pill')?.textContent).toBe('Done');
    expect(
      cell.querySelector('.select-option-pill')?.getAttribute('data-color')
    ).toBe('green');
    click(cell);
    press(pickerField(), 'Enter');
    expect(actions.setCell).toHaveBeenCalledWith(task, colored, 'Todo');
  });

  it('creates a typed option and then selects it in the row', async () => {
    const task = row('r1', 'Task');
    const actions = fakeActions();
    const current = database([STATUS]);
    render({ database: current, rows: [task] }, actions);
    click(byLabel(messages.cellLabel('Status')));
    typeInto(pickerField(), 'Blocked');
    press(pickerField(), 'Enter');
    await flush();
    expect(actions.createOption).toHaveBeenCalledWith(
      current,
      STATUS,
      'Blocked',
      'yellow'
    );
    expect(actions.setCell).toHaveBeenCalledWith(task, STATUS, 'Blocked');
  });

  it('routes option edits to the actions and "Edit property" to the options editor', () => {
    const task = row('r1', 'Task');
    const actions = fakeActions();
    const current = database([STATUS]);
    render({ database: current, rows: [task] }, actions);
    click(byLabel(messages.cellLabel('Status')));
    click(byLabel(messages.selectPicker.optionMenu('Todo')));
    click(buttonByText(messages.optionColors.purple));
    expect(actions.recolorOption).toHaveBeenCalledWith(
      current,
      STATUS,
      'Todo',
      'purple'
    );
    click(buttonByText(messages.selectPicker.deleteOption));
    expect(actions.deleteOption).toHaveBeenCalledWith(current, STATUS, 'Todo');
    click(buttonByText(messages.selectPicker.editProperty));
    expect(byLabel(messages.optionsPanel.dialog('Status'))).toBeTruthy();
  });
});

const SORTED_VIEW: DatabaseViewDto = {
  hiddenColumnIds: [],
  sort: { key: 'title', direction: 'ascending' },
  columnWidths: {}
};

function threeRows(): DatabaseRowDto[] {
  return [row('a', 'Alpha'), row('b', 'Beta'), row('c', 'Gamma')];
}

function rowElement(id: string): HTMLElement {
  const match = document.querySelector<HTMLElement>(`tr[data-row-id="${id}"]`);
  if (!match) {
    throw new Error(`No row "${id}".`);
  }
  return match;
}

function handleOf(title: string): HTMLButtonElement {
  return byLabel<HTMLButtonElement>(messages.rowGutter.handle(title));
}

function clickWith(element: Element, init: MouseEventInit) {
  act(() => {
    element.dispatchEvent(
      new MouseEvent('click', { bubbles: true, cancelable: true, ...init })
    );
  });
}

function pointerAt(
  target: EventTarget,
  type: string,
  clientX: number,
  clientY: number
) {
  act(() => {
    target.dispatchEvent(
      new PointerEvent(type, {
        bubbles: true,
        cancelable: true,
        clientX,
        clientY,
        pointerId: 1,
        button: 0
      })
    );
  });
}

function menuItemTexts(): string[] {
  return Array.from(
    document.querySelectorAll<HTMLElement>('[role^="menuitem"]')
  ).map(item => item.textContent?.trim() ?? '');
}

async function settleTimers() {
  await act(async () => {
    await new Promise(resolve => window.setTimeout(resolve, 0));
  });
}

function menuItem(text: string): HTMLElement {
  const match = Array.from(
    document.querySelectorAll<HTMLElement>('[role^="menuitem"]')
  ).find(item => item.textContent?.trim() === text);
  if (!match) {
    throw new Error(`No menu item "${text}".`);
  }
  return match;
}

describe('row gutter', () => {
  it('puts "+" and the handle left of each row without changing the column grid', () => {
    render({ database: database([STATUS]), rows: threeRows() }, fakeActions());
    const add = byLabel(messages.rowGutter.add('Alpha'));
    expect(add.getAttribute('title')).toBe(messages.rowGutter.addHint);
    expect(add.closest('.database-table__gutter')).toBeTruthy();
    expect(handleOf('Alpha').getAttribute('aria-haspopup')).toBe('menu');
    // Same columns as before: title, Status, the trailing column.
    expect(columnWidths()).toEqual(['280px', '200px', '']);
    expect(rowElement('a').querySelectorAll('td')).toHaveLength(3);
    expect(document.querySelector('.database-table__control')).toBeNull();
    expect(
      rowElement('a').querySelector('.database-table__row-icon')
    ).toBeTruthy();
  });

  it('"+" adds a page below, Option-click above, and focuses its title', async () => {
    const created = row('new', '', {}, 9);
    const actions = fakeActions({ addRow: vi.fn(async () => created) });
    render({ database: database([STATUS]), rows: threeRows() }, actions);

    click(byLabel(messages.rowGutter.add('Beta')));
    await flush();
    expect(actions.addRow).toHaveBeenLastCalledWith('db', {
      noteId: 'b',
      placement: 'after'
    });
    clickWith(byLabel(messages.rowGutter.add('Beta')), { altKey: true });
    await flush();
    expect(actions.addRow).toHaveBeenLastCalledWith('db', {
      noteId: 'b',
      placement: 'before'
    });

    render(
      { database: database([STATUS]), rows: [...threeRows(), created] },
      actions
    );
    expect(document.activeElement).toBe(byLabel(messages.rowTitleLabel));
  });

  it('moves a row one step with Alt+ArrowDown/Up on the handle', () => {
    const actions = fakeActions();
    const rows = threeRows();
    render({ database: database([STATUS]), rows }, actions);
    press(handleOf('Alpha'), 'ArrowDown', { altKey: true });
    expect(actions.reorderRow).toHaveBeenCalledWith('db', rows[0], {
      noteId: 'b',
      placement: 'after'
    });
    press(handleOf('Gamma'), 'ArrowUp', { altKey: true });
    expect(actions.reorderRow).toHaveBeenLastCalledWith('db', rows[2], {
      noteId: 'b',
      placement: 'before'
    });
    // Already first: nothing to do. A plain arrow is not a move.
    press(handleOf('Alpha'), 'ArrowUp', { altKey: true });
    press(handleOf('Beta'), 'ArrowDown');
    expect(actions.reorderRow).toHaveBeenCalledTimes(2);
  });

  it('drags a row by its handle, shows the drop line and saves once on drop', async () => {
    const actions = fakeActions();
    const rows = threeRows();
    render({ database: database([STATUS]), rows }, actions);

    pointerAt(handleOf('Alpha'), 'pointerdown', 0, 0);
    pointerAt(rowElement('c'), 'pointermove', 0, 10);
    expect(rowElement('a').dataset.dragging).toBe('true');
    expect(rowElement('c').dataset.drop).toBe('after');
    pointerAt(rowElement('c'), 'pointermove', 0, 12);
    expect(actions.reorderRow).not.toHaveBeenCalled();
    pointerAt(rowElement('c'), 'pointerup', 0, 12);
    await flush();

    expect(actions.reorderRow).toHaveBeenCalledTimes(1);
    expect(actions.reorderRow).toHaveBeenCalledWith('db', rows[0], {
      noteId: 'c',
      placement: 'after'
    });
    expect(rowElement('c').dataset.drop).toBeUndefined();
    // The click that ends a drag does not open the menu.
    click(handleOf('Alpha'));
    expect(menuItemTexts()).toEqual([]);
  });

  it('saves nothing for a drop on the slot the row already holds', () => {
    const actions = fakeActions();
    render({ database: database([STATUS]), rows: threeRows() }, actions);
    pointerAt(handleOf('Beta'), 'pointerdown', 0, 0);
    pointerAt(rowElement('a'), 'pointermove', 0, 10);
    pointerAt(rowElement('a'), 'pointerup', 0, 10);
    expect(actions.reorderRow).not.toHaveBeenCalled();
  });

  it('under a sort, "+" appends and reordering is refused with a hint', async () => {
    const actions = fakeActions();
    render(
      { database: database([STATUS], SORTED_VIEW), rows: threeRows() },
      actions
    );
    expect(handleOf('Alpha').getAttribute('title')).toBe(
      messages.rowGutter.handleSortedHint
    );
    click(byLabel(messages.rowGutter.add('Alpha')));
    await flush();
    expect(actions.addRow).toHaveBeenCalledWith('db', undefined);

    press(handleOf('Alpha'), 'ArrowDown', { altKey: true });
    pointerAt(handleOf('Beta'), 'pointerdown', 0, 0);
    pointerAt(rowElement('c'), 'pointermove', 0, 20);
    pointerAt(rowElement('c'), 'pointerup', 0, 20);
    expect(actions.reorderRow).not.toHaveBeenCalled();
    expect(actions.reportNotice).toHaveBeenCalledTimes(2);
    expect(actions.reportNotice).toHaveBeenCalledWith(
      messages.reorderDisabledBySort
    );
  });

  it('opens the row from the OPEN pill at the end of the title', () => {
    const onOpenNote = vi.fn();
    render({ database: database([STATUS]), rows: threeRows() }, fakeActions(), {
      onOpenNote
    });
    const pill = byLabel(messages.openPillLabel('Beta'));
    expect(pill.textContent).toBe(messages.openPill);
    expect(pill.closest('.database-table__title-cell')).toBeTruthy();
    click(pill);
    expect(onOpenNote).toHaveBeenCalledWith('b');
  });
});

describe('row menu', () => {
  function openMenu(title: string) {
    click(handleOf(title));
  }

  it('lists the actions in Notion order, with search and a last-edited footer', () => {
    render({ database: database([STATUS]), rows: threeRows() }, fakeActions());
    openMenu('Alpha');
    expect(handleOf('Alpha').getAttribute('aria-expanded')).toBe('true');
    expect(menuItemTexts()).toEqual([
      messages.rowActions.addToFavorites,
      messages.rowActions.editProperty,
      messages.rowActions.open,
      messages.rowActions.copyLink,
      messages.rowActions.duplicate,
      messages.rowActions.moveTo,
      messages.rowActions.unlink,
      messages.rowActions.delete
    ]);
    expect(byLabel(messages.rowMenuSearch.label)).toBeTruthy();
    expect(
      document.querySelector('.database-row-menu__footer')?.textContent
    ).toContain('Last edited');
  });

  it('runs Favorites, Open, Duplicate, Unlink and Move to on the row', () => {
    const actions = fakeActions();
    const onOpenNote = vi.fn();
    const pinned = { ...row('a', 'Alpha'), pinnedAt: 5 };
    render(
      { database: database([STATUS]), rows: [pinned, row('b', 'Beta')] },
      actions,
      { moveTargets: [{ id: 'other', name: 'Archive' }], onOpenNote }
    );

    openMenu('Alpha');
    click(buttonByText(messages.rowActions.removeFromFavorites));
    expect(actions.setFavorite).toHaveBeenCalledWith(pinned, false);
    openMenu('Beta');
    click(buttonByText(messages.rowActions.addToFavorites));
    expect(vi.mocked(actions.setFavorite).mock.calls[1]?.[1]).toBe(true);

    openMenu('Alpha');
    click(menuItem(messages.rowActions.open));
    expect(onOpenNote).toHaveBeenCalledWith('a');
    openMenu('Alpha');
    click(buttonByText(messages.rowActions.duplicate));
    expect(actions.duplicateRows).toHaveBeenCalledWith('db', [pinned]);
    openMenu('Alpha');
    click(buttonByText(messages.rowActions.unlink));
    expect(actions.unlinkRow).toHaveBeenCalledWith(pinned);
    openMenu('Alpha');
    click(buttonByText(messages.rowActions.moveTo));
    click(buttonByText('Archive'));
    expect(actions.moveRow).toHaveBeenCalledWith(pinned, 'other');
  });

  it('copies the wiki link of the row', async () => {
    const writeText = vi.fn(async () => undefined);
    vi.stubGlobal('navigator', { ...navigator, clipboard: { writeText } });
    try {
      render(
        { database: database([STATUS]), rows: threeRows() },
        fakeActions()
      );
      openMenu('Beta');
      click(buttonByText(messages.rowActions.copyLink));
      await flush();
      expect(writeText).toHaveBeenCalledWith('[[Beta]]');
      expect(document.querySelector('[role="status"]')?.textContent).toBe(
        messages.copyStatus.copied
      );
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it('deletes the row only after the confirmation', () => {
    const actions = fakeActions();
    const rows = threeRows();
    render({ database: database([STATUS]), rows }, actions);
    openMenu('Gamma');
    click(buttonByText(messages.rowActions.delete));
    expect(actions.deleteRows).not.toHaveBeenCalled();
    expect(document.body.textContent).toContain(
      messages.deleteRowsConfirm.title(1)
    );
    click(buttonByText(messages.deleteRowsConfirm.confirm));
    expect(actions.deleteRows).toHaveBeenCalledWith('db', [rows[2]]);
  });

  it('"Edit property" lists the writable cells and moves focus into one', async () => {
    render(
      { database: database([STATUS, LINK, CREATED]), rows: threeRows() },
      fakeActions()
    );
    openMenu('Beta');
    click(buttonByText(messages.rowActions.editProperty));
    const texts = menuItemTexts();
    expect(texts).toContain('Website');
    expect(texts).toContain('Status');
    expect(texts).not.toContain('Created');
    click(menuItem('Website'));
    await settleTimers();
    const focused = document.activeElement;
    expect(focused?.closest('td')?.dataset.cellKey).toBe('link');
    expect(focused?.closest('tr')?.dataset.rowId).toBe('b');
  });

  it('filters the actions from the search field', () => {
    render({ database: database([STATUS]), rows: threeRows() }, fakeActions());
    openMenu('Alpha');
    typeInto(byLabel<HTMLInputElement>(messages.rowMenuSearch.label), 'dup');
    expect(menuItemTexts()).toEqual([messages.rowActions.duplicate]);
  });
});

describe('row selection', () => {
  function checkboxOf(title: string): HTMLInputElement {
    return byLabel<HTMLInputElement>(messages.rowGutter.select(title));
  }

  function selectAll(): HTMLInputElement {
    return byLabel<HTMLInputElement>(messages.rowGutter.selectAll);
  }

  function selectedIds(): string[] {
    return Array.from(
      document.querySelectorAll<HTMLElement>('tr[data-selected="true"]')
    ).map(element => element.dataset.rowId ?? '');
  }

  function toolbar(): HTMLElement | null {
    return document.querySelector('[role="toolbar"]');
  }

  it('selects rows with their checkboxes and tints them', () => {
    render({ database: database([STATUS]), rows: threeRows() }, fakeActions());
    expect(toolbar()).toBeNull();
    click(checkboxOf('Beta'));
    expect(selectedIds()).toEqual(['b']);
    expect(checkboxOf('Beta').checked).toBe(true);
    expect(toolbar()?.textContent).toContain(messages.selection.count(1));
    click(checkboxOf('Beta'));
    expect(selectedIds()).toEqual([]);
    expect(toolbar()).toBeNull();
  });

  it('selects a range with Shift-click', () => {
    render({ database: database([STATUS]), rows: threeRows() }, fakeActions());
    click(checkboxOf('Gamma'));
    clickWith(checkboxOf('Alpha'), { shiftKey: true });
    expect(selectedIds()).toEqual(['a', 'b', 'c']);
    expect(toolbar()?.textContent).toContain(messages.selection.count(3));
  });

  it('selects all from the header, indeterminate while only some are selected', () => {
    render({ database: database([STATUS]), rows: threeRows() }, fakeActions());
    expect(selectAll().closest('th')).toBeTruthy();
    click(checkboxOf('Alpha'));
    expect(selectAll().indeterminate).toBe(true);
    expect(selectAll().checked).toBe(false);
    click(selectAll());
    expect(selectedIds()).toEqual(['a', 'b', 'c']);
    expect(selectAll().indeterminate).toBe(false);
    expect(selectAll().checked).toBe(true);
    click(selectAll());
    expect(selectedIds()).toEqual([]);
  });

  it('clears the selection on Escape', () => {
    render({ database: database([STATUS]), rows: threeRows() }, fakeActions());
    click(checkboxOf('Alpha'));
    click(checkboxOf('Beta'));
    press(checkboxOf('Beta'), 'Escape');
    expect(selectedIds()).toEqual([]);
  });

  it('deletes the selected rows after the confirmation', () => {
    const actions = fakeActions();
    const rows = threeRows();
    render({ database: database([STATUS]), rows }, actions);
    click(checkboxOf('Alpha'));
    click(checkboxOf('Gamma'));
    click(byLabel(messages.selection.delete));
    expect(actions.deleteRows).not.toHaveBeenCalled();
    expect(document.body.textContent).toContain(
      messages.deleteRowsConfirm.title(2)
    );
    click(buttonByText(messages.deleteRowsConfirm.confirm));
    expect(actions.deleteRows).toHaveBeenCalledWith('db', [rows[0], rows[2]]);
    expect(selectedIds()).toEqual([]);
  });

  it('duplicates, moves and unlinks the selection from the "⋯" menu', () => {
    const actions = fakeActions();
    const rows = threeRows();
    render({ database: database([STATUS]), rows }, actions, {
      moveTargets: [{ id: 'other', name: 'Archive' }]
    });

    click(checkboxOf('Alpha'));
    click(checkboxOf('Beta'));
    click(byLabel(messages.selection.more));
    click(menuItem(messages.rowActions.duplicate));
    expect(actions.duplicateRows).toHaveBeenCalledWith('db', [
      rows[0],
      rows[1]
    ]);
    expect(selectedIds()).toEqual([]);

    click(checkboxOf('Gamma'));
    click(byLabel(messages.selection.more));
    click(menuItem(messages.rowActions.moveTo));
    click(menuItem('Archive'));
    expect(actions.moveRows).toHaveBeenCalledWith([rows[2]], 'other');

    click(checkboxOf('Beta'));
    click(byLabel(messages.selection.more));
    click(menuItem(messages.rowActions.unlink));
    expect(actions.unlinkRows).toHaveBeenCalledWith([rows[1]]);
    expect(toolbar()).toBeNull();
  });
});
