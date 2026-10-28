import './blank-page-mark.css';

/**
 * Decorative mark: a sheet resting on another, with two written lines and an
 * accent line whose caret blinks (static under reduced motion).
 */
export function BlankPageMark() {
  return (
    <svg
      className="blank-page-mark"
      viewBox="0 0 72 72"
      width="72"
      height="72"
      aria-hidden="true"
      focusable="false"
    >
      <rect
        className="blank-page-mark__under"
        x="17"
        y="9"
        width="40"
        height="52"
        rx="6"
        transform="rotate(-7 37 35)"
      />
      <path
        className="blank-page-mark__sheet"
        d="M21 12h22l12 12v34a5 5 0 0 1-5 5H21a5 5 0 0 1-5-5V17a5 5 0 0 1 5-5z"
      />
      <path className="blank-page-mark__fold" d="M43 12v8a4 4 0 0 0 4 4h8" />
      <path className="blank-page-mark__line" d="M24 33h20M24 41h24" />
      <path className="blank-page-mark__accent" d="M24 49h11" />
      <path className="blank-page-mark__caret" d="M39 45.5v7" />
    </svg>
  );
}
