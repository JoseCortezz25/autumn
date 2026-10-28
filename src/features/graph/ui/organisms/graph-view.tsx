import { useMemo, useState } from 'react';
import { useNoteGraph } from '../../hooks/use-note-graph';
import { useGraphTheme } from '../../hooks/use-graph-theme';
import { usePrefersReducedMotion } from '../../hooks/use-prefers-reduced-motion';
import {
  EMPTY_GRAPH,
  GRAPH_NODE_KINDS,
  buildGraphData,
  filterGraph,
  localGraph,
  searchMatches
} from '../../model/graph-data';
import type { GraphNode } from '../../model/graph-data';
import { graphMessages } from '../../messages';
import { GraphCanvas } from '../molecules/graph-canvas';
import { ToggleChip } from '../atoms/toggle-chip';
import { SegmentedControl } from '@/shared/ui/molecules/segmented-control';
import { IconButton } from '@/shared/ui/atoms/icon-button';
import { Icon } from '@/shared/ui/atoms/icon';
import { TextInput } from '@/shared/ui/atoms/text-input';
import './graph-view.css';

export const GRAPH_SCOPES = { global: 'global', local: 'local' } as const;
export type GraphScope = (typeof GRAPH_SCOPES)[keyof typeof GRAPH_SCOPES];

type DepthOption = '1' | '2';

export interface GraphViewProps {
  /** Note the local graph is centred on (the open note), if any. */
  centerNoteId: string | null;
  initialScope: GraphScope;
  /** Bumped by the shell whenever notes may have changed. */
  revision: number;
  closeShortcut: string;
  onOpenNote: (noteId: string) => void;
  /** A ghost node was clicked: create the note with that title. */
  onCreateNote: (title: string) => void;
  onClose: () => void;
}

/** Knowledge graph of `[[links]]`: global or around one note, filterable. */
export function GraphView({
  centerNoteId,
  initialScope,
  revision,
  closeShortcut,
  onOpenNote,
  onCreateNote,
  onClose
}: GraphViewProps) {
  const snapshot = useNoteGraph(revision);
  const theme = useGraphTheme();
  const isReducedMotion = usePrefersReducedMotion();
  const [scope, setScope] = useState<GraphScope>(
    centerNoteId ? initialScope : GRAPH_SCOPES.global
  );
  const [depth, setDepth] = useState<DepthOption>('1');
  const [isShowingOrphans, setIsShowingOrphans] = useState(true);
  const [isShowingGhosts, setIsShowingGhosts] = useState(true);
  const [query, setQuery] = useState('');

  const isLocal = scope === GRAPH_SCOPES.local && centerNoteId !== null;

  // The canvas re-heats its simulation whenever `data` changes identity, so
  // the derived graph is memoized on its real inputs (not on every render).
  const data = useMemo(() => {
    if (!snapshot.graph) {
      return EMPTY_GRAPH;
    }
    const built = buildGraphData(snapshot.graph);
    if (isLocal) {
      const withoutGhosts = filterGraph(built, {
        showGhosts: isShowingGhosts,
        showOrphans: true
      });
      return localGraph(withoutGhosts, centerNoteId, Number(depth));
    }
    return filterGraph(built, {
      showGhosts: isShowingGhosts,
      showOrphans: isShowingOrphans
    });
  }, [
    snapshot.graph,
    isLocal,
    centerNoteId,
    depth,
    isShowingGhosts,
    isShowingOrphans
  ]);

  const highlightedIds = useMemo(
    () => searchMatches(data, query),
    [data, query]
  );

  function handleNodeClick(node: GraphNode) {
    if (node.kind === GRAPH_NODE_KINDS.ghost) {
      onCreateNote(node.title);
    } else {
      onOpenNote(node.id);
    }
  }

  const noteCount = snapshot.graph?.notes.length ?? 0;

  function renderBody() {
    if (snapshot.status === 'error') {
      return (
        <p className="graph-view__message" role="alert">
          {graphMessages.loadFailed}
        </p>
      );
    }
    if (snapshot.status === 'loading' && !snapshot.graph) {
      return <p className="graph-view__message">{graphMessages.loading}</p>;
    }
    if (noteCount === 0) {
      return (
        <div className="graph-view__empty">
          <span className="graph-view__empty-icon">
            <Icon name="graph" size={26} />
          </span>
          <h2>{graphMessages.emptyTitle}</h2>
          <p>{graphMessages.emptyDescription}</p>
        </div>
      );
    }
    if (data.nodes.length === 0) {
      return (
        <p className="graph-view__message">{graphMessages.emptyFiltered}</p>
      );
    }
    return (
      <GraphCanvas
        data={data}
        theme={theme}
        highlightedIds={highlightedIds}
        focusId={isLocal ? centerNoteId : null}
        isReducedMotion={isReducedMotion}
        ariaLabel={graphMessages.canvasLabel(
          data.nodes.length,
          data.links.length
        )}
        ghostSuffix={graphMessages.ghostSuffix}
        onNodeClick={handleNodeClick}
      />
    );
  }

  return (
    <section className="graph-view" aria-label={graphMessages.title}>
      <div className="graph-view__toolbar">
        <div className="graph-view__group">
          <span className="graph-view__title">
            <Icon name="graph" size={15} />
            {graphMessages.title}
          </span>
          {centerNoteId ? (
            <SegmentedControl<GraphScope>
              options={[
                { value: GRAPH_SCOPES.global, label: graphMessages.modeGlobal },
                { value: GRAPH_SCOPES.local, label: graphMessages.modeLocal }
              ]}
              value={isLocal ? GRAPH_SCOPES.local : GRAPH_SCOPES.global}
              ariaLabel={graphMessages.modeLabel}
              onChange={setScope}
            />
          ) : null}
          {isLocal ? (
            <SegmentedControl<DepthOption>
              options={[
                { value: '1', label: graphMessages.depth(1) },
                { value: '2', label: graphMessages.depth(2) }
              ]}
              value={depth}
              ariaLabel={graphMessages.depthLabel}
              onChange={setDepth}
            />
          ) : null}
        </div>
        <div className="graph-view__group">
          {isLocal ? null : (
            <ToggleChip
              label={graphMessages.showOrphans}
              hint={graphMessages.showOrphansHint}
              isPressed={isShowingOrphans}
              onToggle={() => setIsShowingOrphans(value => !value)}
            />
          )}
          <ToggleChip
            label={graphMessages.showGhosts}
            hint={graphMessages.showGhostsHint}
            isPressed={isShowingGhosts}
            onToggle={() => setIsShowingGhosts(value => !value)}
          />
          <div className="graph-view__search">
            <Icon name="search" size={13} className="graph-view__search-icon" />
            <TextInput
              type="search"
              value={query}
              aria-label={graphMessages.searchLabel}
              placeholder={graphMessages.searchPlaceholder}
              className="graph-view__search-input"
              onChange={event => setQuery(event.target.value)}
              onKeyDown={event => {
                if (event.key === 'Escape' && query) {
                  event.preventDefault();
                  event.stopPropagation();
                  setQuery('');
                }
              }}
            />
          </div>
          <IconButton
            icon="close"
            label={graphMessages.close(closeShortcut)}
            onClick={onClose}
          />
        </div>
      </div>
      <div className="graph-view__stage">{renderBody()}</div>
    </section>
  );
}
