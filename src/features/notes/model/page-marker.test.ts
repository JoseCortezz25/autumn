import { describe, expect, it } from 'vitest';
import { getSchema } from '@tiptap/core';
import type { Node as ProseMirrorNode } from '@tiptap/pm/model';
import { parsePageMarkerLine, pageMarker } from './page-marker';
import { createBlockEditorExtensions } from '../block-editor/extensions/block-editor-extensions';
import { loadBlockDocument } from '../block-editor/markdown/block-document';
import { pageLinkIdOf } from '../block-editor/extensions/page-link-node';
import { BLOCK_NODES } from '../block-editor/extensions/block-schema';
import vectorsJson from '../../../../docs/contracts/page-marker-vectors.json';

interface Vectors {
  parse: { name: string; line: string; id: string | null }[];
  ids: { name: string; content: string; ids: string[] }[];
}

/** Same file the Rust core and the MCP server are tested against. */
const vectors: Vectors = vectorsJson;

const schema = getSchema(createBlockEditorExtensions());

/** The pages the block editor shows for `content`, in document order. */
function pageBlockIds(content: string): string[] {
  const { content: nodes } = loadBlockDocument(content, schema);
  const ids: string[] = [];
  const visit = (node: ProseMirrorNode) => {
    if (node.type.name === BLOCK_NODES.pageLink) {
      const id = pageLinkIdOf(node);
      if (id !== null) {
        ids.push(id);
      }
      return;
    }
    node.forEach(visit);
  };
  for (const json of nodes) {
    visit(schema.nodeFromJSON(json));
  }
  return ids;
}

describe('page marker grammar (shared vectors)', () => {
  it.each(vectors.parse.map(item => [item.name, item] as const))(
    'parse: %s',
    (_name, item) => {
      expect(parsePageMarkerLine(item.line)).toBe(item.id);
    }
  );

  it.each(vectors.ids.map(item => [item.name, item] as const))(
    'page blocks: %s',
    (_name, item) => {
      expect(pageBlockIds(item.content)).toEqual(item.ids);
    }
  );

  it('writes the canonical line', () => {
    const id = '0f8f5d3e-1c2b-4a5d-9e8f-7a6b5c4d3e2f';
    expect(pageMarker(id)).toBe(`<!-- page: ${id} -->`);
    expect(parsePageMarkerLine(pageMarker(id))).toBe(id);
  });
});
