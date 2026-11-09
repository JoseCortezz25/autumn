#!/usr/bin/env node
/**
 * Generates `src/features/notes/data/fluent-emoji-categories.json` from the
 * Iconify catalog of the `fluent-emoji-flat` set.
 *
 * The output is committed so the build never needs the network. Rerun only
 * when the icon set is upgraded:
 *
 *   node scripts/generate-emoji-categories.mjs
 */
import { writeFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';

const PREFIX = 'fluent-emoji-flat';
const ENDPOINT = `https://api.iconify.design/collection?prefix=${PREFIX}`;
const OUTPUT = join(
  dirname(fileURLToPath(import.meta.url)),
  '..',
  'src',
  'features',
  'notes',
  'data',
  'fluent-emoji-categories.json'
);

/**
 * Skin tone variants share a base emoji and would multiply the grid by five
 * without adding a distinct choice, so the picker lists the base only.
 */
const SKIN_TONE = /-(light|medium-light|medium|medium-dark|dark)-skin-tone$/;

function toId(name) {
  return name
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '');
}

const response = await fetch(ENDPOINT);
if (!response.ok) {
  throw new Error(`Iconify returned ${response.status} for ${PREFIX}`);
}

const collection = await response.json();
const hidden = new Set(collection.hidden ?? []);
const seen = new Set();
const categories = [];

for (const [name, icons] of Object.entries(collection.categories ?? {})) {
  const kept = icons.filter(
    icon => !hidden.has(icon) && !SKIN_TONE.test(icon) && !seen.has(icon)
  );
  for (const icon of kept) {
    seen.add(icon);
  }
  if (kept.length > 0) {
    categories.push({ id: toId(name), icons: kept });
  }
}

// No endpoint URL in the artifact: the bundle must not carry a remote origin
// the production CSP would have to reason about.
const payload = {
  prefix: PREFIX,
  categories
};

await writeFile(OUTPUT, `${JSON.stringify(payload)}\n`, 'utf8');

const suffixCount = Object.values(collection.categories ?? {})
  .flat()
  .filter(name => SKIN_TONE.test(name)).length;

console.log(
  `wrote ${OUTPUT}: ${seen.size} emojis in ${categories.length} categories ` +
    `(${suffixCount} skin tone variants skipped)`
);
for (const category of categories) {
  console.log(`  ${category.id}: ${category.icons.length}`);
}
