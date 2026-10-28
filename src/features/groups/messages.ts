export const groupMessages = {
  createDialog: {
    title: 'New group',
    confirm: 'Create group'
  },
  renameDialog: {
    title: 'Rename group',
    confirm: 'Rename'
  },
  nameLabel: 'Group name',
  namePlaceholder: 'e.g. Work',
  deleteDialog: {
    title: 'Delete group?',
    description: (name: string) =>
      `“${name}” will be deleted. Its notes are kept and moved to Ungrouped.`,
    confirm: 'Delete group'
  }
} as const;
