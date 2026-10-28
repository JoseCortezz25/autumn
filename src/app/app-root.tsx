import { useTheme } from '@/features/theme/hooks/use-theme';
import { useEditorModeSetting } from '@/features/theme/hooks/use-editor-mode-setting';
import { AppShell } from './app-shell';
import './styles/tokens.css';
import './styles/global.css';

export function AppRoot() {
  const theme = useTheme();
  const editorModeSetting = useEditorModeSetting();
  return <AppShell theme={theme} editorModeSetting={editorModeSetting} />;
}
