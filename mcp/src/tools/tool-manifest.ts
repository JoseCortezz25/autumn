import { z } from 'zod';
import { DECLARED_TOOLS, SERVER_NAME, SERVER_VERSION } from './create-server';
import type { ToolMetadata } from './tool-definition';

/**
 * Bumped whenever the manifest shape changes (the desktop app embeds a copy
 * and refuses to parse a version it does not know).
 */
export const MANIFEST_SCHEMA_VERSION = 1;

/** Command-line flag that prints the manifest instead of serving stdio. */
export const MANIFEST_FLAG = '--manifest';

export interface ToolInputManifest {
  name: string;
  /** JSON Schema type of the argument (`string`, `integer`, `string | null`). */
  type: string;
  required: boolean;
  description: string;
}

export interface ToolManifest {
  name: string;
  title: string;
  description: string;
  readOnly: boolean;
  destructive: boolean;
  idempotent: boolean;
  inputs: ToolInputManifest[];
}

export interface ServerManifest {
  name: string;
  version: string;
  schemaVersion: number;
  tools: ToolManifest[];
}

interface JsonSchemaNode {
  type?: string | string[];
  anyOf?: JsonSchemaNode[];
  description?: string;
}

function typeLabel(node: JsonSchemaNode): string {
  if (node.anyOf !== undefined) {
    return node.anyOf.map(typeLabel).join(' | ');
  }
  if (Array.isArray(node.type)) {
    return node.type.join(' | ');
  }
  return node.type ?? 'unknown';
}

function describeInputs(tool: ToolMetadata): ToolInputManifest[] {
  const schema = z.toJSONSchema(z.object(tool.inputSchema), {
    io: 'input'
  }) as { properties?: Record<string, JsonSchemaNode>; required?: string[] };
  const required = new Set(schema.required ?? []);
  return Object.entries(schema.properties ?? {}).map(([name, node]) => ({
    name,
    type: typeLabel(node),
    required: required.has(name),
    description: node.description ?? ''
  }));
}

function describeTool(tool: ToolMetadata): ToolManifest {
  const { annotations } = tool;
  return {
    name: tool.name,
    title: tool.title,
    description: tool.description,
    readOnly: annotations.readOnlyHint === true,
    destructive: annotations.destructiveHint === true,
    idempotent: annotations.idempotentHint === true,
    inputs: describeInputs(tool)
  };
}

/** The manifest derived from the exact tool list the server registers. */
export function buildManifest(
  tools: ReadonlyArray<ToolMetadata> = DECLARED_TOOLS
): ServerManifest {
  return {
    name: SERVER_NAME,
    version: SERVER_VERSION,
    schemaVersion: MANIFEST_SCHEMA_VERSION,
    tools: tools.map(describeTool)
  };
}

/** Stable text form shared by `--manifest` and the generated JSON file. */
export function serializeManifest(manifest: ServerManifest): string {
  return `${JSON.stringify(manifest, null, 2)}\n`;
}
