import { useEffect, useState } from 'react';
import type { RipplePalette } from '../model/ripple-palette';

function readPalette(): RipplePalette {
  const style = getComputedStyle(document.documentElement);
  const read = (name: string) => style.getPropertyValue(name).trim();
  return {
    front: read('--home-ripple-front'),
    drift: read('--home-ripple-drift'),
    trail: read('--home-ripple-trail'),
    trough: read('--home-ripple-trough'),
    fontFamily: read('--font-mono') || 'monospace'
  };
}

/** Ripple colours, re-read when `<html data-theme>` or the OS scheme changes. */
export function useRipplePalette(): RipplePalette {
  const [palette, setPalette] = useState<RipplePalette>(readPalette);

  useEffect(() => {
    const update = () => setPalette(readPalette());
    const observer = new MutationObserver(update);
    observer.observe(document.documentElement, {
      attributes: true,
      attributeFilter: ['data-theme']
    });
    const scheme = window.matchMedia('(prefers-color-scheme: dark)');
    scheme.addEventListener('change', update);
    return () => {
      observer.disconnect();
      scheme.removeEventListener('change', update);
    };
  }, []);

  return palette;
}
