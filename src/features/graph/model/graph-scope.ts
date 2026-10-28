export const GRAPH_SCOPES = { global: 'global', local: 'local' } as const;
export type GraphScope = (typeof GRAPH_SCOPES)[keyof typeof GRAPH_SCOPES];
