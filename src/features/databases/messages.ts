import { COLUMN_TYPES } from './model/column-value';
import {
  MAX_OPTION_NAME_CHARS,
  MAX_SELECT_OPTIONS,
  OPTION_NAME_PROBLEMS
} from './model/select-options';
import type { OptionNameProblem } from './model/select-options';

export const databaseMessages = {
  defaultName: 'Database',
  defaultColumns: {
    name: 'Name',
    status: 'Status',
    statusOptions: ['Not started', 'In progress', 'Done']
  },
  untitledRow: 'Untitled',
  loading: 'Loading database…',
  missing: 'This database no longer exists.',
  loadFailed: 'The database could not be loaded.',
  unknownBlock: 'Unknown database. The source is shown below.',
  conflict: 'This database was changed elsewhere. It has been reloaded.',
  invalidValue: 'That value does not fit this column.',
  invalidCell: 'Value does not fit this column',
  openLinkFailed: 'The link could not be opened.',
  /** Header of the title column (it is not a property). */
  titleColumn: 'Name',
  titlePlaceholder: 'New database',
  newRow: 'New',
  newRowLabel: 'New page',
  newPage: 'New page',
  rowTitleLabel: 'Page title',
  rowTitleFieldLabel: (title: string) => `Page title: ${title}`,
  addProperty: 'Add property',
  newProperty: {
    dialog: 'New property',
    namePlaceholder: 'Type property name…',
    nameLabel: 'Property name',
    searchPlaceholder: 'Select type',
    searchLabel: 'Search property types',
    noTypes: 'No matching type'
  },
  /** Suffix of a duplicated property's name. */
  duplicateSuffix: ' copy',
  propertyMenu: (name: string) => `Property ${name}`,
  propertyName: 'Property name',
  propertyActions: {
    edit: 'Edit property',
    changeType: 'Change type',
    sortAscending: 'Sort ascending',
    sortDescending: 'Sort descending',
    hide: 'Hide',
    show: 'Show',
    insertLeft: 'Insert left',
    insertRight: 'Insert right',
    duplicate: 'Duplicate property',
    delete: 'Delete property'
  },
  resizeColumn: (name: string) =>
    `Resize ${name}. Drag or use the arrow keys; double-click to reset.`,
  sortedAscending: (name: string) => `${name}, sorted ascending`,
  sortedDescending: (name: string) => `${name}, sorted descending`,
  /** Why a typed option name was refused (shown as a notice). */
  optionNameProblems: {
    empty: 'An option needs a name.',
    duplicate: 'An option with that name already exists.',
    tooLong: (max: number) =>
      `An option name can have at most ${max} characters.`,
    limit: (max: number) => `A select property can have at most ${max} options.`
  },
  bulkOptionsSkipped:
    'Some options were skipped: they were too long, repeated or over the limit.',
  /** "Edit property" of a select column: its options as a list. */
  optionsPanel: {
    dialog: (column: string) => `Options of ${column}`,
    listLabel: 'Options',
    empty: 'No options yet',
    addOption: 'Add option',
    newOptionLabel: 'New option name',
    newOptionPlaceholder: 'Type an option, or paste a list…',
    limitReached: (max: number) => `Limit of ${max} options reached`,
    optionName: (name: string) => `Name of ${name}`,
    optionColor: (name: string, color: string) => `${name}, ${color} color`,
    done: 'Done'
  },
  /** The popover that picks the value of a select cell. */
  selectPicker: {
    dialog: (column: string) => `Select ${column}`,
    searchPlaceholder: 'Search for an option…',
    searchLabel: 'Search or create an option',
    listLabel: 'Options',
    hint: 'Select an option or create one',
    create: 'Create',
    createLabel: (name: string) => `Create option ${name}`,
    clear: (name: string) => `Remove ${name}`,
    optionMenu: (name: string) => `Edit option ${name}`,
    createColorMenu: (name: string) => `Choose a color for ${name}`,
    optionName: 'Option name',
    colors: 'Colors',
    colorLabel: (color: string) => `${color} color`,
    deleteOption: 'Delete option',
    editProperty: 'Edit property'
  },
  optionColors: {
    default: 'Default',
    gray: 'Gray',
    orange: 'Orange',
    yellow: 'Yellow',
    green: 'Green',
    teal: 'Teal',
    blue: 'Blue',
    purple: 'Purple',
    pink: 'Pink',
    red: 'Red'
  },
  rowMenu: (title: string) => `Actions for ${title}`,
  rowMenuSearch: {
    placeholder: 'Search actions…',
    label: 'Search actions',
    noResults: 'No matching action'
  },
  /** The controls left of a row (Notion's hover gutter). */
  rowGutter: {
    add: (title: string) => `Add a page below ${title}`,
    addHint: 'Click to add below\nOption-click to add above',
    handle: (title: string) =>
      `Drag to move or click to open the menu for ${title}`,
    handleHint: 'Drag to move\nClick to open the menu',
    handleSortedHint: 'Remove the sort to drag rows\nClick to open the menu',
    select: (title: string) => `Select ${title}`,
    selectAll: 'Select all rows'
  },
  /** Manual reorder is off while the view sorts the rows (like Notion). */
  reorderDisabledBySort: 'Remove the sort to reorder rows by hand.',
  openPill: 'Open',
  openPillLabel: (title: string) => `Open ${title}`,
  copyStatus: {
    copied: 'Link copied',
    failed: 'The link could not be copied.'
  },
  selection: {
    count: (count: number) => `${count} selected`,
    delete: 'Delete selected rows',
    more: 'Actions for the selected rows',
    partialFailure: (failed: number, total: number) =>
      `${failed} of ${total} rows could not be changed. The database has been reloaded.`
  },
  deleteRowsConfirm: {
    title: (count: number) =>
      count === 1 ? 'Delete this page?' : `Delete ${count} pages?`,
    description:
      'Autumn has no trash: the pages and their sub-pages are deleted for good.',
    confirm: 'Delete'
  },
  rowActions: {
    pageHeading: 'Page',
    addToFavorites: 'Add to Favorites',
    removeFromFavorites: 'Remove from Favorites',
    editProperty: 'Edit property',
    noEditableProperty: 'No editable property',
    open: 'Open',
    copyLink: 'Copy link',
    duplicate: 'Duplicate',
    delete: 'Delete',
    lastEdited: (date: string) => `Last edited ${date}`,
    openAsNote: 'Open as note',
    unlink: 'Unlink from database',
    moveTo: 'Move to another database',
    /** Move-target label: the database name and the note that hosts it. */
    moveTargetLabel: (name: string, hostTitle: string) =>
      `${name} (${hostTitle})`,
    moveHeading: 'Move to',
    noTargets: 'No other database in the workspace'
  },
  databaseMenu: 'Database actions',
  databaseActions: {
    rename: 'Rename database',
    delete: 'Delete database'
  },
  databaseName: 'Database name',
  deleteConfirm: {
    title: 'Delete database?',
    description:
      'The database and its column layout will be removed. Its rows stay as pages.',
    confirm: 'Delete database'
  },
  viewSettings: {
    open: 'View settings',
    title: 'View settings',
    back: 'Back',
    propertyVisibility: 'Property visibility',
    sort: 'Sort',
    editProperties: 'Edit properties',
    searchPlaceholder: 'Search for a property…',
    searchLabel: 'Search for a property',
    shownInTable: 'Shown in table',
    hiddenInTable: 'Hidden in table',
    hideAll: 'Hide all',
    showAll: 'Show all',
    hideProperty: (name: string) => `Hide ${name}`,
    showProperty: (name: string) => `Show ${name}`,
    titleAlwaysShown: (name: string) => `${name} is always shown`,
    reorderProperty: (name: string) =>
      `Reorder ${name}. Drag, or press Alt and an arrow key to move it.`,
    noProperties: 'No properties',
    sortBy: 'Sort by',
    sortDirection: 'Direction',
    sortNone: 'None (manual order)',
    sortCreated: 'Created',
    sortAscending: 'Ascending',
    sortDescending: 'Descending',
    clearSort: 'Clear sort',
    sortSummary: (name: string) => `By ${name}`,
    sortSummaryNone: 'Manual order'
  },
  /** Keyed like `COLUMN_TYPES`; read through `columnTypeLabel`. */
  typeLabels: {
    text: 'Text',
    number: 'Number',
    select: 'Select',
    checkbox: 'Checkbox',
    date: 'Date',
    url: 'URL',
    email: 'Email',
    phone: 'Phone',
    createdTime: 'Created time',
    lastEditedTime: 'Last edited time'
  },
  unsupportedType: (type: string) => `Unsupported type (${type})`,
  openLink: 'Open link',
  checkboxLabel: (column: string) => `${column}, checked`,
  cellLabel: (column: string) => `Edit ${column}`,
  readOnlyCell: (column: string) => `${column} (read-only)`,
  datePicker: {
    dialog: (cell: string) => `${cell}: pick a date`,
    cellValue: (cell: string, date: string) => `${cell}, ${date}`,
    input: 'Date',
    inputPlaceholder: 'YYYY-MM-DD',
    today: 'Today',
    previousMonth: 'Previous month',
    nextMonth: 'Next month',
    clear: 'Clear'
  }
} as const;

type ColumnTypeLabelKey = keyof typeof databaseMessages.typeLabels;

/**
 * Display label of a column type (wire string). A type written by a newer
 * build is labelled as unsupported.
 */
export function columnTypeLabel(type: string): string {
  const key = (
    Object.keys(COLUMN_TYPES) as Array<keyof typeof COLUMN_TYPES>
  ).find(candidate => COLUMN_TYPES[candidate] === type);
  if (key === undefined) {
    return databaseMessages.unsupportedType(type);
  }
  const labelKey: ColumnTypeLabelKey = key;
  return databaseMessages.typeLabels[labelKey];
}

/** Notice for a refused option name. */
export function optionNameProblemMessage(problem: OptionNameProblem): string {
  const problems = databaseMessages.optionNameProblems;
  switch (problem) {
    case OPTION_NAME_PROBLEMS.empty:
      return problems.empty;
    case OPTION_NAME_PROBLEMS.duplicate:
      return problems.duplicate;
    case OPTION_NAME_PROBLEMS.tooLong:
      return problems.tooLong(MAX_OPTION_NAME_CHARS);
    case OPTION_NAME_PROBLEMS.limit:
      return problems.limit(MAX_SELECT_OPTIONS);
  }
}
