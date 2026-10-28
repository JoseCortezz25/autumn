import { useTheme } from '@/features/theme/hooks/use-theme';
import { AppShell } from './app-shell';
import './styles/tokens.css';
import './styles/global.css';

export function AppRoot() {
  const theme = useTheme();
  return <AppShell theme={theme} />;
}
