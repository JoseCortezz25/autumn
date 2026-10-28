import type { ReactNode } from 'react';
import { usePrefersReducedMotion } from '@/shared/hooks/use-prefers-reduced-motion';
import { useRipplePalette } from '../../hooks/use-ripple-palette';
import {
  RIPPLE_BLOCK_ATTRIBUTE,
  RippleSurface
} from '../molecules/ripple-surface';
import './home-view.css';

export interface HomeViewProps {
  /** The focal block (the home hero). */
  children: ReactNode;
}

/** Home screen: the centred hero over a water surface that ripples on press. */
export function HomeView({ children }: HomeViewProps) {
  const palette = useRipplePalette();
  const isReducedMotion = usePrefersReducedMotion();
  return (
    <RippleSurface palette={palette} isEnabled={!isReducedMotion}>
      <div className="home-view">
        {/* The copy stays selectable: pressing it never drops a ripple. */}
        <div
          className="home-view__hero"
          {...{ [RIPPLE_BLOCK_ATTRIBUTE]: true }}
        >
          {children}
        </div>
      </div>
    </RippleSurface>
  );
}
