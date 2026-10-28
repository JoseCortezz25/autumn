import type { NoteGraphDto } from '../api/graph.contracts';

export const GRAPH_NODE_KINDS = { note: 'note', ghost: 'ghost' } as const;
export type GraphNodeKind =
  (typeof GRAPH_NODE_KINDS)[keyof typeof GRAPH_NODE_KINDS];

export interface GraphNode {
  /** Note id, or `ghost:<key>` for an unresolved link target. */
  id: string;
  kind: GraphNodeKind;
  title: string;
  groupId: string | null;
  /** Distinct neighbours in the (filtered) graph. */
  degree: number;
}

/** Undirected, deduplicated edge (`source < target`). */
export interface GraphLink {
  source: string;
  target: string;
}

export interface GraphData {
  nodes: GraphNode[];
  links: GraphLink[];
}

export interface GraphFilters {
  showOrphans: boolean;
  showGhosts: boolean;
}

export const EMPTY_GRAPH: GraphData = { nodes: [], links: [] };

export function ghostNodeId(key: string): string {
  return `ghost:${key}`;
}

function withDegrees(nodes: GraphNode[], links: GraphLink[]): GraphData {
  const degrees = new Map<string, number>();
  for (const link of links) {
    degrees.set(link.source, (degrees.get(link.source) ?? 0) + 1);
    degrees.set(link.target, (degrees.get(link.target) ?? 0) + 1);
  }
  return {
    nodes: nodes.map(node => ({ ...node, degree: degrees.get(node.id) ?? 0 })),
    links
  };
}

/**
 * Notes plus one ghost node per unresolved key; links are undirected and
 * deduplicated (A→B and B→A draw one edge); self-links are dropped.
 */
export function buildGraphData(dto: NoteGraphDto): GraphData {
  const nodes = new Map<string, GraphNode>();
  for (const note of dto.notes) {
    nodes.set(note.id, {
      id: note.id,
      kind: GRAPH_NODE_KINDS.note,
      title: note.title,
      groupId: note.groupId,
      degree: 0
    });
  }
  const links = new Map<string, GraphLink>();
  for (const link of dto.links) {
    const targetId = link.targetId ?? ghostNodeId(link.targetKey);
    if (link.targetId === null && !nodes.has(targetId)) {
      nodes.set(targetId, {
        id: targetId,
        kind: GRAPH_NODE_KINDS.ghost,
        title: link.targetTitle,
        groupId: null,
        degree: 0
      });
    }
    if (
      link.sourceId === targetId ||
      !nodes.has(link.sourceId) ||
      !nodes.has(targetId)
    ) {
      continue;
    }
    const [source, target] =
      link.sourceId < targetId
        ? [link.sourceId, targetId]
        : [targetId, link.sourceId];
    links.set(`${source}\n${target}`, { source, target });
  }
  return withDegrees([...nodes.values()], [...links.values()]);
}

/** Hides ghosts and/or orphans (degree 0 once ghosts are hidden). */
export function filterGraph(data: GraphData, filters: GraphFilters): GraphData {
  let nodes = filters.showGhosts
    ? data.nodes
    : data.nodes.filter(node => node.kind !== GRAPH_NODE_KINDS.ghost);
  const kept = new Set(nodes.map(node => node.id));
  const links = data.links.filter(
    link => kept.has(link.source) && kept.has(link.target)
  );
  const graph = withDegrees(nodes, links);
  if (filters.showOrphans) {
    return graph;
  }
  nodes = graph.nodes.filter(node => node.degree > 0);
  return { nodes, links: graph.links };
}

/** `centerId` and every node within `depth` hops (breadth-first, undirected). */
export function localGraph(
  data: GraphData,
  centerId: string,
  depth: number
): GraphData {
  if (!data.nodes.some(node => node.id === centerId)) {
    return EMPTY_GRAPH;
  }
  const adjacency = new Map<string, string[]>();
  for (const link of data.links) {
    adjacency.set(link.source, [
      ...(adjacency.get(link.source) ?? []),
      link.target
    ]);
    adjacency.set(link.target, [
      ...(adjacency.get(link.target) ?? []),
      link.source
    ]);
  }
  const reached = new Set([centerId]);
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
  return withDegrees(
    data.nodes.filter(node => reached.has(node.id)),
    data.links.filter(
      link => reached.has(link.source) && reached.has(link.target)
    )
  );
}

/** Ids of every node adjacent to `nodeId`, plus the node itself. */
export function neighbourIds(data: GraphData, nodeId: string): Set<string> {
  const ids = new Set([nodeId]);
  for (const link of data.links) {
    if (link.source === nodeId) {
      ids.add(link.target);
    } else if (link.target === nodeId) {
      ids.add(link.source);
    }
  }
  return ids;
}

/** Ids of nodes whose title contains `query` (case-insensitive); empty = none. */
export function searchMatches(data: GraphData, query: string): Set<string> {
  const needle = query.trim().toLowerCase();
  if (needle === '') {
    return new Set();
  }
  return new Set(
    data.nodes
      .filter(node => node.title.toLowerCase().includes(needle))
      .map(node => node.id)
  );
}
