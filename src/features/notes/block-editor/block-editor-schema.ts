import { getSchema } from '@tiptap/core';
import type { Schema } from '@tiptap/pm/model';
import { createBlockEditorExtensions } from './extensions/block-editor-extensions';
import { isBlockEditorSafe } from './markdown/block-document';

let sharedSchema: Schema | null = null;

/**
 * The block editor's schema, without an editor: for loading Markdown before
 * an editor exists (the guard below, block editor content). Editors build
 * their own schema from the same extensions, so the JSON is compatible.
 */
export function blockEditorSchema(): Schema {
  sharedSchema ??= getSchema(createBlockEditorExtensions());
  return sharedSchema;
}

/**
 * The round-trip guard run when a note opens in Live: the block editor may
 * edit the note only when loading it and writing it back untouched gives
 * exactly the stored Markdown. Otherwise the note opens in the CodeMirror
 * Live editor. Never writes anything.
 */
export function canOpenInBlockEditor(markdown: string): boolean {
  return isBlockEditorSafe(markdown, blockEditorSchema());
}
