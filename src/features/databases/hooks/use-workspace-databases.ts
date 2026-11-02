import { useEffect, useState } from 'react';
import { listDatabases } from '../api/database-client';
import type { DatabaseSummaryDto } from '../api/database.contracts';

export interface WorkspaceDatabases {
  /** Every database in the workspace; empty until loaded or when loading failed. */
  databases: DatabaseSummaryDto[];
}

/**
 * All databases of the workspace, for the row "Move to" targets and crumbs.
 * Reloads whenever `reloadKey` changes (the caller passes the selected note id,
 * so a renamed database shows its new name the next time a note is opened).
 */
export function useWorkspaceDatabases(reloadKey?: unknown): WorkspaceDatabases {
  const [databases, setDatabases] = useState<DatabaseSummaryDto[]>([]);

  useEffect(() => {
    let isActive = true;
    listDatabases().then(
      loaded => {
        if (isActive) {
          setDatabases(loaded);
        }
      },
      () => {
        if (isActive) {
          setDatabases([]);
        }
      }
    );
    return () => {
      isActive = false;
    };
  }, [reloadKey]);

  return { databases };
}
