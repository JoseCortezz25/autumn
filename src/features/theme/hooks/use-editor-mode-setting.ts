import { useEffect, useState } from 'react';
import {
  getEditorModeSetting,
  setEditorModeSetting
} from '../api/theme-client';
import { DEFAULT_EDITOR_MODE_SETTING } from '../model/editor-mode-setting';
import type { EditorModeSetting } from '../model/editor-mode-setting';

export interface EditorModeSettingControl {
  setting: EditorModeSetting;
  changeSetting: (setting: EditorModeSetting) => void;
}

/** Loads the persisted editing preference; changes are optimistic with rollback. */
export function useEditorModeSetting(): EditorModeSettingControl {
  const [setting, setSetting] = useState<EditorModeSetting>(
    DEFAULT_EDITOR_MODE_SETTING
  );

  useEffect(() => {
    let isCancelled = false;
    getEditorModeSetting()
      .then(stored => {
        if (!isCancelled) {
          setSetting(stored);
        }
      })
      .catch(() => undefined);
    return () => {
      isCancelled = true;
    };
  }, []);

  function changeSetting(nextSetting: EditorModeSetting) {
    const previous = setting;
    setSetting(nextSetting);
    setEditorModeSetting(nextSetting).catch(() => setSetting(previous));
  }

  return { setting, changeSetting };
}
