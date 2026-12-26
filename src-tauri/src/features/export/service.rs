//! Export use cases: `plan_export` validates the scope and loads a snapshot,
//! `write_export` writes it into a folder. The folder picker lives in
//! `commands.rs`, so everything here runs without any dialog (and is tested
//! against a temporary database and directory).

use super::adapters::filesystem::ExportFolder;
use super::domain::{
    ALL_NOTES_FOLDER_NAME, ASSETS_FOLDER_NAME, CollisionStyle, MARKDOWN_EXTENSION,
    find_image_references, image_extension, rewrite_image_links, sanitize_file_stem,
};
use crate::features::groups::domain::GroupId;
use crate::features::groups::ports::GroupRepository;
use crate::features::images::domain::ImageId;
use crate::features::images::ports::ImageStore;
use crate::features::notes::domain::{Note, NoteId};
use crate::features::notes::ports::NoteRepository;
use crate::ipc::error::AppError;
use std::collections::HashMap;
use std::path::Path;

/// What to export; ids are validated when the scope is built.
#[derive(Debug, Clone, PartialEq, Eq)]
pub enum ExportScope {
    Note(NoteId),
    Group(GroupId),
    AllNotes,
}

impl ExportScope {
    pub fn note(raw: &str) -> Result<Self, AppError> {
        NoteId::parse(raw).map(Self::Note)
    }

    pub fn group(raw: &str) -> Result<Self, AppError> {
        GroupId::parse(raw).map(Self::Group)
    }
}

/// Notes written into one folder; `folder_name` `None` means "the parent".
#[derive(Debug)]
struct PlannedFolder {
    folder_name: Option<String>,
    notes: Vec<Note>,
}

/// Snapshot to write. `root_folder_name` is created inside the picked folder.
#[derive(Debug)]
pub struct ExportPlan {
    root_folder_name: Option<String>,
    folders: Vec<PlannedFolder>,
}

impl ExportPlan {
    /// Number of notes the plan writes (one file each).
    pub fn note_count(&self) -> usize {
        self.folders.iter().map(|folder| folder.notes.len()).sum()
    }
}

/// The folders of a plan, created on disk, each with the notes it receives.
/// Shared by the `.md` and PDF exports so both produce the same structure.
pub(crate) struct ExportLayout<'a> {
    pub folders: Vec<(ExportFolder, &'a [Note])>,
    /// Name of the top-level folder that receives the export.
    pub folder_name: String,
}

/// Creates the plan's folders inside `destination` (a folder the user picked):
/// the optional root folder and one sub-folder per group. Never merges into an
/// existing folder: taken names get ` (2)`-style suffixes.
pub(crate) fn create_layout<'a>(
    plan: &'a ExportPlan,
    destination: &Path,
) -> Result<ExportLayout<'a>, AppError> {
    let mut picked = ExportFolder::existing(destination)?;
    let mut root = match &plan.root_folder_name {
        Some(name) => picked.create_subfolder(&sanitize_file_stem(name))?,
        None => picked,
    };
    let mut top_level_name: Option<String> = None;
    let mut root_notes: Option<&'a [Note]> = None;
    let mut folders = Vec::with_capacity(plan.folders.len());
    for planned in &plan.folders {
        match &planned.folder_name {
            Some(name) => {
                let folder = root.create_subfolder(&sanitize_file_stem(name))?;
                if plan.root_folder_name.is_none() {
                    top_level_name = Some(folder.display_name());
                }
                folders.push((folder, planned.notes.as_slice()));
            }
            None => root_notes = Some(planned.notes.as_slice()),
        }
    }
    let folder_name = top_level_name.unwrap_or_else(|| root.display_name());
    // Notes outside any group are planned first; they go into the root.
    if let Some(notes) = root_notes {
        folders.insert(0, (root, notes));
    }
    Ok(ExportLayout {
        folders,
        folder_name,
    })
}

#[derive(Debug, Default, Clone, PartialEq, Eq)]
pub struct ExportReport {
    pub notes_written: u32,
    pub images_written: u32,
    /// Image references whose id is not in storage (left unchanged).
    pub missing_images: u32,
    /// Name of the top-level folder that received the export.
    pub folder_name: String,
}

fn load_notes(
    notes: &dyn NoteRepository,
    filter: impl Fn(Option<&GroupId>) -> bool,
) -> Result<Vec<Note>, AppError> {
    let mut loaded = Vec::new();
    for summary in notes.list()? {
        if !filter(summary.group_id.as_ref()) {
            continue;
        }
        // A note deleted between the list and the read is simply skipped.
        if let Some(note) = notes.get(&summary.id)? {
            loaded.push(note);
        }
    }
    Ok(loaded)
}

/// Validates the scope (note/group exists) and loads what will be written.
pub fn plan_export(
    notes: &dyn NoteRepository,
    groups: &dyn GroupRepository,
    scope: &ExportScope,
) -> Result<ExportPlan, AppError> {
    match scope {
        ExportScope::Note(id) => {
            let note = notes
                .get(id)?
                .ok_or_else(|| AppError::not_found("The note does not exist."))?;
            Ok(ExportPlan {
                root_folder_name: None,
                folders: vec![PlannedFolder {
                    folder_name: None,
                    notes: vec![note],
                }],
            })
        }
        ExportScope::Group(id) => {
            let group = groups
                .list()?
                .into_iter()
                .find(|group| &group.id == id)
                .ok_or_else(|| AppError::not_found("The group does not exist."))?;
            Ok(ExportPlan {
                root_folder_name: None,
                folders: vec![PlannedFolder {
                    folder_name: Some(group.name),
                    notes: load_notes(notes, |group_id| group_id == Some(id))?,
                }],
            })
        }
        ExportScope::AllNotes => {
            let mut folders = vec![PlannedFolder {
                folder_name: None,
                notes: load_notes(notes, |group_id| group_id.is_none())?,
            }];
            let mut ordered = groups.list()?;
            ordered.sort_by_key(|group| group.position);
            for group in ordered {
                let group_notes = load_notes(notes, |group_id| group_id == Some(&group.id))?;
                folders.push(PlannedFolder {
                    folder_name: Some(group.name),
                    notes: group_notes,
                });
            }
            Ok(ExportPlan {
                root_folder_name: Some(ALL_NOTES_FOLDER_NAME.to_owned()),
                folders,
            })
        }
    }
}

/// Writes images referenced by one folder's notes into its `assets/`.
struct AssetWriter<'a> {
    images: &'a dyn ImageStore,
    assets: Option<ExportFolder>,
    /// image id → relative link (`assets/<file>`), or `None` when missing.
    written: HashMap<String, Option<String>>,
}

impl<'a> AssetWriter<'a> {
    fn new(images: &'a dyn ImageStore) -> Self {
        Self {
            images,
            assets: None,
            written: HashMap::new(),
        }
    }

    fn link_for(
        &mut self,
        folder: &mut ExportFolder,
        image_id: &str,
        report: &mut ExportReport,
    ) -> Result<Option<String>, AppError> {
        if let Some(link) = self.written.get(image_id) {
            return Ok(link.clone());
        }
        let stored = match ImageId::parse(image_id) {
            Ok(id) => self.images.get(&id)?,
            Err(_) => None,
        };
        let link = match stored {
            Some(image) => {
                let assets = match self.assets.as_mut() {
                    Some(assets) => assets,
                    None => self
                        .assets
                        .insert(folder.subfolder_for_assets(ASSETS_FOLDER_NAME)?),
                };
                let file_name = assets.write_new_file(
                    image_id,
                    image_extension(&image.mime),
                    CollisionStyle::Hyphenated,
                    &image.bytes,
                )?;
                report.images_written += 1;
                Some(format!("{}/{file_name}", assets.display_name()))
            }
            None => None,
        };
        self.written.insert(image_id.to_owned(), link.clone());
        Ok(link)
    }
}

fn write_folder(
    folder: &mut ExportFolder,
    notes: &[Note],
    images: &dyn ImageStore,
    report: &mut ExportReport,
) -> Result<(), AppError> {
    let mut assets = AssetWriter::new(images);
    for note in notes {
        let references = find_image_references(&note.content);
        let mut links = HashMap::new();
        for reference in &references {
            if links.contains_key(&reference.image_id) {
                continue;
            }
            let link = assets.link_for(folder, &reference.image_id, report)?;
            if link.is_none() {
                report.missing_images += 1;
            }
            links.insert(reference.image_id.clone(), link);
        }
        let markdown = rewrite_image_links(&note.content, &references, |id| {
            links.get(id).cloned().flatten()
        });
        folder.write_new_file(
            &sanitize_file_stem(&note.title),
            MARKDOWN_EXTENSION,
            CollisionStyle::Parenthesized,
            markdown.as_bytes(),
        )?;
        report.notes_written += 1;
    }
    Ok(())
}

/// Writes the plan into `destination` (a folder the user picked). Never
/// overwrites: new folders and files get ` (2)`-style suffixes when taken.
pub fn write_export(
    plan: &ExportPlan,
    images: &dyn ImageStore,
    destination: &Path,
) -> Result<ExportReport, AppError> {
    let layout = create_layout(plan, destination)?;
    let mut report = ExportReport {
        folder_name: layout.folder_name,
        ..ExportReport::default()
    };
    for (mut folder, notes) in layout.folders {
        write_folder(&mut folder, notes, images, &mut report)?;
    }
    Ok(report)
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::features::groups::adapters::sqlite::SqliteGroupRepository;
    use crate::features::groups::service as group_service;
    use crate::features::images::adapters::sqlite::SqliteImageStore;
    use crate::features::images::domain::fixtures::png_bytes;
    use crate::features::images::service as image_service;
    use crate::features::notes::adapters::sqlite::SqliteNoteRepository;
    use crate::features::notes::service::{self as note_service, CreateNoteInput};
    use crate::ipc::error::ErrorCode;
    use crate::persistence::Database;
    use std::fs;
    use std::path::PathBuf;
    use std::sync::Arc;

    struct Fixture {
        notes: SqliteNoteRepository,
        groups: SqliteGroupRepository,
        images: SqliteImageStore,
        dir: PathBuf,
    }

    impl Fixture {
        fn new() -> Self {
            let database = Arc::new(Database::open_in_memory().expect("db"));
            let dir = std::env::temp_dir().join(format!("autumn-export-{}", uuid::Uuid::new_v4()));
            fs::create_dir_all(&dir).expect("temp dir");
            Self {
                notes: SqliteNoteRepository::new(database.clone()),
                groups: SqliteGroupRepository::new(database.clone()),
                images: SqliteImageStore::new(database),
                dir,
            }
        }

        fn note(&self, title: &str, content: &str, group_id: Option<&str>) -> Note {
            note_service::create_note(
                &self.notes,
                CreateNoteInput {
                    title: Some(title),
                    content: Some(content.to_owned()),
                    group_id,
                    parent_id: None,
                    ..Default::default()
                },
            )
            .expect("create note")
        }

        fn export(&self, scope: ExportScope) -> ExportReport {
            let plan = plan_export(&self.notes, &self.groups, &scope).expect("plan");
            write_export(&plan, &self.images, &self.dir).expect("write")
        }

        fn read(&self, relative: &str) -> String {
            fs::read_to_string(self.dir.join(relative)).expect(relative)
        }
    }

    impl Drop for Fixture {
        fn drop(&mut self) {
            let _ = fs::remove_dir_all(&self.dir);
        }
    }

    #[test]
    fn exports_one_note_with_its_images_and_keeps_the_database_untouched() {
        let fixture = Fixture::new();
        let image = image_service::add_image(&fixture.images, None, "image/png", png_bytes())
            .expect("image");
        let missing = "11111111-2222-4333-8444-555555555555";
        let content = format!(
            "# Trip\n\n![](autumn-image://{id})\n![again](autumn-image://{id})\n![gone](autumn-image://{missing})\n",
            id = image.id.as_str()
        );
        let note = fixture.note("Trip / Lisbon", &content, None);

        let report = fixture.export(ExportScope::Note(note.id.clone()));

        assert_eq!(report.notes_written, 1);
        assert_eq!(report.images_written, 1);
        assert_eq!(report.missing_images, 1);
        let id = image.id.as_str();
        assert_eq!(
            fixture.read("Trip Lisbon.md"),
            format!(
                "# Trip\n\n![](assets/{id}.png)\n![again](assets/{id}.png)\n![gone](autumn-image://{missing})\n"
            )
        );
        assert_eq!(
            fs::read(fixture.dir.join(format!("assets/{id}.png"))).expect("asset"),
            png_bytes()
        );
        let stored = note_service::get_note(&fixture.notes, note.id.as_str()).expect("get");
        assert_eq!(stored.content, content);
    }

    #[test]
    fn never_overwrites_existing_files() {
        let fixture = Fixture::new();
        let note = fixture.note("Plan", "first", None);
        fs::write(fixture.dir.join("Plan.md"), "existing").expect("seed");

        fixture.export(ExportScope::Note(note.id.clone()));
        fixture.export(ExportScope::Note(note.id));

        assert_eq!(fixture.read("Plan.md"), "existing");
        assert_eq!(fixture.read("Plan (2).md"), "first");
        assert_eq!(fixture.read("Plan (3).md"), "first");
        let leftovers = fs::read_dir(&fixture.dir)
            .expect("list")
            .filter_map(Result::ok)
            .filter(|entry| entry.file_name().to_string_lossy().ends_with(".tmp"))
            .count();
        assert_eq!(leftovers, 0);
    }

    #[test]
    fn exports_a_group_into_its_own_folder_resolving_title_collisions() {
        let fixture = Fixture::new();
        let group = group_service::create_group(&fixture.groups, "Work: Q3").expect("group");
        fixture.note("Plan", "a", Some(group.id.as_str()));
        fixture.note("plan", "b", Some(group.id.as_str()));
        fixture.note("Elsewhere", "c", None);

        let report = fixture.export(ExportScope::Group(group.id.clone()));

        assert_eq!(report.notes_written, 2);
        assert_eq!(report.folder_name, "Work Q3");
        let mut names: Vec<String> = fs::read_dir(fixture.dir.join("Work Q3"))
            .expect("group dir")
            .filter_map(Result::ok)
            .map(|entry| entry.file_name().to_string_lossy().into_owned())
            .collect();
        names.sort();
        assert_eq!(names.len(), 2);
        assert!(
            names
                .iter()
                .any(|name| name == "Plan.md" || name == "plan.md")
        );
        assert!(names.iter().any(|name| name.ends_with(" (2).md")));

        // A second export creates a sibling folder instead of merging.
        let again = fixture.export(ExportScope::Group(group.id));
        assert_eq!(again.folder_name, "Work Q3 (2)");
    }

    #[test]
    fn exports_all_notes_with_one_folder_per_group() {
        let fixture = Fixture::new();
        let work = group_service::create_group(&fixture.groups, "Work").expect("work");
        let home = group_service::create_group(&fixture.groups, "Home").expect("home");
        let image = image_service::add_image(&fixture.images, None, "image/png", png_bytes())
            .expect("image");
        fixture.note("Loose", "u", None);
        fixture.note(
            "Board",
            &format!("![](autumn-image://{})", image.id.as_str()),
            Some(work.id.as_str()),
        );
        fixture.note("Groceries", "milk", Some(home.id.as_str()));

        let report = fixture.export(ExportScope::AllNotes);

        assert_eq!(report.notes_written, 3);
        assert_eq!(report.images_written, 1);
        assert_eq!(report.folder_name, ALL_NOTES_FOLDER_NAME);
        assert_eq!(fixture.read("Autumn export/Loose.md"), "u");
        assert_eq!(fixture.read("Autumn export/Home/Groceries.md"), "milk");
        assert_eq!(
            fixture.read("Autumn export/Work/Board.md"),
            format!("![](assets/{}.png)", image.id.as_str())
        );
        assert!(
            fixture
                .dir
                .join(format!(
                    "Autumn export/Work/assets/{}.png",
                    image.id.as_str()
                ))
                .is_file()
        );
    }

    #[test]
    fn rejects_unknown_or_malformed_scopes_before_writing() {
        let fixture = Fixture::new();
        assert_eq!(
            ExportScope::note("../etc").expect_err("bad id").code,
            ErrorCode::ValidationFailed
        );
        let unknown = ExportScope::note("11111111-2222-4333-8444-555555555555").expect("scope");
        assert_eq!(
            plan_export(&fixture.notes, &fixture.groups, &unknown)
                .expect_err("missing")
                .code,
            ErrorCode::NotFound
        );
        let unknown_group =
            ExportScope::group("11111111-2222-4333-8444-555555555555").expect("scope");
        assert_eq!(
            plan_export(&fixture.notes, &fixture.groups, &unknown_group)
                .expect_err("missing")
                .code,
            ErrorCode::NotFound
        );
        let plan =
            plan_export(&fixture.notes, &fixture.groups, &ExportScope::AllNotes).expect("plan");
        assert_eq!(
            write_export(&plan, &fixture.images, &fixture.dir.join("absent"))
                .expect_err("no folder")
                .code,
            ErrorCode::ValidationFailed
        );
    }
}
