/**
 * Quoting for values pasted into agent configuration: JSON strings, TOML
 * basic strings and shell arguments. Paths may contain spaces, quotes,
 * backslashes (Windows) or `$`.
 */

/** JSON string literal (backslashes and quotes escaped). */
export function toJsonString(value: string): string {
  return JSON.stringify(value);
}

const TOML_ESCAPES: Readonly<Record<string, string>> = {
  '\\': '\\\\',
  '"': '\\"',
  '\b': '\\b',
  '\t': '\\t',
  '\n': '\\n',
  '\f': '\\f',
  '\r': '\\r'
};

/** TOML basic string (`"..."`); other control characters become `\uXXXX`. */
export function toTomlString(value: string): string {
  let escaped = '';
  for (const char of value) {
    const mapped = TOML_ESCAPES[char];
    if (mapped !== undefined) {
      escaped += mapped;
      continue;
    }
    const code = char.codePointAt(0) ?? 0;
    escaped +=
      code < 0x20 || code === 0x7f
        ? `\\u${code.toString(16).padStart(4, '0')}`
        : char;
  }
  return `"${escaped}"`;
}

const TOML_BARE_KEY = /^[A-Za-z0-9_-]+$/;

/** TOML key: bare when possible, quoted otherwise. */
export function toTomlKey(key: string): string {
  return TOML_BARE_KEY.test(key) ? key : toTomlString(key);
}

/**
 * One shell argument. POSIX shells get single quotes (nothing expands inside;
 * `'` becomes `'\''`). Windows (cmd and PowerShell) gets double quotes;
 * Windows paths cannot contain `"`.
 */
export function toShellArgument(value: string, isWindows: boolean): string {
  if (isWindows) {
    return `"${value.replace(/"/g, '\\"')}"`;
  }
  return `'${value.replace(/'/g, `'\\''`)}'`;
}
