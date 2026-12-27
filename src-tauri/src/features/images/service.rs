//! Image use cases.

use super::domain::{ImageBytes, ImageId, ImageMeta, StoredImage};
use super::ports::{ImageStore, InsertImageOutcome};
use crate::features::notes::domain::NoteId;
use crate::ipc::error::AppError;
use crate::persistence::now_millis;

pub fn add_image(
    store: &dyn ImageStore,
    note_id: Option<&str>,
    mime: &str,
    bytes: Vec<u8>,
) -> Result<ImageMeta, AppError> {
    let note_id = note_id.map(NoteId::parse).transpose()?;
    let image = ImageBytes::parse(mime, bytes)?;
    match store.insert(note_id.as_ref(), image, now_millis())? {
        InsertImageOutcome::Inserted(meta) => Ok(meta),
        InsertImageOutcome::NoteNotFound => Err(AppError::not_found("The note does not exist.")),
    }
}

pub fn get_image(store: &dyn ImageStore, image_id: &str) -> Result<StoredImage, AppError> {
    let id = ImageId::parse(image_id)?;
    store
        .get(&id)?
        .ok_or_else(|| AppError::not_found("The image does not exist."))
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::features::images::adapters::sqlite::SqliteImageStore;
    use crate::features::images::domain::fixtures::png_bytes;
    use crate::features::notes::adapters::sqlite::SqliteNoteRepository;
    use crate::features::notes::service::{self as note_service, CreateNoteInput};
    use crate::ipc::error::ErrorCode;
    use crate::persistence::Database;
    use std::sync::Arc;

    #[test]
    fn stores_and_reads_back_image_for_existing_note() {
        let db = Arc::new(Database::open_in_memory().expect("db"));
        let store = SqliteImageStore::new(db.clone());
        let notes = SqliteNoteRepository::new(db);
        let note = note_service::create_note(
            &notes,
            CreateNoteInput {
                title: None,
                content: None,
                group_id: None,
                parent_id: None,
                ..Default::default()
            },
        )
        .expect("note");

        let meta =
            add_image(&store, Some(note.id.as_str()), "image/png", png_bytes()).expect("add");
        assert_eq!(meta.mime, "image/png");
        assert_eq!(meta.size, png_bytes().len() as i64);

        let stored = get_image(&store, meta.id.as_str()).expect("get");
        assert_eq!(stored.bytes, png_bytes());
        assert_eq!(stored.mime, "image/png");
    }

    #[test]
    fn rejects_unknown_note_invalid_ids_and_svg() {
        let store = SqliteImageStore::new(Arc::new(Database::open_in_memory().expect("db")));
        let missing = NoteId::generate();
        assert_eq!(
            add_image(&store, Some(missing.as_str()), "image/png", png_bytes())
                .expect_err("missing note")
                .code,
            ErrorCode::NotFound
        );
        assert_eq!(
            add_image(&store, None, "image/svg+xml", b"<svg/>".to_vec())
                .expect_err("svg")
                .code,
            ErrorCode::ValidationFailed
        );
        assert_eq!(
            get_image(&store, "../../etc/passwd")
                .expect_err("traversal")
                .code,
            ErrorCode::ValidationFailed
        );
        assert_eq!(
            get_image(&store, ImageId::generate().as_str())
                .expect_err("missing")
                .code,
            ErrorCode::NotFound
        );
    }
}
