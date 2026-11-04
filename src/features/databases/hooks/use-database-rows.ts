import { useEffect, useState } from 'react';
import { listDatabaseRows } from '../api/database-client';
import type { DatabaseRowsDto } from '../api/database.contracts';
import { databaseMessages } from '../messages';
import { toAppError } from '@/shared/ipc/app-error';
import { getSharedErrorMessage } from '@/shared/i18n/messages';
import { useNotesChanged } from '@/features/notes/hooks/use-notes-changed';

export type DatabaseRowsState =
  | { kind: 'loading' }
  | { kind: 'ready'; snapshot: DatabaseRowsDto }
  | { kind: 'missing' }
  | { kind: 'failed'; message: string };

/**
 * Loads a database with its rows. Callers key the component by `databaseId`,
 * so a new id starts from `loading`. `refetch` reloads after a mutation and
 * keeps the last snapshot on screen until the new one arrives.
 */
export function useDatabaseRows(databaseId: string): {
  state: DatabaseRowsState;
  refetch: () => void;
} {
  const [reloadCount, setReloadCount] = useState(0);
  const [state, setState] = useState<DatabaseRowsState>({ kind: 'loading' });

  useNotesChanged(() => setReloadCount(count => count + 1));

  useEffect(() => {
    let isActive = true;
    listDatabaseRows(databaseId)
      .then(snapshot => {
        if (isActive) {
          setState({ kind: 'ready', snapshot });
        }
      })
      .catch((error: unknown) => {
        if (!isActive) {
          return;
        }
        const appError = toAppError(error);
        setState(
          appError.code === 'not_found'
            ? { kind: 'missing' }
            : {
                kind: 'failed',
                message: `${databaseMessages.loadFailed} ${getSharedErrorMessage(appError.code)}`
              }
        );
      });
    return () => {
      isActive = false;
    };
  }, [databaseId, reloadCount]);

  return {
    state,
    refetch: () => setReloadCount(count => count + 1)
  };
}
