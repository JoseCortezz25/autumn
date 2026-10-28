import { useEffect, useMemo, useRef, useState } from 'react';
import ForceGraph2D from 'react-force-graph-2d';
import type {
  ForceGraphMethods,
  LinkObject,
  NodeObject
} from 'react-force-graph-2d';
import { GRAPH_NODE_KINDS, neighbourIds } from '../../model/graph-data';
import type { GraphData, GraphLink, GraphNode } from '../../model/graph-data';
import type { GraphTheme } from '../../model/graph-palette';
import {
  LABEL_ZOOM_THRESHOLD,
  groupColorIndex,
  nodeRadius
} from '../../model/graph-palette';
import './graph-canvas.css';

type CanvasNode = NodeObject<GraphNode>;
type CanvasLink = LinkObject<GraphNode, GraphLink>;
type GraphRef = ForceGraphMethods<CanvasNode, CanvasLink>;

export interface GraphCanvasProps {
  data: GraphData;
  theme: GraphTheme;
  /** Search matches; when non-empty, everything else is dimmed. */
  highlightedIds: ReadonlySet<string>;
  /** Centre of a local graph (drawn with a ring). */
  focusId: string | null;
  isReducedMotion: boolean;
  ariaLabel: string;
  /** Appended to ghost node tooltips. */
  ghostSuffix: string;
  onNodeClick: (node: GraphNode) => void;
}

interface Size {
  width: number;
  height: number;
}

const DIMMED_ALPHA = 0.16;
const NO_DATA = { nodes: [], links: [] };

/** Pulls every node gently towards the origin so orphans stay in view. */
function gravityForce(strength: number) {
  let nodes: CanvasNode[] = [];
  const force = (alpha: number) => {
    for (const node of nodes) {
      node.vx = (node.vx ?? 0) - (node.x ?? 0) * strength * alpha;
      node.vy = (node.vy ?? 0) - (node.y ?? 0) * strength * alpha;
    }
  };
  force.initialize = (initial: CanvasNode[]) => {
    nodes = initial;
  };
  return force;
}

/** Link endpoints start as ids; the library swaps them for node objects. */
function endpointId(end: unknown): string {
  if (typeof end === 'object' && end !== null && 'id' in end) {
    return String(end.id);
  }
  return String(end);
}

function nodeColor(node: GraphNode, theme: GraphTheme): string {
  if (node.kind === GRAPH_NODE_KINDS.ghost) {
    return theme.ghost;
  }
  if (node.groupId === null) {
    return theme.node;
  }
  return (
    theme.groups[groupColorIndex(node.groupId, theme.groups.length)] ??
    theme.node
  );
}

/**
 * Force-directed note graph on a canvas (`react-force-graph-2d`). Nodes are
 * sized by degree and coloured by group; ghosts are hollow. Hovering lights up
 * a node's neighbourhood; labels appear when zoomed in. Resizes with its
 * container; with reduced motion the layout is computed up front and never
 * animates.
 */
export function GraphCanvas({
  data,
  theme,
  highlightedIds,
  focusId,
  isReducedMotion,
  ariaLabel,
  ghostSuffix,
  onNodeClick
}: GraphCanvasProps) {
  const containerRef = useRef<HTMLDivElement>(null);
  const graphRef = useRef<GraphRef | undefined>(undefined);
  const positionsRef = useRef(new Map<string, { x: number; y: number }>());
  const hasFittedRef = useRef(false);
  const [size, setSize] = useState<Size>({ width: 0, height: 0 });
  const [hoverId, setHoverId] = useState<string | null>(null);
  /** Forces are configured before any data is handed over (and laid out). */
  const [isForceReady, setIsForceReady] = useState(false);

  useEffect(() => {
    const container = containerRef.current;
    if (!container) {
      return undefined;
    }
    const observer = new ResizeObserver(entries => {
      const box = entries[0]?.contentRect;
      if (box) {
        setSize({
          width: Math.floor(box.width),
          height: Math.floor(box.height)
        });
      }
    });
    observer.observe(container);
    return () => observer.disconnect();
  }, []);

  // The library mutates nodes/links (positions, endpoint objects) and
  // re-heats the simulation whenever `graphData` changes identity, so it gets
  // fresh copies only when the data itself changes. Known positions are kept
  // so a refresh does not scramble the layout.
  const graphData = useMemo(() => {
    const positions = positionsRef.current;
    return {
      nodes: data.nodes.map((node): CanvasNode => {
        const known = positions.get(node.id);
        return known ? { ...node, x: known.x, y: known.y } : { ...node };
      }),
      links: data.links.map((link): CanvasLink => ({ ...link }))
    };
  }, [data]);

  useEffect(() => {
    hasFittedRef.current = false;
  }, [data]);

  const isMeasured = size.width > 0 && size.height > 0;

  useEffect(() => {
    const graph = graphRef.current;
    if (!graph || isForceReady) {
      return;
    }
    graph.d3Force('charge')?.strength?.(-140);
    graph.d3Force('link')?.distance?.(56);
    graph.d3Force('gravity', gravityForce(0.06));
    setIsForceReady(true);
  }, [isMeasured, isForceReady]);

  const activeIds = useMemo(
    () => (hoverId ? neighbourIds(data, hoverId) : null),
    [data, hoverId]
  );
  const hasSearch = highlightedIds.size > 0;

  function isDimmed(id: string): boolean {
    if (activeIds) {
      return !activeIds.has(id);
    }
    return hasSearch && !highlightedIds.has(id);
  }

  function drawNode(
    node: CanvasNode,
    context: CanvasRenderingContext2D,
    globalScale: number
  ) {
    const x = node.x ?? 0;
    const y = node.y ?? 0;
    const radius = nodeRadius(node.degree);
    const color = nodeColor(node, theme);
    const isHovered = node.id === hoverId;
    const isMatch = highlightedIds.has(node.id);
    context.globalAlpha = isDimmed(node.id) ? DIMMED_ALPHA : 1;

    context.beginPath();
    context.arc(x, y, radius, 0, 2 * Math.PI);
    if (node.kind === GRAPH_NODE_KINDS.ghost) {
      context.fillStyle = theme.halo;
      context.fill();
      context.setLineDash([2 / globalScale + 1, 2 / globalScale + 1]);
      context.lineWidth = 1.4;
      context.strokeStyle = color;
      context.stroke();
      context.setLineDash([]);
    } else {
      context.fillStyle = color;
      context.fill();
    }

    if (isMatch || node.id === focusId || isHovered) {
      context.beginPath();
      context.arc(x, y, radius + 3, 0, 2 * Math.PI);
      context.lineWidth = 1.6;
      context.strokeStyle = isMatch ? theme.linkActive : color;
      context.stroke();
    }

    const isLabelled =
      globalScale >= LABEL_ZOOM_THRESHOLD ||
      isHovered ||
      isMatch ||
      node.id === focusId ||
      (activeIds?.has(node.id) ?? false);
    if (isLabelled) {
      const fontSize = Math.max(11 / globalScale, 2.2);
      context.font = `${isHovered ? 600 : 500} ${fontSize}px ${theme.fontFamily}`;
      context.textAlign = 'center';
      context.textBaseline = 'top';
      const label =
        node.title.length > 48 ? `${node.title.slice(0, 47)}…` : node.title;
      const labelY = y + radius + 3 / globalScale + 1;
      context.lineWidth = 3 / globalScale;
      context.strokeStyle = theme.halo;
      context.strokeText(label, x, labelY);
      context.fillStyle = theme.label;
      context.fillText(label, x, labelY);
    }
    context.globalAlpha = 1;
  }

  function paintPointerArea(
    node: CanvasNode,
    color: string,
    context: CanvasRenderingContext2D
  ) {
    context.beginPath();
    context.arc(
      node.x ?? 0,
      node.y ?? 0,
      nodeRadius(node.degree) + 3,
      0,
      2 * Math.PI
    );
    context.fillStyle = color;
    context.fill();
  }

  function isLinkActive(link: CanvasLink): boolean {
    return (
      hoverId !== null &&
      (endpointId(link.source) === hoverId ||
        endpointId(link.target) === hoverId)
    );
  }

  function rememberPositions() {
    for (const node of graphData.nodes) {
      if (node.x !== undefined && node.y !== undefined) {
        positionsRef.current.set(node.id, { x: node.x, y: node.y });
      }
    }
  }

  function handleEngineStop() {
    rememberPositions();
    if (!hasFittedRef.current && graphData.nodes.length > 0) {
      hasFittedRef.current = true;
      graphRef.current?.zoomToFit(isReducedMotion ? 0 : 400, 56);
    }
  }

  return (
    <div
      ref={containerRef}
      className={
        hoverId ? 'graph-canvas graph-canvas--pointer' : 'graph-canvas'
      }
      role="img"
      aria-label={ariaLabel}
    >
      {isMeasured ? (
        <ForceGraph2D<CanvasNode, CanvasLink>
          ref={graphRef}
          graphData={isForceReady ? graphData : NO_DATA}
          width={size.width}
          height={size.height}
          backgroundColor="rgba(0,0,0,0)"
          nodeId="id"
          nodeLabel={node =>
            node.kind === GRAPH_NODE_KINDS.ghost
              ? `${node.title}${ghostSuffix}`
              : node.title
          }
          nodeCanvasObject={drawNode}
          nodePointerAreaPaint={paintPointerArea}
          linkColor={link =>
            isLinkActive(link)
              ? theme.linkActive
              : activeIds || hasSearch
                ? theme.linkDim
                : theme.link
          }
          linkWidth={link => (isLinkActive(link) ? 1.8 : 1)}
          minZoom={0.2}
          maxZoom={4}
          warmupTicks={isReducedMotion ? 220 : 20}
          cooldownTicks={isReducedMotion ? 0 : 220}
          d3VelocityDecay={0.35}
          enableNodeDrag={!isReducedMotion}
          onEngineStop={handleEngineStop}
          onNodeHover={node => setHoverId(node ? String(node.id) : null)}
          onNodeClick={node => onNodeClick(node)}
          onNodeDragEnd={rememberPositions}
        />
      ) : null}
    </div>
  );
}
