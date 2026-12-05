import { createContext, useContext } from 'react';
import type { ReactNode } from 'react';

const VimModeContext = createContext(false);

export function VimModeProvider({
  enabled,
  children
}: {
  enabled: boolean;
  children: ReactNode;
}) {
  return (
    <VimModeContext.Provider value={enabled}>
      {children}
    </VimModeContext.Provider>
  );
}

export function useVimMode(): boolean {
  return useContext(VimModeContext);
}
