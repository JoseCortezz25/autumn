import type { Database } from 'bun:sqlite';
import type { ImageAsset, ImageId, ImageSummary } from './image-domain';

interface ImageSummaryRow {
  id: string;
  note_id: string | null;
  mime: string;
  size: number;
  created_at: number;
}

interface ImageRow extends ImageSummaryRow {
  bytes: Uint8Array;
}

export interface ListImagesQuery {
  noteId?: string;
  limit?: number;
  offset?: number;
}

export interface ImageListPage {
  images: ImageSummary[];
  total: number;
  hasMore: boolean;
}

function toSummary(row: ImageSummaryRow): ImageSummary {
  return {
    id: row.id as ImageId,
    noteId: row.note_id,
    mime: row.mime,
    size: row.size,
    createdAt: row.created_at
  };
}

/** Read-only SQLite adapter for app-managed images. */
export class ImageRepository {
  readonly #database: Database;

  constructor(database: Database) {
    this.#database = database;
  }

  list(query: ListImagesQuery = {}): ImageListPage {
    const run = this.#database.transaction((): ImageListPage => {
      const conditions: string[] = [];
      const params: (string | number)[] = [];
      if (query.noteId !== undefined) {
        conditions.push('note_id = ?');
        params.push(query.noteId);
      }
      const where =
        conditions.length > 0 ? ` WHERE ${conditions.join(' AND ')}` : '';
      const countRow = this.#database
        .query<{ total: number }, (string | number)[]>(
          `SELECT COUNT(*) AS total FROM images${where}`
        )
        .get(...params);
      const total = countRow?.total ?? 0;
      const offset = query.offset ?? 0;
      let limitClause = '';
      const selectParams = [...params];
      if (query.limit !== undefined) {
        limitClause = ' LIMIT ? OFFSET ?';
        selectParams.push(query.limit, offset);
      } else if (offset > 0) {
        limitClause = ' LIMIT -1 OFFSET ?';
        selectParams.push(offset);
      }
      const images = this.#database
        .query<ImageSummaryRow, (string | number)[]>(
          `SELECT id, note_id, mime, size, created_at FROM images${where} ` +
            `ORDER BY created_at DESC, id ASC${limitClause}`
        )
        .all(...selectParams)
        .map(toSummary);
      return {
        images,
        total,
        hasMore: offset + images.length < total
      };
    });
    return run.deferred();
  }

  get(id: ImageId): ImageAsset | null {
    const row = this.#database
      .query<ImageRow, [string]>(
        'SELECT id, note_id, mime, size, created_at, bytes FROM images WHERE id = ?'
      )
      .get(id);
    if (row === null) {
      return null;
    }
    return {
      ...toSummary(row),
      bytes: row.bytes
    };
  }
}
