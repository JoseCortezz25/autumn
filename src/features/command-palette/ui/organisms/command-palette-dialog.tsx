import { useState } from 'react';
import { buildPaletteSections } from '../../model/palette-items';
import type { PaletteItem, PaletteSource } from '../../model/palette-items';
import { commandPaletteMessages } from '../../messages';
import { CommandPalette } from '../molecules/command-palette';

const messages = commandPaletteMessages;

const LABELS = {
  dialog: messages.dialogLabel,
  search: messages.searchLabel,
  placeholder: messages.placeholder,
  results: messages.resultsLabel,
  noResults: messages.noResults
} as const;

export interface CommandPaletteDialogProps {
  isOpen: boolean;
  /** Commands and notes on offer (built by the app shell). */
  source: PaletteSource;
  /** Title shown for notes without one. */
  untitledLabel: string;
  onClose: () => void;
  /** Runs a command row; the palette is already closing. */
  onRunCommand: (commandId: string) => void;
  /** Opens a note row; the palette is already closing. */
  onOpenNote: (noteId: string) => void;
}

/** The palette: owns the query, filters with the model, runs the choice. */
export function CommandPaletteDialog({
  isOpen,
  source,
  untitledLabel,
  onClose,
  onRunCommand,
  onOpenNote
}: CommandPaletteDialogProps) {
  const [query, setQuery] = useState('');
  const [wasOpen, setWasOpen] = useState(isOpen);

  // Every opening starts with an empty query.
  if (wasOpen !== isOpen) {
    setWasOpen(isOpen);
    if (isOpen) {
      setQuery('');
    }
  }

  const sections = buildPaletteSections(source, query, {
    sectionLabels: messages.sections,
    untitledLabel
  });

  function handleSelect(item: PaletteItem) {
    onClose();
    if (item.kind === 'note') {
      onOpenNote(item.targetId);
    } else {
      onRunCommand(item.targetId);
    }
  }

  return (
    <CommandPalette
      isOpen={isOpen}
      query={query}
      sections={sections}
      labels={LABELS}
      onQueryChange={setQuery}
      onSelect={handleSelect}
      onClose={onClose}
    />
  );
}
