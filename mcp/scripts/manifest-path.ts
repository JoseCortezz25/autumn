import { resolve } from 'node:path';

/** Generated tool manifest embedded by the Rust `mcp` feature. */
export const MANIFEST_PATH = resolve(
  import.meta.dir,
  '../../src-tauri/src/features/mcp/mcp-manifest.json'
);
