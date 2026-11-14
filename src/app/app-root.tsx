import { useTheme } from '@/features/theme/hooks/use-theme';
import { useEditorModeSetting } from '@/features/theme/hooks/use-editor-mode-setting';
import { useCallDetectionSetting } from '@/features/call-detection';
import { AppShell } from './app-shell';
import './styles/tokens.css';
import './styles/global.css';

export function AppRoot() {
  const theme = useTheme();
  const editorModeSetting = useEditorModeSetting();
  const callDetectionSetting = useCallDetectionSetting();
  return (
    <AppShell
      theme={theme}
      editorModeSetting={editorModeSetting}
      callDetectionSetting={callDetectionSetting}
    />
  );
}
