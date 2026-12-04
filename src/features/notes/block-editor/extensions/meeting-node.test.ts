import { describe, expect, it } from 'vitest';
import { getSchema } from '@tiptap/core';
import type { Node as ProseMirrorNode } from '@tiptap/pm/model';
import { parseMeetingMarkerLine } from '@/features/meetings';
import { createBlockEditorExtensions } from './block-editor-extensions';
import { loadBlockDocument } from '../markdown/block-document';
import { meetingMarkdownOf } from './meeting-node';
import { BLOCK_NODES } from './block-schema';
import vectorsJson from '../../../../../docs/contracts/meeting-marker-vectors.json';

interface Vectors {
  ids: { name: string; content: string; ids: string[] }[];
}

/** Same file the Rust core and the MCP server are tested against. */
const vectors: Vectors = vectorsJson;

const schema = getSchema(createBlockEditorExtensions());

/** The meetings the block editor shows for `content`, in document order. */
function meetingBlockIds(content: string): string[] {
  const { content: nodes } = loadBlockDocument(content, schema);
  const ids: string[] = [];
  const visit = (node: ProseMirrorNode) => {
    if (node.type.name === BLOCK_NODES.meetingEmbed) {
      const id = parseMeetingMarkerLine(meetingMarkdownOf(node));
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

describe('meeting blocks (shared vectors)', () => {
  it.each(vectors.ids.map(item => [item.name, item] as const))(
    'meeting blocks: %s',
    (_name, item) => {
      expect(meetingBlockIds(item.content)).toEqual(item.ids);
    }
  );

  it('keeps the marker line as written', () => {
    const line = '<!--meeting:0f8f5d3e-1c2b-4a5d-9e8f-7a6b5c4d3e2f-->  ';
    const { content } = loadBlockDocument(`Intro\n\n${line}`, schema);
    const node = schema.nodeFromJSON(content[1]);
    expect(node.type.name).toBe(BLOCK_NODES.meetingEmbed);
    expect(meetingMarkdownOf(node)).toBe(line);
  });
});
