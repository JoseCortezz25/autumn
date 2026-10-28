//! Persistence port for images (BLOBs in SQLite).

use super::domain::{ImageBytes, ImageId, ImageMeta, StoredImage};
use crate::features::notes::domain::NoteId;
use crate::ipc::error::AppError;

pub enum InsertImageOutcome {
    Inserted(ImageMeta),
    NoteNotFound,
}

pub trait ImageStore {
    fn insert(
        &self,
        note_id: Option<&NoteId>,
        image: ImageBytes,
        now: i64,
    ) -> Result<InsertImageOutcome, AppError>;
    fn get(&self, id: &ImageId) -> Result<Option<StoredImage>, AppError>;
}
