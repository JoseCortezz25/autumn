/** Current wall-clock time as Unix epoch milliseconds (same unit as Rust `now_millis`). */
export function nowMillis(): number {
  return Date.now();
}
