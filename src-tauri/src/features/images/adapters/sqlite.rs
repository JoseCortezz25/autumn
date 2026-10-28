//! SQLite adapter storing images as BLOBs.

use crate::features::images::domain::{ImageBytes, ImageId, ImageMeta, StoredImage};
use crate::features::images::ports::{ImageStore, InsertImageOutcome};
use crate::features::notes::domain::NoteId;
use crate::ipc::error::AppError;
use crate::persistence::Database;
use rusqlite::{OptionalExtension, params};
use std::sync::Arc;

pub struct SqliteImageStore {
    database: Arc<Database>,
}

impl SqliteImageStore {
    pub fn new(database: Arc<Database>) -> Self {
        Self { database }
    }
}

impl ImageStore for SqliteImageStore {
    fn insert(
        &self,
        note_id: Option<&NoteId>,
        image: ImageBytes,
        now: i64,
    ) -> Result<InsertImageOutcome, AppError> {
        self.database.with_connection(|conn| {
            let tx = conn.transaction()?;
            if let Some(note_id) = note_id {
                let exists = tx
                    .query_row(
                        "SELECT 1 FROM notes WHERE id = ?1",
                        params![note_id.as_str()],
                        |_| Ok(()),
                    )
                    .optional()?
                    .is_some();
                if !exists {
                    return Ok(InsertImageOutcome::NoteNotFound);
                }
            }
            let id = ImageId::generate();
            let size = i64::try_from(image.bytes.len())
                .map_err(|_| AppError::validation("The image is too large."))?;
            tx.execute(
                "INSERT INTO images (id, note_id, mime, bytes, size, created_at) \
                 VALUES (?1, ?2, ?3, ?4, ?5, ?6)",
                params![
                    id.as_str(),
                    note_id.map(NoteId::as_str),
                    image.mime.as_str(),
                    image.bytes,
                    size,
                    now
                ],
            )?;
            tx.commit()?;
            Ok(InsertImageOutcome::Inserted(ImageMeta {
                id,
                mime: image.mime.as_str().to_owned(),
                size,
                created_at: now,
            }))
        })
    }

    fn get(&self, id: &ImageId) -> Result<Option<StoredImage>, AppError> {
        self.database.with_connection(|conn| {
            Ok(conn
                .query_row(
                    "SELECT mime, bytes FROM images WHERE id = ?1",
                    params![id.as_str()],
                    |row| {
                        Ok(StoredImage {
                            mime: row.get(0)?,
                            bytes: row.get(1)?,
                        })
                    },
                )
                .optional()?)
        })
    }
}
