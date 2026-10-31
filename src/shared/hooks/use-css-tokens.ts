import { useEffect, useState } from 'react';

/** Custom property name per key, e.g. `{ crest: '--tide-crest' }`. */
export type CssTokenNames<TKey extends string> = Readonly<Record<TKey, string>>;

function readTokens<TKey extends string>(
  names: CssTokenNames<TKey>
): Record<TKey, string> {
  const style = getComputedStyle(document.documentElement);
  const values = {} as Record<TKey, string>;
  for (const key of Object.keys(names) as TKey[]) {
    values[key] = style.getPropertyValue(names[key]).trim();
  }
  return values;
}

/**
 * Theme token values for canvas renderers (which cannot use `var()`),
 * re-read when `<html data-theme>` or the OS colour scheme changes. Pass a
 * module-level constant: `names` is read once.
 */
export function useCssTokens<TKey extends string>(
  names: CssTokenNames<TKey>
): Record<TKey, string> {
  const [tokens, setTokens] = useState(() => readTokens(names));
  const [initialNames] = useState(names);

  useEffect(() => {
    const update = () => setTokens(readTokens(initialNames));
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
  }, [initialNames]);

  return tokens;
}
