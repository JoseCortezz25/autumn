import { useRef, useState } from 'react';
import { MenuPopover } from '@/shared/ui/molecules/menu-popover';
import type { MenuEntry } from '@/shared/ui/molecules/menu-popover';
import { SelectOptionPill } from '../atoms/select-option-pill';
import type {
  OptionColor,
  OptionNameProblem,
  SelectOptionView
} from '../../model/select-options';
import { databaseMessages } from '../../messages';
import { DatabaseSelectPicker } from './database-select-picker';

/** What the select picker can change besides the cell value. */
export interface DatabaseSelectOptionHandlers {
  /** Adds the option to the column, then sets it as the cell value. */
  onCreateOption: (name: string, color: OptionColor) => void;
  onRenameOption: (name: string, newName: string) => void;
  onRecolorOption: (name: string, color: OptionColor) => void;
  onDeleteOption: (name: string) => void;
  /** A typed option name was refused. */
  onRejectOptionName: (problem: OptionNameProblem) => void;
  /** Opens the property editor of the column. */
  onEditProperty: () => void;
}

export interface DatabaseSelectCellProps {
  /** Current value; `null` when empty (or when it is not an option). */
  value: string | null;
  options: ReadonlyArray<SelectOptionView>;
  newOptionColor: OptionColor;
  /** Accessible name prefix, e.g. the column name. */
  ariaLabel: string;
  /** `null` clears the value. */
  onChange: (value: string | null) => void;
  handlers: DatabaseSelectOptionHandlers;
}

/** A select cell: its value as a pill; clicking opens the picker under it. */
export function DatabaseSelectCell({
  value,
  options,
  newOptionColor,
  ariaLabel,
  onChange,
  handlers
}: DatabaseSelectCellProps) {
  const [isOpen, setIsOpen] = useState(false);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const current = options.find(option => option.name === value);

  const entries: MenuEntry[] = [
    {
      kind: 'custom',
      id: 'picker',
      render: close => (
        <DatabaseSelectPicker
          value={current ? current.name : null}
          options={options}
          newOptionColor={newOptionColor}
          onSelect={name => {
            close();
            if (name !== value) {
              onChange(name);
            }
          }}
          onClear={() => onChange(null)}
          onCreate={(name, color) => {
            close();
            handlers.onCreateOption(name, color);
          }}
          onRename={handlers.onRenameOption}
          onRecolor={handlers.onRecolorOption}
          onDelete={handlers.onDeleteOption}
          onReject={handlers.onRejectOptionName}
          onEditProperty={() => {
            close();
            handlers.onEditProperty();
          }}
        />
      )
    }
  ];

  return (
    <>
      <button
        ref={triggerRef}
        type="button"
        className="database-select-cell"
        aria-label={ariaLabel}
        aria-haspopup="dialog"
        aria-expanded={isOpen}
        onClick={() => setIsOpen(!isOpen)}
      >
        {current ? (
          <SelectOptionPill name={current.name} color={current.color} />
        ) : null}
      </button>
      <MenuPopover
        triggerLabel={databaseMessages.selectPicker.dialog(ariaLabel)}
        role="dialog"
        entries={entries}
        panelClassName="database-select-popover"
        showTrigger={false}
        anchorRef={triggerRef}
        isOpen={isOpen}
        onOpenChange={setIsOpen}
      />
    </>
  );
}
