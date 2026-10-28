/**
 * Compiles the MCP server into a single executable named the way Tauri expects
 * sidecars: `src-tauri/binaries/notacion-mcp-<target-triple>[.exe]`, and
 * writes the tool manifest the desktop app embeds (`include_str!`) for its
 * AI / MCP setup screen. Both come from the same tool declarations.
 */
import { mkdirSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { buildManifest, serializeManifest } from '../src/tools/tool-manifest';
import { MANIFEST_PATH } from './manifest-path';

const PACKAGE_ROOT = resolve(import.meta.dir, '..');
const BINARIES_DIRECTORY = resolve(PACKAGE_ROOT, '../src-tauri/binaries');
const BINARY_NAME = 'notacion-mcp';

/** Rust target triple -> Bun `--compile` target. */
const BUN_TARGETS: Readonly<Record<string, string>> = {
  'aarch64-apple-darwin': 'bun-darwin-arm64',
  'x86_64-apple-darwin': 'bun-darwin-x64',
  'x86_64-unknown-linux-gnu': 'bun-linux-x64',
  'aarch64-unknown-linux-gnu': 'bun-linux-arm64',
  'x86_64-pc-windows-msvc': 'bun-windows-x64'
};

function run(command: string[]): string {
  const result = Bun.spawnSync(command, { stderr: 'inherit' });
  if (result.exitCode !== 0) {
    throw new Error(`Command failed: ${command.join(' ')}`);
  }
  return result.stdout.toString().trim();
}

function hostTargetTriple(): string {
  const verbose = run(['rustc', '-vV']);
  const hostLine = verbose.split('\n').find(line => line.startsWith('host:'));
  if (hostLine === undefined) {
    throw new Error('Could not read the host target triple from `rustc -vV`.');
  }
  return hostLine.slice('host:'.length).trim();
}

/** Tauri exports the triple it is building for to `beforeBuildCommand`. */
function targetTriple(): string {
  const fromTauri = process.env.TAURI_ENV_TARGET_TRIPLE;
  return fromTauri !== undefined && fromTauri !== ''
    ? fromTauri
    : hostTargetTriple();
}

const triple = targetTriple();
const bunTarget = BUN_TARGETS[triple];
if (bunTarget === undefined) {
  throw new Error(`Unsupported target triple for the MCP sidecar: ${triple}`);
}
const extension = triple.includes('windows') ? '.exe' : '';
const outfile = resolve(
  BINARIES_DIRECTORY,
  `${BINARY_NAME}-${triple}${extension}`
);

mkdirSync(BINARIES_DIRECTORY, { recursive: true });
run([
  process.execPath,
  'build',
  resolve(PACKAGE_ROOT, 'src/index.ts'),
  '--compile',
  '--minify',
  `--target=${bunTarget}`,
  '--outfile',
  outfile
]);
process.stdout.write(`Built ${outfile}\n`);

writeFileSync(MANIFEST_PATH, serializeManifest(buildManifest()));
process.stdout.write(`Wrote ${MANIFEST_PATH}\n`);
