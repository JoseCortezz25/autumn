import { Button } from '@/shared/ui/atoms/button';
import { Dialog } from '@/shared/ui/molecules/dialog';
import { SegmentedControl } from '@/shared/ui/molecules/segmented-control';
import type { SegmentedOption } from '@/shared/ui/molecules/segmented-control';
import { EDITOR_MODE_SETTINGS } from '../../model/editor-mode-setting';
import type { EditorModeSetting } from '../../model/editor-mode-setting';
import { themeMessages } from '../../messages';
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

export interface SettingsDialogProps {
  isOpen: boolean;
  editorMode: EditorModeSetting;
  onEditorModeChange: (editorMode: EditorModeSetting) => void;
  isExporting: boolean;
  onExportAll: () => void;
  onClose: () => void;
}

export function SettingsDialog({
  isOpen,
  editorMode,
  onEditorModeChange,
  isExporting,
  onExportAll,
  onClose
}: SettingsDialogProps) {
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
    </Dialog>
  );
}
