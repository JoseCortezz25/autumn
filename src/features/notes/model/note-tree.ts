import type { NoteSummaryDto } from '../api/note.contracts';
import { sortNotesByPosition, sortNotesByRecency } from './note-sections';

/** A listed note with its nested ordinary child pages (newest first). */
export interface NoteTreeNode {
  note: NoteSummaryDto;
  children: NoteTreeNode[];
}

/** The parent chain of a note, nearest parent first. */
export interface AncestorWalk {
  /** Ancestors found before the chain ended (nearest parent first). */
  ancestors: NoteSummaryDto[];
  /** True when the chain loops back to a note already visited. */
  endsInLoop: boolean;
}

/**
 * Walks the parent chain of `note` through `notesById`. A chain ends at a
 * top-level note or at a missing parent (a database row's host may be absent
 * from the map); a loop ends the walk and is reported, never followed.
 */
export function walkAncestors(
  note: NoteSummaryDto,
  notesById: ReadonlyMap<string, NoteSummaryDto>
): AncestorWalk {
  const ancestors: NoteSummaryDto[] = [];
  const visited = new Set<string>([note.id]);
  let parentId = note.parentId;
  while (parentId !== null) {
    const parent = notesById.get(parentId);
    if (parent === undefined) {
      break;
    }
    if (visited.has(parent.id)) {
      return { ancestors, endsInLoop: true };
    }
    visited.add(parent.id);
    ancestors.push(parent);
    parentId = parent.parentId;
  }
  return { ancestors, endsInLoop: false };
}

/**
 * Whether the parent chain of `note` ends at a top-level page without looping
 * back. Chains that reach a missing parent (or a database row, which is not
 * listed) end there; a loop never does.
 */
function reachesTopLevel(
  note: NoteSummaryDto,
  pagesById: ReadonlyMap<string, NoteSummaryDto>
): boolean {
  return !walkAncestors(note, pagesById).endsInLoop;
}

/**
 * Nests ordinary child pages under their parent. Database rows are left out:
 * they are reached through their database table. A child whose parent is
 * missing (or is a row) is listed at top level, and so is any note caught in a
 * parent loop, so no page disappears. Top-level notes follow their manual
 * order (`position`); child pages keep the recency order.
 */
export function buildNoteTree(
  notes: ReadonlyArray<NoteSummaryDto>
): NoteTreeNode[] {
  const pages = notes.filter(note => note.databaseId === null);
  const pagesById = new Map(pages.map(note => [note.id, note]));
  const childrenByParent = new Map<string, NoteSummaryDto[]>();
  const topLevel: NoteSummaryDto[] = [];

  for (const note of pages) {
    if (
      note.parentId !== null &&
      pagesById.has(note.parentId) &&
      reachesTopLevel(note, pagesById)
    ) {
      const siblings = childrenByParent.get(note.parentId) ?? [];
      siblings.push(note);
      childrenByParent.set(note.parentId, siblings);
    } else {
      topLevel.push(note);
    }
  }

  function toNode(note: NoteSummaryDto): NoteTreeNode {
    const children = sortNotesByRecency(childrenByParent.get(note.id) ?? []);
    return { note, children: children.map(toNode) };
  }

  return sortNotesByPosition(topLevel).map(toNode);
}

/**
 * How many notes below `rootIds` (child pages and database rows, at any
 * depth) deleting them would delete with them (`ON DELETE CASCADE`). The
 * roots themselves are not counted, nor counted twice when one is below
 * another; a parent loop is never followed twice.
 */
export function countDescendants(
  notes: ReadonlyArray<NoteSummaryDto>,
  rootIds: ReadonlyArray<string>
): number {
  const childrenByParent = new Map<string, string[]>();
  for (const note of notes) {
    if (note.parentId !== null) {
      const siblings = childrenByParent.get(note.parentId) ?? [];
      siblings.push(note.id);
      childrenByParent.set(note.parentId, siblings);
    }
  }
  // The roots start visited: a root below another root is not counted.
  const visited = new Set<string>(rootIds);
  const pending = [...rootIds];
  let count = 0;
  for (let id = pending.pop(); id !== undefined; id = pending.pop()) {
    for (const childId of childrenByParent.get(id) ?? []) {
      if (!visited.has(childId)) {
        visited.add(childId);
        count += 1;
        pending.push(childId);
      }
    }
  }
  return count;
}

/**
 * Ids from a top-level node down to `noteId` (both included), or `null` when
 * the note is not listed in the tree.
 */
export function findNotePath(
  roots: ReadonlyArray<NoteTreeNode>,
  noteId: string
): string[] | null {
  function search(node: NoteTreeNode): string[] | null {
    if (node.note.id === noteId) {
      return [noteId];
    }
    for (const child of node.children) {
      const rest = search(child);
      if (rest) {
        return [node.note.id, ...rest];
      }
    }
    return null;
  }

  for (const root of roots) {
    const path = search(root);
    if (path) {
      return path;
    }
  }
  return null;
}

/**
 * The listed note that makes `noteId` visible: the note itself, or the host of
 * a database row (rows are not listed). `null` when neither is known.
 */
export function revealTargetId(
  notes: ReadonlyArray<NoteSummaryDto>,
  noteId: string
): string | null {
  const notesById = new Map(notes.map(note => [note.id, note]));
  const visited = new Set<string>();
  let current = notesById.get(noteId);
  while (current !== undefined && current.databaseId !== null) {
    if (visited.has(current.id) || current.parentId === null) {
      return null;
    }
    visited.add(current.id);
    current = notesById.get(current.parentId);
  }
  return current?.id ?? null;
}
