import type { GroupId } from '../groups/group-domain';
import type { NoteGraphData } from './note-domain';

export const GRAPH_NODE_KINDS = { note: 'note', ghost: 'ghost' } as const;
export type GraphNodeKind =
  (typeof GRAPH_NODE_KINDS)[keyof typeof GRAPH_NODE_KINDS];

export interface GraphNode {
  /** Note id, or `ghost:<key>` for an unresolved link target. */
  id: string;
  kind: GraphNodeKind;
  title: string;
  groupId: GroupId | null;
  /** Number of distinct neighbours. */
  degree: number;
}

/** Undirected, deduplicated edge (`source < target`). */
export interface GraphEdge {
  source: string;
  target: string;
  /** Present when `includeHierarchy` is enabled. */
  kind?: 'wikilink' | 'parent' | 'database';
}

export interface NoteGraph {
  nodes: GraphNode[];
  edges: GraphEdge[];
}

export function ghostNodeId(key: string): string {
  return `ghost:${key}`;
}

/**
 * Notes plus one ghost node per unresolved key; edges are undirected and
 * deduplicated (A→B and B→A are one edge). When `includeHierarchy` is true,
 * parent-child and database host-row edges are included alongside wikilinks.
 */
export function buildNoteGraph(
  data: NoteGraphData,
  includeHierarchy = false
): NoteGraph {
  const nodes = new Map<string, GraphNode>();
  for (const note of data.notes) {
    nodes.set(note.id, {
      id: note.id,
      kind: GRAPH_NODE_KINDS.note,
      title: note.title,
      groupId: note.groupId,
      degree: 0
    });
  }
  const edges = new Map<string, GraphEdge>();
  const addEdge = (
    a: string,
    b: string,
    kind?: 'wikilink' | 'parent' | 'database'
  ): void => {
    if (!nodes.has(a) || !nodes.has(b) || a === b) {
      return;
    }
    const [source, target] = a < b ? [a, b] : [b, a];
    const key = includeHierarchy ? `${source}\n${target}\n${kind}` : `${source}\n${target}`;
    if (!edges.has(key)) {
      edges.set(
        key,
        includeHierarchy ? { source, target, kind } : { source, target }
      );
    }
  };
  for (const link of data.links) {
    const target: string = link.targetId ?? ghostNodeId(link.targetKey);
    if (link.targetId === null && !nodes.has(target)) {
      nodes.set(target, {
        id: target,
        kind: GRAPH_NODE_KINDS.ghost,
        title: link.targetTitle,
        groupId: null,
        degree: 0
      });
    }
    addEdge(link.sourceId, target, 'wikilink');
  }
  if (includeHierarchy) {
    for (const note of data.notes) {
      if (note.parentId !== null) {
        addEdge(
          note.parentId,
          note.id,
          note.databaseId !== null ? 'database' : 'parent'
        );
      }
    }
  }
  for (const edge of edges.values()) {
    const source = nodes.get(edge.source);
    const target = nodes.get(edge.target);
    if (source && target) {
      source.degree += 1;
      target.degree += 1;
    }
  }
  return { nodes: [...nodes.values()], edges: [...edges.values()] };
}

/** Nodes within `depth` hops of `centerId` (breadth-first, undirected). */
export function neighborhood(
  graph: NoteGraph,
  centerId: string,
  depth: number
): NoteGraph {
  const adjacency = new Map<string, string[]>();
  for (const edge of graph.edges) {
    adjacency.set(edge.source, [
      ...(adjacency.get(edge.source) ?? []),
      edge.target
    ]);
    adjacency.set(edge.target, [
      ...(adjacency.get(edge.target) ?? []),
      edge.source
    ]);
  }
  const reached = new Set<string>([centerId]);
  let frontier = [centerId];
  for (let hop = 0; hop < depth && frontier.length > 0; hop += 1) {
    const next: string[] = [];
    for (const id of frontier) {
      for (const neighbour of adjacency.get(id) ?? []) {
        if (!reached.has(neighbour)) {
          reached.add(neighbour);
          next.push(neighbour);
        }
      }
    }
    frontier = next;
  }
  return {
    nodes: graph.nodes.filter(node => reached.has(node.id)),
    edges: graph.edges.filter(
      edge => reached.has(edge.source) && reached.has(edge.target)
    )
  };
}
