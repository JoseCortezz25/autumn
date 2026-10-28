import { describe, expect, it } from 'vitest';
import {
  DEFAULT_EDITOR_MODE_SETTING,
  EDITOR_MODE_SETTINGS,
  isEditorModeSetting,
  parseEditorModeSetting
} from './editor-mode-setting';

describe('isEditorModeSetting', () => {
  it('accepts only the two supported values', () => {
    expect(isEditorModeSetting('toggle')).toBe(true);
    expect(isEditorModeSetting('view_only')).toBe(true);
    expect(isEditorModeSetting('view-only')).toBe(false);
    expect(isEditorModeSetting('edit')).toBe(false);
    expect(isEditorModeSetting(null)).toBe(false);
  });
});

describe('parseEditorModeSetting', () => {
  it('keeps valid values', () => {
    expect(parseEditorModeSetting('view_only')).toBe(
      EDITOR_MODE_SETTINGS.viewOnly
    );
    expect(parseEditorModeSetting('toggle')).toBe(EDITOR_MODE_SETTINGS.toggle);
  });

  it('falls back to toggle for unknown values', () => {
    expect(DEFAULT_EDITOR_MODE_SETTING).toBe('toggle');
    expect(parseEditorModeSetting('VIEW_ONLY')).toBe('toggle');
    expect(parseEditorModeSetting(undefined)).toBe('toggle');
    expect(parseEditorModeSetting(42)).toBe('toggle');
  });
});
