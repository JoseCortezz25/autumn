import { describe, expect, it } from 'vitest';
import type { NoteGraphDto } from '../api/graph.contracts';
import {
  GRAPH_NODE_KINDS,
  buildGraphData,
  filterGraph,
  localGraph,
  neighbourIds,
  searchMatches
} from './graph-data';

function note(id: string, title: string, groupId: string | null = null) {
  return { id, title, groupId, version: 1, createdAt: 1, updatedAt: 1 };
}

const dto: NoteGraphDto = {
  notes: [
    note('a', 'Alpha', 'g1'),
    note('b', 'Beta'),
    note('c', 'Gamma'),
    note('d', 'Delta'),
    note('e', 'Lonely')
  ],
  links: [
    { sourceId: 'a', targetId: 'b', targetKey: 'beta', targetTitle: 'Beta' },
    { sourceId: 'b', targetId: 'a', targetKey: 'alpha', targetTitle: 'alpha' },
    { sourceId: 'b', targetId: 'c', targetKey: 'gamma', targetTitle: 'Gamma' },
    { sourceId: 'c', targetId: 'd', targetKey: 'delta', targetTitle: 'Delta' },
    { sourceId: 'a', targetId: null, targetKey: 'idea', targetTitle: 'Idea' },
    { sourceId: 'c', targetId: null, targetKey: 'idea', targetTitle: 'idea' },
    { sourceId: 'a', targetId: 'a', targetKey: 'alpha', targetTitle: 'Alpha' }
  ]
};

describe('buildGraphData', () => {
  const graph = buildGraphData(dto);

  it('dedupes undirected edges and drops self-links', () => {
    expect(graph.links).toHaveLength(5);
    expect(graph.links).toContainEqual({ source: 'a', target: 'b' });
  });

  it('adds one ghost node per unresolved key, labelled by the first title', () => {
    const ghosts = graph.nodes.filter(
      node => node.kind === GRAPH_NODE_KINDS.ghost
    );
    expect(ghosts).toEqual([
      {
        id: 'ghost:idea',
        kind: 'ghost',
        title: 'Idea',
        groupId: null,
        degree: 2
      }
    ]);
  });

  it('computes degree as distinct neighbours', () => {
    const degree = Object.fromEntries(
      graph.nodes.map(node => [node.id, node.degree])
    );
    expect(degree).toMatchObject({ a: 2, b: 2, c: 3, d: 1, e: 0 });
  });

  it('handles an empty database', () => {
    expect(buildGraphData({ notes: [], links: [] })).toEqual({
      nodes: [],
      links: []
    });
  });
});

describe('filterGraph', () => {
  const graph = buildGraphData(dto);

  it('hides ghosts and recomputes degrees', () => {
    const filtered = filterGraph(graph, {
      showGhosts: false,
      showOrphans: true
    });
    expect(filtered.nodes.some(node => node.kind === 'ghost')).toBe(false);
    expect(filtered.nodes.find(node => node.id === 'a')?.degree).toBe(1);
    expect(filtered.links).toHaveLength(3);
  });

  it('hides orphans', () => {
    const filtered = filterGraph(graph, {
      showGhosts: true,
      showOrphans: false
    });
    expect(filtered.nodes.map(node => node.id)).not.toContain('e');
    expect(filtered.nodes).toHaveLength(5);
  });
});

describe('localGraph', () => {
  const graph = buildGraphData(dto);

  it('walks breadth-first up to the requested depth', () => {
    const ids = (depth: number) =>
      localGraph(graph, 'd', depth)
        .nodes.map(node => node.id)
        .sort();
    expect(ids(1)).toEqual(['c', 'd']);
    expect(ids(2)).toEqual(['b', 'c', 'd', 'ghost:idea']);
    expect(localGraph(graph, 'd', 1).links).toEqual([
      { source: 'c', target: 'd' }
    ]);
  });

  it('keeps an isolated centre alone and ignores unknown centres', () => {
    expect(localGraph(graph, 'e', 2).nodes.map(node => node.id)).toEqual(['e']);
    expect(localGraph(graph, 'missing', 2)).toEqual({ nodes: [], links: [] });
  });
});

describe('neighbourIds and searchMatches', () => {
  const graph = buildGraphData(dto);

  it('lists a node and its neighbours', () => {
    expect([...neighbourIds(graph, 'b')].sort()).toEqual(['a', 'b', 'c']);
  });

  it('matches titles case-insensitively', () => {
    expect([...searchMatches(graph, ' ALP ')]).toEqual(['a']);
    expect(searchMatches(graph, '  ').size).toBe(0);
  });
});
