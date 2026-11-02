import { useDatabaseActions } from '../../hooks/use-database-actions';
import { useWorkspaceDatabases } from '../../hooks/use-workspace-databases';
import { useDatabaseRows } from '../../hooks/use-database-rows';
import { buildDatabaseBlock } from '../../model/database-block';
import { databaseMessages } from '../../messages';
import { DatabaseTable } from './database-table';
import type { MoveTarget } from './database-table';
import '../database-block.css';

export interface DatabaseBlockProps {
  databaseId: string;
  onOpenNote: (noteId: string) => void;
}

/**
 * Loads one embedded database and shows its table, or a localized state.
 * Row move targets are every database in the workspace.
 */
export function DatabaseBlock({ databaseId, onOpenNote }: DatabaseBlockProps) {
  const { state, refetch } = useDatabaseRows(databaseId);
  const actions = useDatabaseActions(refetch);
  const { databases } = useWorkspaceDatabases();

  if (state.kind === 'loading') {
    return (
      <div className="database-block database-block--status" aria-busy="true">
        <p>{databaseMessages.loading}</p>
      </div>
    );
  }

  if (state.kind === 'ready') {
    const moveTargets: MoveTarget[] = databases
      .filter(target => target.id !== databaseId)
      .map(target => ({
        id: target.id,
        name: databaseMessages.rowActions.moveTargetLabel(
          target.name,
          target.hostTitle
        )
      }));
    return (
      <DatabaseTable
        snapshot={state.snapshot}
        moveTargets={moveTargets}
        actions={actions}
        onOpenNote={onOpenNote}
      />
    );
  }

  if (state.kind === 'missing') {
    return (
      <div className="database-block database-block--status" role="alert">
        <p>{databaseMessages.missing}</p>
      </div>
    );
  }

  return (
    <div className="database-block database-block--status" role="alert">
      <p>{state.message}</p>
      <pre className="database-block__source">
        {buildDatabaseBlock(databaseId)}
      </pre>
    </div>
  );
}
