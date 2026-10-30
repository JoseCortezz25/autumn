import { LanguageDescription } from '@codemirror/language';
import { languages } from '@codemirror/language-data';

/**
 * Fenced-code languages for the Markdown parser. Grammars come from
 * `@codemirror/language-data` and load lazily (same-origin Vite chunks, so
 * the strict `script-src 'self'` CSP allows them); until a grammar has
 * loaded, and for unknown languages, the block stays plain monospace.
 */

/** Info-string names that neither a language name, alias nor extension covers. */
const EXTRA_ALIASES: Readonly<Record<string, string>> = {
  golang: 'go'
};

/**
 * The language for a fence info string (`ts`, `python`, `rs title="x"`…):
 * matched by name or alias first, then by file extension (`py`, `rs`, `md`,
 * `kt`…); `null` when unknown.
 */
export function resolveCodeLanguage(info: string): LanguageDescription | null {
  const word = info.trim().split(/\s+/)[0]?.toLowerCase() ?? '';
  if (!word) {
    return null;
  }
  const name = EXTRA_ALIASES[word] ?? word;
  return (
    LanguageDescription.matchLanguageName(languages, name, false) ??
    languages.find(language => language.extensions.includes(name)) ??
    null
  );
}
