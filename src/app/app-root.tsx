import { useTheme } from '@/features/theme/hooks/use-theme';
import { useEditorModeSetting } from '@/features/theme/hooks/use-editor-mode-setting';
import { useCallDetectionSetting } from '@/features/call-detection';
import { useVimModeSetting } from '@/features/theme/hooks/use-vim-mode-setting';
import { useTransparencySetting } from '@/features/theme/hooks/use-transparency-setting';
import { VimModeProvider } from '@/features/notes/editor/vim-mode-context';
import { AppShell } from './app-shell';
import './styles/tokens.css';
import './styles/global.css';

export function AppRoot() {
  const theme = useTheme();
  const vimModeSetting = useVimModeSetting();
  const editorModeSetting = useEditorModeSetting();
  const callDetectionSetting = useCallDetectionSetting();
  const transparencySetting = useTransparencySetting();
  return (
    <VimModeProvider enabled={vimModeSetting.setting}>
      <AppShell
        vimModeSetting={vimModeSetting}
        theme={theme}
        editorModeSetting={editorModeSetting}
        callDetectionSetting={callDetectionSetting}
        transparencySetting={transparencySetting}
      />
    </VimModeProvider>
  );
}
