export const databaseMessages = {
  defaultName: 'Database',
  defaultColumns: {
    name: 'Name',
    status: 'Status',
    statusOptions: ['Not started', 'In progress', 'Done']
  },
  newRow: 'New row',
  newColumn: 'New column',
  untitledRow: 'Untitled',
  loading: 'Loading database…',
  missing: 'This database no longer exists.',
  loadFailed: 'The database could not be loaded.',
  unknownBlock: 'Unknown database. The source is shown below.',
  conflict: 'This database was changed elsewhere. It has been reloaded.',
  invalidValue: 'That value does not fit this column.',
  invalidCell: 'Value does not fit this column',
  emptyTable: 'This database has no rows yet.',
  titleColumn: 'Title',
  addRow: 'Add row',
  addColumn: 'Add column',
  addColumnOf: (typeLabel: string) => `Add ${typeLabel} column`,
  columnHeader: (name: string) => `Column ${name}`,
  columnMenu: (name: string) => `Options for column ${name}`,
  renameColumn: 'Rename column',
  columnActions: {
    changeType: 'Change type',
    editOptions: 'Edit options',
    moveLeft: 'Move left',
    moveRight: 'Move right',
    delete: 'Delete column'
  },
  optionsLabel: 'Options (comma separated)',
  optionsSave: 'Save options',
  rowMenu: (title: string) => `Actions for ${title}`,
  rowActions: {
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
  typeLabels: {
    text: 'Text',
    number: 'Number',
    select: 'Select',
    checkbox: 'Checkbox',
    date: 'Date'
  },
  checkboxLabel: (column: string) => `${column}, checked`,
  selectEmpty: 'None',
  cellLabel: (column: string) => `Edit ${column}`,
  submenu: {
    type: 'Column type'
  }
} as const;
