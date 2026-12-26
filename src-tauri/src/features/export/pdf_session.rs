//! PDF export sessions. The webview renders each note as a PDF, but Rust owns
//! where the files go and what they are called:
//!
//! 1. `start` runs after the folder picker. It creates the same folders as the
//!    `.md` export and remembers which notes the export may write.
//! 2. `write` stores one note's PDF. The file name comes from the note title
//!    read from SQLite when the export started, never from the webview, and
//!    each planned note is written at most once.
//! 3. `finish` reports what was written and forgets the session.
//!
//! One session is active at a time: starting a new one replaces a session the
//! webview abandoned (for example after a reload), so nothing leaks.

use super::adapters::filesystem::ExportFolder;
use super::domain::{
    CollisionStyle, MAX_PDF_EXPORT_NOTES, PDF_EXTENSION, check_pdf_bytes, sanitize_file_stem,
};
use super::service::{ExportPlan, ExportReport, create_layout};
use crate::features::notes::domain::{Note, NoteId};
use crate::features::text_rules;
use crate::ipc::error::AppError;
use std::collections::HashMap;
use std::path::Path;
use std::sync::{Mutex, MutexGuard};

/// A note that may still be written: its folder and its stored title.
struct PendingPdf {
    folder: usize,
    title: String,
}

struct PdfExportSession {
    id: String,
    folders: Vec<ExportFolder>,
    /// Planned notes not written yet.
    pending: HashMap<NoteId, PendingPdf>,
    notes_written: u32,
    folder_name: String,
}

/// What the webview needs to render: the session id and the notes, in the
/// order of the `.md` export.
pub struct StartedPdfExport {
    pub session_id: String,
    pub notes: Vec<Note>,
}

/// Fails before the folder picker when the plan holds too many notes.
pub fn check_plan_size(plan: &ExportPlan) -> Result<(), AppError> {
    if plan.note_count() > MAX_PDF_EXPORT_NOTES {
        return Err(AppError::validation(format!(
            "A PDF export can include at most {MAX_PDF_EXPORT_NOTES} notes."
        )));
    }
    Ok(())
}

fn unknown_session() -> AppError {
    AppError::not_found("The PDF export is no longer active.")
}

fn parse_session_id(raw: &str) -> Result<String, AppError> {
    text_rules::parse_uuid(raw).ok_or_else(|| AppError::validation("The export id is not valid."))
}

/// The active PDF export, shared by the three PDF export commands.
#[derive(Default)]
pub struct PdfExportSessions {
    active: Mutex<Option<PdfExportSession>>,
}

impl PdfExportSessions {
    fn lock(&self) -> Result<MutexGuard<'_, Option<PdfExportSession>>, AppError> {
        self.active
            .lock()
            .map_err(|_| AppError::internal("The PDF export state is unavailable."))
    }

    /// Creates the export folders inside `destination` and opens a session
    /// for the plan's notes, replacing any earlier session.
    pub fn start(
        &self,
        plan: &ExportPlan,
        destination: &Path,
    ) -> Result<StartedPdfExport, AppError> {
        check_plan_size(plan)?;
        let layout = create_layout(plan, destination)?;
        let mut folders = Vec::with_capacity(layout.folders.len());
        let mut pending = HashMap::new();
        let mut notes = Vec::with_capacity(plan.note_count());
        for (index, (folder, folder_notes)) in layout.folders.into_iter().enumerate() {
            folders.push(folder);
            for note in folder_notes {
                pending.insert(
                    note.id.clone(),
                    PendingPdf {
                        folder: index,
                        title: note.title.clone(),
                    },
                );
                notes.push(note.clone());
            }
        }
        let session_id = uuid::Uuid::new_v4().hyphenated().to_string();
        *self.lock()? = Some(PdfExportSession {
            id: session_id.clone(),
            folders,
            pending,
            notes_written: 0,
            folder_name: layout.folder_name,
        });
        Ok(StartedPdfExport { session_id, notes })
    }

    /// Writes one note's PDF into its folder as `<title>.pdf` (collision
    /// suffixed, never overwriting). The bytes are checked before the session
    /// is touched. The lock is held for the write, which runs on the blocking
    /// pool (never across an `.await`); exports write one file at a time.
    pub fn write(&self, session_id: &str, note_id: &str, bytes: &[u8]) -> Result<(), AppError> {
        check_pdf_bytes(bytes)?;
        let session_id = parse_session_id(session_id)?;
        let note_id = NoteId::parse(note_id)?;
        let mut guard = self.lock()?;
        let session = guard
            .as_mut()
            .filter(|session| session.id == session_id)
            .ok_or_else(unknown_session)?;
        let pending = session.pending.get(&note_id).ok_or_else(|| {
            AppError::validation("The note is not part of this export or was already written.")
        })?;
        let folder = session
            .folders
            .get_mut(pending.folder)
            .ok_or_else(|| AppError::internal("The export folder is missing."))?;
        folder.write_new_file(
            &sanitize_file_stem(&pending.title),
            PDF_EXTENSION,
            CollisionStyle::Parenthesized,
            bytes,
        )?;
        session.pending.remove(&note_id);
        session.notes_written += 1;
        Ok(())
    }

    /// Ends the session and reports what it wrote. An unknown id leaves the
    /// active session untouched.
    pub fn finish(&self, session_id: &str) -> Result<ExportReport, AppError> {
        let session_id = parse_session_id(session_id)?;
        let mut guard = self.lock()?;
        let is_active = guard
            .as_ref()
            .is_some_and(|session| session.id == session_id);
        let session = match guard.take() {
            Some(session) if is_active => session,
            other => {
                *guard = other;
                return Err(unknown_session());
            }
        };
        Ok(ExportReport {
            notes_written: session.notes_written,
            images_written: 0,
            missing_images: 0,
            folder_name: session.folder_name,
        })
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::features::export::domain::ALL_NOTES_FOLDER_NAME;
    use crate::features::export::service::{ExportScope, plan_export};
    use crate::features::groups::adapters::sqlite::SqliteGroupRepository;
    use crate::features::groups::service as group_service;
    use crate::features::notes::adapters::sqlite::SqliteNoteRepository;
    use crate::features::notes::service::{self as note_service, CreateNoteInput};
    use crate::ipc::error::ErrorCode;
    use crate::persistence::Database;
    use std::fs;
    use std::path::PathBuf;
    use std::sync::Arc;

    const PDF: &[u8] = b"%PDF-1.3\n%%EOF\n";
    const UNKNOWN_ID: &str = "11111111-2222-4333-8444-555555555555";

    struct Fixture {
        notes: SqliteNoteRepository,
        groups: SqliteGroupRepository,
        sessions: PdfExportSessions,
        dir: PathBuf,
    }

    impl Fixture {
        fn new() -> Self {
            let database = Arc::new(Database::open_in_memory().expect("db"));
            let dir = std::env::temp_dir().join(format!("autumn-pdf-{}", uuid::Uuid::new_v4()));
            fs::create_dir_all(&dir).expect("temp dir");
            Self {
                notes: SqliteNoteRepository::new(database.clone()),
                groups: SqliteGroupRepository::new(database),
                sessions: PdfExportSessions::default(),
                dir,
            }
        }

        fn note(&self, title: &str, group_id: Option<&str>) -> Note {
            note_service::create_note(
                &self.notes,
                CreateNoteInput {
                    title: Some(title),
                    content: Some(format!("# {title}")),
                    group_id,
                    parent_id: None,
                    ..Default::default()
                },
            )
            .expect("create note")
        }

        fn start(&self, scope: ExportScope) -> StartedPdfExport {
            let plan = plan_export(&self.notes, &self.groups, &scope).expect("plan");
            self.sessions.start(&plan, &self.dir).expect("start")
        }

        fn write_all(&self, started: &StartedPdfExport) {
            for note in &started.notes {
                self.sessions
                    .write(&started.session_id, note.id.as_str(), PDF)
                    .expect("write");
            }
        }

        fn names_in(&self, relative: &str) -> Vec<String> {
            let mut names: Vec<String> = fs::read_dir(self.dir.join(relative))
                .expect("list")
                .filter_map(Result::ok)
                .map(|entry| entry.file_name().to_string_lossy().into_owned())
                .collect();
            names.sort();
            names
        }
    }

    impl Drop for Fixture {
        fn drop(&mut self) {
            let _ = fs::remove_dir_all(&self.dir);
        }
    }

    #[test]
    fn writes_one_pdf_per_note_named_from_the_stored_title() {
        let fixture = Fixture::new();
        let note = fixture.note("Trip / Lisbon", None);
        let started = fixture.start(ExportScope::Note(note.id.clone()));
        assert_eq!(started.notes.len(), 1);
        assert_eq!(started.notes[0].content, "# Trip / Lisbon");

        fixture.write_all(&started);
        let report = fixture
            .sessions
            .finish(&started.session_id)
            .expect("finish");

        assert_eq!(report.notes_written, 1);
        assert_eq!(fixture.names_in(""), vec!["Trip Lisbon.pdf".to_owned()]);
        assert_eq!(
            fs::read(fixture.dir.join("Trip Lisbon.pdf")).expect("pdf"),
            PDF
        );
    }

    #[test]
    fn mirrors_the_markdown_folder_structure_and_collision_rules() {
        let fixture = Fixture::new();
        let work = group_service::create_group(&fixture.groups, "Work: Q3").expect("work");
        let home = group_service::create_group(&fixture.groups, "Home").expect("home");
        fixture.note("Loose", None);
        fixture.note("Plan", Some(work.id.as_str()));
        fixture.note("plan", Some(work.id.as_str()));
        fixture.note("Groceries", Some(home.id.as_str()));
        fs::create_dir(fixture.dir.join(ALL_NOTES_FOLDER_NAME)).expect("seed");

        let started = fixture.start(ExportScope::AllNotes);
        fixture.write_all(&started);
        let report = fixture
            .sessions
            .finish(&started.session_id)
            .expect("finish");

        let root = format!("{ALL_NOTES_FOLDER_NAME} (2)");
        assert_eq!(report.notes_written, 4);
        assert_eq!(report.folder_name, root);
        assert_eq!(
            fixture.names_in(&root),
            vec![
                "Home".to_owned(),
                "Loose.pdf".to_owned(),
                "Work Q3".to_owned()
            ]
        );
        assert_eq!(
            fixture.names_in(&format!("{root}/Home")),
            vec!["Groceries.pdf".to_owned()]
        );
        let work_files = fixture.names_in(&format!("{root}/Work Q3"));
        assert_eq!(work_files.len(), 2);
        assert!(work_files.iter().any(|name| name.ends_with(" (2).pdf")));
    }

    #[test]
    fn exports_a_group_into_its_own_folder() {
        let fixture = Fixture::new();
        let group = group_service::create_group(&fixture.groups, "Work").expect("group");
        fixture.note("Plan", Some(group.id.as_str()));
        fixture.note("Elsewhere", None);

        let started = fixture.start(ExportScope::Group(group.id.clone()));
        assert_eq!(started.notes.len(), 1);
        fixture.write_all(&started);
        let report = fixture
            .sessions
            .finish(&started.session_id)
            .expect("finish");

        assert_eq!(report.folder_name, "Work");
        assert_eq!(fixture.names_in("Work"), vec!["Plan.pdf".to_owned()]);
    }

    #[test]
    fn rejects_bytes_that_are_not_a_pdf_without_writing() {
        let fixture = Fixture::new();
        let note = fixture.note("Plan", None);
        let started = fixture.start(ExportScope::Note(note.id.clone()));

        let error = fixture
            .sessions
            .write(&started.session_id, note.id.as_str(), b"<html></html>")
            .expect_err("signature");
        assert_eq!(error.code, ErrorCode::ValidationFailed);
        let empty = fixture
            .sessions
            .write(&started.session_id, note.id.as_str(), b"")
            .expect_err("empty");
        assert_eq!(empty.code, ErrorCode::ValidationFailed);
        assert!(fixture.names_in("").is_empty());

        // The note can still be written with valid bytes.
        fixture.write_all(&started);
        assert_eq!(fixture.names_in(""), vec!["Plan.pdf".to_owned()]);
    }

    #[test]
    fn rejects_unknown_sessions() {
        let fixture = Fixture::new();
        let note = fixture.note("Plan", None);
        let started = fixture.start(ExportScope::Note(note.id.clone()));

        let unknown = fixture
            .sessions
            .write(UNKNOWN_ID, note.id.as_str(), PDF)
            .expect_err("unknown session");
        assert_eq!(unknown.code, ErrorCode::NotFound);
        let malformed = fixture
            .sessions
            .write("../../etc", note.id.as_str(), PDF)
            .expect_err("malformed session");
        assert_eq!(malformed.code, ErrorCode::ValidationFailed);
        assert_eq!(
            fixture
                .sessions
                .finish(UNKNOWN_ID)
                .expect_err("unknown")
                .code,
            ErrorCode::NotFound
        );

        // A wrong id never ends the real session.
        fixture.write_all(&started);
        assert_eq!(
            fixture
                .sessions
                .finish(&started.session_id)
                .expect("finish")
                .notes_written,
            1
        );
        // Finishing twice fails: the session is gone.
        assert_eq!(
            fixture
                .sessions
                .finish(&started.session_id)
                .expect_err("finished")
                .code,
            ErrorCode::NotFound
        );
    }

    #[test]
    fn rejects_notes_outside_the_session_and_second_writes() {
        let fixture = Fixture::new();
        let group = group_service::create_group(&fixture.groups, "Work").expect("group");
        let inside = fixture.note("Inside", Some(group.id.as_str()));
        let outside = fixture.note("Outside", None);
        let started = fixture.start(ExportScope::Group(group.id.clone()));

        let foreign = fixture
            .sessions
            .write(&started.session_id, outside.id.as_str(), PDF)
            .expect_err("outside");
        assert_eq!(foreign.code, ErrorCode::ValidationFailed);
        let unknown_note = fixture
            .sessions
            .write(&started.session_id, UNKNOWN_ID, PDF)
            .expect_err("unknown note");
        assert_eq!(unknown_note.code, ErrorCode::ValidationFailed);
        let malformed_note = fixture
            .sessions
            .write(&started.session_id, "not-an-id", PDF)
            .expect_err("malformed note");
        assert_eq!(malformed_note.code, ErrorCode::ValidationFailed);

        fixture
            .sessions
            .write(&started.session_id, inside.id.as_str(), PDF)
            .expect("first write");
        let again = fixture
            .sessions
            .write(&started.session_id, inside.id.as_str(), PDF)
            .expect_err("second write");
        assert_eq!(again.code, ErrorCode::ValidationFailed);
        assert_eq!(fixture.names_in("Work"), vec!["Inside.pdf".to_owned()]);
    }

    #[test]
    fn a_new_export_replaces_an_abandoned_session() {
        let fixture = Fixture::new();
        let note = fixture.note("Plan", None);
        let abandoned = fixture.start(ExportScope::Note(note.id.clone()));
        let current = fixture.start(ExportScope::Note(note.id.clone()));

        let stale = fixture
            .sessions
            .write(&abandoned.session_id, note.id.as_str(), PDF)
            .expect_err("stale");
        assert_eq!(stale.code, ErrorCode::NotFound);
        fixture.write_all(&current);
        assert_eq!(
            fixture
                .sessions
                .finish(&current.session_id)
                .expect("finish")
                .notes_written,
            1
        );
    }

    #[test]
    fn fails_when_the_destination_folder_is_missing() {
        let fixture = Fixture::new();
        let note = fixture.note("Plan", None);
        let plan = plan_export(&fixture.notes, &fixture.groups, &ExportScope::Note(note.id))
            .expect("plan");
        let error = fixture
            .sessions
            .start(&plan, &fixture.dir.join("absent"))
            .err()
            .expect("missing folder");
        assert_eq!(error.code, ErrorCode::ValidationFailed);
    }
}
