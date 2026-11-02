/** Public surface of the databases feature for other features (notes editor). */
export { createDefaultDatabase } from './api/create-default-database';
export { mountDatabaseBlock } from './ui/mount-database-block';
export type { DatabaseBlockHostOptions } from './ui/mount-database-block';
export {
  buildDatabaseBlock,
  findDatabaseBlocks,
  parseDatabaseFence
} from './model/database-block';
export type { DatabaseBlock } from './model/database-block';
export { useWorkspaceDatabases } from './hooks/use-workspace-databases';
