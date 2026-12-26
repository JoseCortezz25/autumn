import { describe, expect, it } from 'vitest';
import type { NoteSummaryDto } from '../api/note.contracts';
import {
  buildNoteTree,
  countDescendants,
  findNotePath,
  revealTargetId
} from './note-tree';

function page(
  id: string,
  updatedAt: number,
  options: {
    parentId?: string | null;
    databaseId?: string | null;
    position?: number;
  } = {}
): NoteSummaryDto {
  return {
    id,
    title: id,
    groupId: null,
    version: 1,
    createdAt: 0,
    updatedAt,
    parentId: options.parentId ?? null,
    databaseId: options.databaseId ?? null,
    position: options.position ?? 0,
    pinnedAt: null,
    icon: null,
    iconColor: null
  };
}

function ids(nodes: ReturnType<typeof buildNoteTree>): string[] {
  return nodes.map(node => node.note.id);
}

describe('buildNoteTree', () => {
  it('nests child pages under their parent, newest first at each level', () => {
    const tree = buildNoteTree([
      page('root', 1),
      page('older', 2, { parentId: 'root' }),
      page('newer', 3, { parentId: 'root' }),
      page('grandchild', 4, { parentId: 'newer' }),
      page('other-root', 5)
    ]);
    expect(ids(tree)).toEqual(['other-root', 'root']);
    const root = tree[1];
    expect(ids(root.children)).toEqual(['newer', 'older']);
    expect(ids(root.children[0].children)).toEqual(['grandchild']);
  });

  it('orders top-level notes by position and children by recency', () => {
    const tree = buildNoteTree([
      page('first', 1, { position: -1 }),
      page('second', 9, { position: 4 }),
      page('old-child', 2, { parentId: 'first', position: -5 }),
      page('new-child', 3, { parentId: 'first', position: 7 })
    ]);
    expect(ids(tree)).toEqual(['first', 'second']);
    expect(ids(tree[0].children)).toEqual(['new-child', 'old-child']);
  });

  it('lists a child whose parent is missing at top level', () => {
    const tree = buildNoteTree([page('orphan', 1, { parentId: 'gone' })]);
    expect(ids(tree)).toEqual(['orphan']);
    expect(tree[0].children).toEqual([]);
  });

  it('leaves database rows out and lists their child pages at top level', () => {
    const tree = buildNoteTree([
      page('host', 1),
      page('row', 2, { parentId: 'host', databaseId: 'db' }),
      page('row-child', 3, { parentId: 'row' })
    ]);
    expect(ids(tree)).toEqual(['row-child', 'host']);
    expect(tree[1].children).toEqual([]);
  });

  it('guards parent cycles: notes in a loop show at top level without recursion', () => {
    const tree = buildNoteTree([
      page('a', 1, { parentId: 'b' }),
      page('b', 2, { parentId: 'a' }),
      page('self', 3, { parentId: 'self' }),
      page('ok', 4)
    ]);
    expect(ids(tree).sort()).toEqual(['a', 'b', 'ok', 'self']);
    expect(tree.every(node => node.children.length === 0)).toBe(true);
  });

  it('keeps a valid child of a node that sits outside a loop', () => {
    const tree = buildNoteTree([
      page('host', 1),
      page('child', 2, { parentId: 'host' })
    ]);
    expect(ids(tree)).toEqual(['host']);
    expect(ids(tree[0].children)).toEqual(['child']);
  });
});

describe('findNotePath', () => {
  it('returns the ids from a top-level note down to the target', () => {
    const tree = buildNoteTree([
      page('root', 1),
      page('child', 2, { parentId: 'root' }),
      page('leaf', 3, { parentId: 'child' })
    ]);
    expect(findNotePath(tree, 'leaf')).toEqual(['root', 'child', 'leaf']);
    expect(findNotePath(tree, 'root')).toEqual(['root']);
  });

  it('returns null for notes that are not listed (rows)', () => {
    const tree = buildNoteTree([
      page('row', 1, { parentId: 'host', databaseId: 'db' })
    ]);
    expect(findNotePath(tree, 'row')).toBeNull();
  });
});

describe('revealTargetId', () => {
  it('reveals a page itself and a row through its host', () => {
    const notes = [
      page('host', 1),
      page('row', 2, { parentId: 'host', databaseId: 'db' })
    ];
    expect(revealTargetId(notes, 'host')).toBe('host');
    expect(revealTargetId(notes, 'row')).toBe('host');
    expect(revealTargetId(notes, 'missing')).toBeNull();
  });

  it('stops on a row chain that loops or has no host', () => {
    const notes = [
      page('a', 1, { parentId: 'b', databaseId: 'db' }),
      page('b', 2, { parentId: 'a', databaseId: 'db' }),
      page('lost', 3, { databaseId: 'db' })
    ];
    expect(revealTargetId(notes, 'a')).toBeNull();
    expect(revealTargetId(notes, 'lost')).toBeNull();
  });
});

describe('countDescendants', () => {
  const notes = [
    page('root', 1),
    page('child', 2, { parentId: 'root' }),
    page('grandchild', 3, { parentId: 'child' }),
    page('row', 4, { parentId: 'child', databaseId: 'db' }),
    page('other', 5)
  ];

  it('counts child pages and rows at any depth, not the page itself', () => {
    expect(countDescendants(notes, ['root'])).toBe(3);
    expect(countDescendants(notes, ['grandchild'])).toBe(0);
    expect(countDescendants(notes, ['unknown'])).toBe(0);
  });

  it('never counts a root below another root, nor a note twice', () => {
    expect(countDescendants(notes, ['root', 'child'])).toBe(2);
    expect(countDescendants(notes, ['root', 'other'])).toBe(3);
  });

  it('stops at a parent loop', () => {
    const looped = [
      page('a', 1, { parentId: 'b' }),
      page('b', 2, { parentId: 'a' })
    ];
    expect(countDescendants(looped, ['a'])).toBe(1);
  });
});
