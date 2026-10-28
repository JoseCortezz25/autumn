import type { McpToolDto } from '../api/mcp.contracts';

/** How much a tool can change: drives the badge and the section it lives in. */
export const TOOL_KINDS = {
  read: 'read',
  write: 'write',
  destructive: 'destructive'
} as const;

export type ToolKind = (typeof TOOL_KINDS)[keyof typeof TOOL_KINDS];

const KIND_ORDER: ReadonlyArray<ToolKind> = [
  TOOL_KINDS.read,
  TOOL_KINDS.write,
  TOOL_KINDS.destructive
];

/** Destructive wins over read-only, so a contradictory hint never hides risk. */
export function toolKind(tool: McpToolDto): ToolKind {
  if (tool.isDestructive) {
    return TOOL_KINDS.destructive;
  }
  return tool.isReadOnly ? TOOL_KINDS.read : TOOL_KINDS.write;
}

export interface ToolGroup {
  kind: ToolKind;
  tools: McpToolDto[];
}

/** Read, Write, Destructive (empty groups dropped); manifest order inside. */
export function groupToolsByKind(
  tools: ReadonlyArray<McpToolDto>
): ToolGroup[] {
  return KIND_ORDER.map(kind => ({
    kind,
    tools: tools.filter(tool => toolKind(tool) === kind)
  })).filter(group => group.tools.length > 0);
}
