import { useEffect, useState } from 'react';
import { GRAPH_GROUP_COLOR_COUNT } from '../model/graph-palette';
import type { GraphTheme } from '../model/graph-palette';

function readTheme(): GraphTheme {
  const style = getComputedStyle(document.documentElement);
  const read = (name: string) => style.getPropertyValue(name).trim();
  return {
    groups: Array.from({ length: GRAPH_GROUP_COLOR_COUNT }, (_, index) =>
      read(`--graph-group-${index + 1}`)
    ),
    node: read('--graph-node'),
    ghost: read('--graph-ghost'),
    link: read('--graph-link'),
    linkDim: read('--graph-link-dim'),
    linkActive: read('--graph-link-active'),
    label: read('--graph-label'),
    halo: read('--graph-halo'),
    fontFamily: read('--font-sans')
  };
}

/** Re-reads the palette when `<html data-theme>` or the OS scheme changes. */
export function useGraphTheme(): GraphTheme {
  const [theme, setTheme] = useState<GraphTheme>(readTheme);

  useEffect(() => {
    const update = () => setTheme(readTheme());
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

  return theme;
}
