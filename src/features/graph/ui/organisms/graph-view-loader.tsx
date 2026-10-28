import { Suspense, lazy } from 'react';
import type { GraphViewProps } from './graph-view';
import { graphMessages } from '../../messages';
import './graph-view-loader.css';

/**
 * The graph pulls in `react-force-graph-2d` (and its d3/canvas stack), so it is
 * code-split: the chunk loads the first time the graph is opened.
 */
const LazyGraphView = lazy(() =>
  import('./graph-view').then(module => ({ default: module.GraphView }))
);

export function GraphViewLoader(props: GraphViewProps) {
  return (
    <Suspense
      fallback={
        <div className="graph-view-loader" aria-busy="true">
          <p className="graph-view-loader__label">{graphMessages.loading}</p>
        </div>
      }
    >
      <LazyGraphView {...props} />
    </Suspense>
  );
}
