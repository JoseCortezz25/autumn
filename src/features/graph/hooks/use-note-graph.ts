import { useEffect, useRef, useState } from 'react';
import { getNoteGraph } from '../api/graph-client';
import type { NoteGraphDto } from '../api/graph.contracts';

export type NoteGraphStatus = 'loading' | 'ready' | 'error';

export interface NoteGraphSnapshot {
  graph: NoteGraphDto | null;
  status: NoteGraphStatus;
}

/**
 * The link graph snapshot. `revision` changes whenever notes may have changed
 * (external writes, saves); late responses for an older revision are dropped.
 */
export function useNoteGraph(revision: number): NoteGraphSnapshot {
  const [graph, setGraph] = useState<NoteGraphDto | null>(null);
  const [status, setStatus] = useState<NoteGraphStatus>('loading');
  const tokenRef = useRef(0);

  useEffect(() => {
    const token = ++tokenRef.current;
    getNoteGraph()
      .then(result => {
        if (token === tokenRef.current) {
          setGraph(result);
          setStatus('ready');
        }
      })
      .catch(() => {
        if (token === tokenRef.current) {
          setStatus('error');
        }
      });
    return () => {
      tokenRef.current += 1;
    };
  }, [revision]);

  return { graph, status };
}
