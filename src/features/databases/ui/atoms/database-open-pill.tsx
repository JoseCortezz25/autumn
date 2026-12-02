export interface DatabaseOpenPillProps {
  text: string;
  ariaLabel: string;
  onOpen: () => void;
}

/** Notion's "OPEN" pill at the end of a row title: opens the row as a page. */
export function DatabaseOpenPill({
  text,
  ariaLabel,
  onOpen
}: DatabaseOpenPillProps) {
  return (
    <button
      type="button"
      className="database-open-pill"
      aria-label={ariaLabel}
      onClick={onOpen}
    >
      {text}
    </button>
  );
}
