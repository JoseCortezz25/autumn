import { useId } from 'react';
import { Button } from '@/shared/ui/atoms/button';
import { Dialog } from '@/shared/ui/molecules/dialog';
import { SegmentedControl } from '@/shared/ui/molecules/segmented-control';
import type { SegmentedOption } from '@/shared/ui/molecules/segmented-control';
import { EDITOR_MODE_SETTINGS } from '../../model/editor-mode-setting';
import type { EditorModeSetting } from '../../model/editor-mode-setting';
import { themeMessages } from '../../messages';
import { sharedMessages } from '@/shared/i18n/messages';
import './settings-dialog.css';

const messages = themeMessages.settings;

const EDITOR_MODE_OPTIONS: ReadonlyArray<SegmentedOption<EditorModeSetting>> = [
  {
    value: EDITOR_MODE_SETTINGS.toggle,
    label: messages.editorModeToggle,
    icon: 'code'
  },
  {
    value: EDITOR_MODE_SETTINGS.liveOnly,
    label: messages.editorModeLiveOnly,
    icon: 'eye'
  }
];

/** One row of the keyboard shortcut help (copy and keys come from the caller). */
export interface ShortcutHelpItem {
  id: string;
  label: string;
  /** Formatted bindings, primary first (`⌘B`, `⌘\\`). */
  keys: ReadonlyArray<string>;
}

export interface SettingsDialogProps {
  isOpen: boolean;
  editorMode: EditorModeSetting;
  onEditorModeChange: (editorMode: EditorModeSetting) => void;
  isExporting: boolean;
  onExportAll: () => void;
  shortcuts: ReadonlyArray<ShortcutHelpItem>;
  onClose: () => void;
}

export function SettingsDialog({
  isOpen,
  editorMode,
  onEditorModeChange,
  isExporting,
  onExportAll,
  shortcuts,
  onClose
}: SettingsDialogProps) {
  const shortcutsLabelId = useId();
  return (
    <Dialog
      isOpen={isOpen}
      title={messages.title}
      actions={
        <Button type="submit" variant="primary">
          {messages.done}
        </Button>
      }
      onClose={onClose}
      onSubmit={onClose}
    >
      <div className="settings-dialog__field">
        <span className="settings-dialog__label">
          {messages.editorModeLabel}
        </span>
        <SegmentedControl
          options={EDITOR_MODE_OPTIONS}
          value={editorMode}
          ariaLabel={messages.editorModeLabel}
          onChange={onEditorModeChange}
        />
        <p className="settings-dialog__description" aria-live="polite">
          {editorMode === EDITOR_MODE_SETTINGS.liveOnly
            ? messages.editorModeLiveOnlyDescription
            : messages.editorModeToggleDescription}
        </p>
      </div>
      <div className="settings-dialog__field">
        <span className="settings-dialog__label">{messages.exportLabel}</span>
        <Button
          size="sm"
          icon="download"
          disabled={isExporting}
          onClick={onExportAll}
        >
          {messages.exportAll}
        </Button>
        <p className="settings-dialog__description">
          {messages.exportAllDescription}
        </p>
      </div>
      <div className="settings-dialog__field">
        <span className="settings-dialog__label" id={shortcutsLabelId}>
          {sharedMessages.shortcuts.title}
        </span>
        <dl
          className="settings-dialog__shortcuts"
          aria-labelledby={shortcutsLabelId}
        >
          {shortcuts.map(shortcut => (
            <div key={shortcut.id} className="settings-dialog__shortcut">
              <dt>{shortcut.label}</dt>
              <dd>
                {shortcut.keys.map((key, index) => (
                  <span key={key} className="settings-dialog__keys">
                    {index > 0 ? (
                      <span className="settings-dialog__or">
                        {sharedMessages.shortcuts.alternativeSeparator}
                      </span>
                    ) : null}
                    <kbd className="settings-dialog__kbd">{key}</kbd>
                  </span>
                ))}
              </dd>
            </div>
          ))}
        </dl>
      </div>
    </Dialog>
  );
}
