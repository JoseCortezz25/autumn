/**
 * Text helpers that mirror the Rust core's semantics exactly
 * (`str::trim`, `char::is_control`, `chars().count()`, `uuid::Uuid::parse_str`).
 */

const LEADING_OR_TRAILING_WHITE_SPACE = /^\p{White_Space}+|\p{White_Space}+$/gu;
const CONTROL_CHARACTER = /\p{Cc}/u;
const HYPHENATED_UUID =
  /^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}$/;
const SIMPLE_UUID = /^[0-9a-fA-F]{32}$/;
const URN_PREFIX = 'urn:uuid:';

/** Same as Rust `str::trim` (Unicode `White_Space`), unlike JS `trim`. */
export function trimWhiteSpace(value: string): string {
  return value.replace(LEADING_OR_TRAILING_WHITE_SPACE, '');
}

/** Same as Rust `chars().any(char::is_control)` (general category `Cc`). */
export function hasControlCharacters(value: string): boolean {
  return CONTROL_CHARACTER.test(value);
}

/** Number of Unicode scalar values (Rust `chars().count()`). */
export function countCharacters(value: string): number {
  let count = 0;
  for (const _character of value) {
    count += 1;
  }
  return count;
}

/** UTF-8 byte length (Rust `str::len()`). */
export function utf8ByteLength(value: string): number {
  return Buffer.byteLength(value, 'utf8');
}

/**
 * Rust strings cannot hold lone surrogates; JSON can. Reject them so that what
 * is stored is exactly what the caller sent.
 */
export function isWellFormedText(value: string): boolean {
  return value.isWellFormed();
}

/**
 * Parses an identifier like `Uuid::parse_str` (hyphenated, simple, braced or
 * URN form, any case) and returns the canonical lowercase hyphenated form.
 */
export function parseUuid(raw: string): string | null {
  let candidate = trimWhiteSpace(raw);
  if (candidate.startsWith(URN_PREFIX)) {
    candidate = candidate.slice(URN_PREFIX.length);
  } else if (candidate.startsWith('{') && candidate.endsWith('}')) {
    candidate = candidate.slice(1, -1);
  }
  if (HYPHENATED_UUID.test(candidate)) {
    return candidate.toLowerCase();
  }
  if (SIMPLE_UUID.test(candidate)) {
    const hex = candidate.toLowerCase();
    return [
      hex.slice(0, 8),
      hex.slice(8, 12),
      hex.slice(12, 16),
      hex.slice(16, 20),
      hex.slice(20)
    ].join('-');
  }
  return null;
}
