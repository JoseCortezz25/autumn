import { ConfirmDialog } from '@/shared/ui/molecules/confirm-dialog';

export interface PageDeleteDialogLabels {
  title: (title: string) => string;
  titleMany: (count: number) => string;
  description: (pageCount: number, descendants: number) => string;
  confirm: string;
}

export interface PageDeleteDialogProps {
  isOpen: boolean;
  /** Titles of the pages to delete (already resolved, "Untitled" included). */
  pageTitles: ReadonlyArray<string>;
  /** Notes below those pages that are deleted with them. */
  descendantCount: number;
  labels: PageDeleteDialogLabels;
  onConfirm: () => void;
  onCancel: () => void;
}

/**
 * Asks before a page whose block was removed from its parent is deleted
 * (permanently: there is no trash), naming the sub-pages deleted with it.
 */
export function PageDeleteDialog({
  isOpen,
  pageTitles,
  descendantCount,
  labels,
  onConfirm,
  onCancel
}: PageDeleteDialogProps) {
  const isSingle = pageTitles.length === 1;
  const title = isSingle
    ? labels.title(pageTitles[0] ?? '')
    : labels.titleMany(pageTitles.length);
  return (
    <ConfirmDialog
      isOpen={isOpen}
      title={title}
      description={labels.description(pageTitles.length, descendantCount)}
      confirmLabel={labels.confirm}
      isDanger
      onConfirm={onConfirm}
      onCancel={onCancel}
    />
  );
}
