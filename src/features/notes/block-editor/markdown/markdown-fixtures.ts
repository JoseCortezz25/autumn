/**
 * Test support: the golden round-trip corpus in `__fixtures__/`, read byte
 * for byte (the folder is excluded from Prettier so the files stay exact).
 */
const FIXTURES = import.meta.glob<string>('./__fixtures__/*.md', {
  query: '?raw',
  import: 'default',
  eager: true
});

/** `[file name, content]` of every fixture, sorted by name. */
export function markdownFixtures(): Array<[string, string]> {
  return Object.entries(FIXTURES)
    .map(([path, source]): [string, string] => [
      path.slice(path.lastIndexOf('/') + 1),
      source
    ])
    .sort(([left], [right]) => left.localeCompare(right));
}
