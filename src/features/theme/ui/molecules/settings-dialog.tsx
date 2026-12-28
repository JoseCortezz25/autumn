import { useEffect, useId, useState } from 'react';
import type { KeyboardEvent, ReactNode } from 'react';
import { Button } from '@/shared/ui/atoms/button';
import { Icon } from '@/shared/ui/atoms/icon';
import type { IconName } from '@/shared/ui/atoms/icon';
import { IconButton } from '@/shared/ui/atoms/icon-button';
import { Dialog } from '@/shared/ui/molecules/dialog';
import { SegmentedControl } from '@/shared/ui/molecules/segmented-control';
import type { SegmentedOption } from '@/shared/ui/molecules/segmented-control';
import { EDITOR_MODE_SETTINGS } from '../../model/editor-mode-setting';
import type { EditorModeSetting } from '../../model/editor-mode-setting';
import { TRANSPARENCY_INTENSITY_ORDER } from '../../model/transparency';
import type { TransparencyIntensity } from '../../model/transparency';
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

const TRANSPARENCY_OPTIONS: ReadonlyArray<
  SegmentedOption<TransparencyIntensity>
> = TRANSPARENCY_INTENSITY_ORDER.map(intensity => ({
  value: intensity,
  label: messages.transparencyIntensities[intensity]
}));

const SECTIONS = ['general', 'shortcuts', 'stats', 'mcp', 'about'] as const;
export type SettingsSection = (typeof SECTIONS)[number];

const SECTION_ICONS: Record<SettingsSection, IconName> = {
  general: 'settings',
  shortcuts: 'keyboard',
  stats: 'chart',
  mcp: 'plug',
  about: 'info'
};

/** One row of the keyboard shortcut help (copy and keys come from the caller). */
export interface ShortcutHelpItem {
  id: string;
  label: string;
  /** Formatted bindings, primary first (`⌘S`, `⌘\\`). */
  keys: ReadonlyArray<string>;
}

/** A titled group of shortcut rows (App, Formatting…). */
export interface ShortcutHelpSection {
  id: string;
  title: string;
  entries: ReadonlyArray<ShortcutHelpItem>;
}

export interface SettingsZoomControl {
  percent: number;
  isDefault: boolean;
  canZoomIn: boolean;
  canZoomOut: boolean;
  onZoomIn: () => void;
  onZoomOut: () => void;
  onReset: () => void;
}

export interface SettingsDialogProps {
  isOpen: boolean;
  editorMode: EditorModeSetting;
  onEditorModeChange: (editorMode: EditorModeSetting) => void;
  isVimModeEnabled: boolean;
  onVimModeChange: (isEnabled: boolean) => void;
  isCallDetectionEnabled: boolean;
  onCallDetectionChange: (isEnabled: boolean) => void;
  showTransparency?: boolean;
  isTransparencyEnabled: boolean;
  onTransparencyChange: (isEnabled: boolean) => void;
  transparencyIntensity: TransparencyIntensity;
  onTransparencyIntensityChange: (intensity: TransparencyIntensity) => void;
  zoom?: SettingsZoomControl;
  isExporting: boolean;
  onExportAll: () => void;
  onExportAllPdf: () => void;
  shortcuts: ReadonlyArray<ShortcutHelpSection>;
  /** Content of the Stats section; mounted only while that tab is shown. */
  statsPanel: ReactNode;
  /** Content of the AI / MCP section; mounted only while that tab is shown. */
  mcpPanel: ReactNode;
  /** Content of the About section; mounted only while that tab is shown. */
  aboutPanel?: ReactNode;
  /** Section selected when the dialog opens. Defaults to `general`. */
  initialSection?: SettingsSection;
  onClose: () => void;
}

export function SettingsDialog({
  isOpen,
  editorMode,
  onEditorModeChange,
  isVimModeEnabled,
  onVimModeChange,
  isCallDetectionEnabled,
  onCallDetectionChange,
  showTransparency = true,
  isTransparencyEnabled,
  onTransparencyChange,
  transparencyIntensity,
  onTransparencyIntensityChange,
  zoom,
  isExporting,
  onExportAll,
  onExportAllPdf,
  shortcuts,
  statsPanel,
  mcpPanel,
  aboutPanel,
  initialSection = 'general',
  onClose
}: SettingsDialogProps) {
  const shortcutsLabelId = useId();
  const callDetectionId = useId();
  const vimModeId = useId();
  const transparencyId = useId();
  const tabsId = useId();
  const [section, setSection] = useState<SettingsSection>(initialSection);

  useEffect(() => {
    if (isOpen) {
      setSection(initialSection);
    }
  }, [isOpen, initialSection]);
  const tabId = (value: SettingsSection) => `${tabsId}-tab-${value}`;
  const panelId = (value: SettingsSection) => `${tabsId}-panel-${value}`;

  function handleTabKeyDown(event: KeyboardEvent<HTMLDivElement>) {
    const step =
      event.key === 'ArrowDown' || event.key === 'ArrowRight'
        ? 1
        : event.key === 'ArrowUp' || event.key === 'ArrowLeft'
          ? -1
          : 0;
    if (step === 0) {
      return;
    }
    event.preventDefault();
    const index = SECTIONS.indexOf(section);
    const next = SECTIONS[(index + step + SECTIONS.length) % SECTIONS.length];
    setSection(next);
    document.getElementById(tabId(next))?.focus();
  }

  const general = (
    <>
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
        <span className="settings-dialog__label">{messages.vimModeLabel}</span>
        <label className="settings-dialog__check" htmlFor={vimModeId}>
          <input
            id={vimModeId}
            type="checkbox"
            className="settings-dialog__checkbox"
            checked={isVimModeEnabled}
            aria-describedby={`${vimModeId}-description`}
            onChange={event => onVimModeChange(event.target.checked)}
          />
          <span>{messages.vimModeToggle}</span>
        </label>
        <p
          className="settings-dialog__description"
          id={`${vimModeId}-description`}
        >
          {messages.vimModeDescription}
        </p>
      </div>
      {showTransparency ? (
        <div className="settings-dialog__field">
          <span className="settings-dialog__label">
            {messages.transparencyLabel}
          </span>
          <label className="settings-dialog__check" htmlFor={transparencyId}>
            <input
              id={transparencyId}
              type="checkbox"
              className="settings-dialog__checkbox"
              checked={isTransparencyEnabled}
              aria-describedby={`${transparencyId}-description`}
              onChange={event => onTransparencyChange(event.target.checked)}
            />
            <span>{messages.transparencyToggle}</span>
          </label>
          <SegmentedControl
            options={TRANSPARENCY_OPTIONS}
            value={transparencyIntensity}
            ariaLabel={messages.transparencyIntensityLabel}
            isDisabled={!isTransparencyEnabled}
            onChange={onTransparencyIntensityChange}
          />
          <p
            className="settings-dialog__description"
            id={`${transparencyId}-description`}
          >
            {isTransparencyEnabled
              ? `${messages.transparencyDescription} ${messages.transparencyIntensityHint}`
              : messages.transparencyDescription}
          </p>
        </div>
      ) : null}
      {zoom ? (
        <div className="settings-dialog__field">
          <span className="settings-dialog__label">{messages.zoomLabel}</span>
          <div className="settings-dialog__zoom">
            <IconButton
              icon="minus"
              size="sm"
              label={messages.zoomOut}
              disabled={!zoom.canZoomOut}
              onClick={zoom.onZoomOut}
            />
            <span className="settings-dialog__zoom-level">
              {messages.zoomLevel(zoom.percent)}
            </span>
            <IconButton
              icon="plus"
              size="sm"
              label={messages.zoomIn}
              disabled={!zoom.canZoomIn}
              onClick={zoom.onZoomIn}
            />
            <Button size="sm" disabled={zoom.isDefault} onClick={zoom.onReset}>
              {messages.zoomReset}
            </Button>
          </div>
          <p className="settings-dialog__description">
            {messages.zoomDescription}
          </p>
        </div>
      ) : null}
      <div className="settings-dialog__field">
        <span className="settings-dialog__label">
          {messages.callDetectionLabel}
        </span>
        <label className="settings-dialog__check" htmlFor={callDetectionId}>
          <input
            id={callDetectionId}
            type="checkbox"
            className="settings-dialog__checkbox"
            checked={isCallDetectionEnabled}
            aria-describedby={`${callDetectionId}-description`}
            onChange={event => onCallDetectionChange(event.target.checked)}
          />
          <span>{messages.callDetectionToggle}</span>
        </label>
        <p
          className="settings-dialog__description"
          id={`${callDetectionId}-description`}
        >
          {messages.callDetectionDescription}
        </p>
      </div>
      <div className="settings-dialog__field">
        <span className="settings-dialog__label">{messages.exportLabel}</span>
        <div className="settings-dialog__actions">
          <Button
            size="sm"
            icon="download"
            disabled={isExporting}
            onClick={onExportAll}
          >
            {messages.exportAll}
          </Button>
          <Button
            size="sm"
            icon="fileDownload"
            disabled={isExporting}
            onClick={onExportAllPdf}
          >
            {messages.exportAllPdf}
          </Button>
        </div>
        <p className="settings-dialog__description">
          {messages.exportAllDescription}
        </p>
      </div>
    </>
  );

  const shortcutsPanel = (
    <div className="settings-dialog__field settings-dialog__field--flush">
      <span className="settings-dialog__label" id={shortcutsLabelId}>
        {sharedMessages.shortcuts.title}
      </span>
      {shortcuts.map(section => (
        <section
          key={section.id}
          className="settings-dialog__shortcut-group"
          aria-labelledby={`${shortcutsLabelId}-${section.id}`}
        >
          <h4
            className="settings-dialog__group-title"
            id={`${shortcutsLabelId}-${section.id}`}
          >
            {section.title}
          </h4>
          <dl className="settings-dialog__shortcuts">
            {section.entries.map(shortcut => (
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
        </section>
      ))}
    </div>
  );

  return (
    <Dialog
      isOpen={isOpen}
      title={messages.title}
      size="wide"
      actions={
        <Button type="submit" variant="primary">
          {messages.done}
        </Button>
      }
      onClose={onClose}
      onSubmit={onClose}
    >
      <div className="settings-dialog__layout">
        <div
          className="settings-dialog__nav"
          role="tablist"
          aria-label={messages.sectionsLabel}
          aria-orientation="vertical"
          onKeyDown={handleTabKeyDown}
        >
          {SECTIONS.map(value => {
            const isSelected = value === section;
            return (
              <button
                key={value}
                id={tabId(value)}
                type="button"
                role="tab"
                className="settings-dialog__tab"
                aria-selected={isSelected}
                aria-controls={panelId(value)}
                tabIndex={isSelected ? 0 : -1}
                onClick={() => setSection(value)}
              >
                <Icon name={SECTION_ICONS[value]} size={15} />
                <span>{messages.sections[value]}</span>
              </button>
            );
          })}
        </div>
        <div
          className="settings-dialog__panel"
          id={panelId(section)}
          role="tabpanel"
          aria-labelledby={tabId(section)}
        >
          <h3 className="settings-dialog__panel-title">
            {messages.sections[section]}
          </h3>
          {
            {
              general,
              shortcuts: shortcutsPanel,
              stats: statsPanel,
              mcp: mcpPanel,
              about: aboutPanel ?? null
            }[section]
          }
        </div>
      </div>
    </Dialog>
  );
}
