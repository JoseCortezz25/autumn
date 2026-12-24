import type {
  McpServer,
  ToolCallback
} from '@modelcontextprotocol/sdk/server/mcp.js';
import type { ShapeOutput } from '@modelcontextprotocol/sdk/server/zod-compat.js';
import type { ToolAnnotations } from '@modelcontextprotocol/sdk/types.js';
import type { z } from 'zod';
import { runTool } from './tool-result';
import type { RichToolPayload } from './tool-result';

/** Zod raw shape describing a tool's arguments (`{ id: z.string() }`). */
export type ToolInputShape = Record<string, z.ZodType>;

/** What a tool declares about itself, independent of any database. */
export interface ToolMetadata {
  readonly name: string;
  readonly title: string;
  readonly description: string;
  readonly inputSchema: ToolInputShape;
  readonly annotations: ToolAnnotations;
}

/** Typed authoring form: metadata plus the body run against a context. */
export interface ToolSpec<
  TContext,
  TShape extends ToolInputShape
> extends ToolMetadata {
  readonly inputSchema: TShape;
  readonly run: (
    context: TContext,
    args: ShapeOutput<TShape>
  ) => Record<string, unknown> | RichToolPayload;
}

/**
 * A declared tool. The same list feeds `McpServer` registration and the
 * `--manifest` output, so the setup screen can never drift from the server.
 */
export interface ToolDefinition<TContext> extends ToolMetadata {
  readonly register: (server: McpServer, context: TContext) => void;
}

export function defineTool<TContext, TShape extends ToolInputShape>(
  spec: ToolSpec<TContext, TShape>
): ToolDefinition<TContext> {
  const { name, title, description, inputSchema, annotations } = spec;
  return {
    name,
    title,
    description,
    inputSchema,
    annotations,
    register(server, context) {
      const callback = (args: ShapeOutput<TShape>) =>
        runTool(name, () => spec.run(context, args));
      server.registerTool(
        name,
        { title, description, inputSchema, annotations },
        callback as unknown as ToolCallback<TShape>
      );
    }
  };
}
